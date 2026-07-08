import "server-only";
import { QBO_API_BASE, QBO_MINOR_VERSION } from "@/lib/env";
import { decrypt, encrypt } from "@/lib/crypto";
import { refreshTokenGrant } from "@/lib/qbo/oauth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export class NeedsReconnect extends Error {
  code = "NEEDS_RECONNECT" as const;
}

export type Connection = {
  id: string;
  org_id: string;
  realm_id: string;
  access_token_enc: string;
  refresh_token_enc: string;
  status: string;
};

/**
 * Every QBO call goes through here: 401 → refresh → retry once; a dead
 * refresh token flips the connection to needs_reconnect and throws.
 *
 * THE LESSON FROM THE SPIKE, MADE CONCURRENCY-SAFE: refresh tokens
 * rotate on every use. Persisting the new one is guarded with an
 * optimistic WHERE on the old ciphertext — if another worker refreshed
 * first, our UPDATE matches 0 rows and we re-read their fresher tokens
 * instead of clobbering them (which would disconnect the org).
 */
export async function qboFetch<T = any>(
  conn: Connection,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const db = supabaseAdmin();

  for (let attempt = 0; attempt < 2; attempt++) {
    const accessToken = decrypt(conn.access_token_enc);
    const sep = path.includes("?") ? "&" : "?";
    const res = await fetch(
      `${QBO_API_BASE}/v3/company/${conn.realm_id}${path}${sep}minorversion=${QBO_MINOR_VERSION}`,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
          ...(init.headers || {}),
        },
        cache: "no-store",
      }
    );

    if (res.status === 401 && attempt === 0) {
      await refreshConnection(conn);
      continue;
    }
    if (res.status === 429) {
      // Rate limited (500 req/min/realm). Surface as retryable job error.
      throw new Error("QBO_RATE_LIMITED");
    }
    if (!res.ok) throw new Error(`QBO ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  }
  throw new Error("unreachable");
}

async function refreshConnection(conn: Connection): Promise<void> {
  const db = supabaseAdmin();
  const oldRefreshEnc = conn.refresh_token_enc;

  let tokens;
  try {
    tokens = await refreshTokenGrant(decrypt(oldRefreshEnc));
  } catch (e: any) {
    if (e?.code === "NEEDS_RECONNECT") {
      // Check whether a concurrent worker already refreshed (our token
      // was stale, not dead). If ciphertext changed, adopt theirs.
      const { data: fresh } = await db
        .from("quickbooks_connections")
        .select("access_token_enc, refresh_token_enc, status")
        .eq("id", conn.id)
        .single();
      if (fresh && fresh.refresh_token_enc !== oldRefreshEnc && fresh.status === "connected") {
        conn.access_token_enc = fresh.access_token_enc;
        conn.refresh_token_enc = fresh.refresh_token_enc;
        return;
      }
      await db
        .from("quickbooks_connections")
        .update({ status: "needs_reconnect" })
        .eq("id", conn.id);
      throw new NeedsReconnect(`realm ${conn.realm_id}: refresh token invalid`);
    }
    throw e;
  }

  const accessEnc = encrypt(tokens.access_token);
  const refreshEnc = encrypt(tokens.refresh_token);

  const { data: updated } = await db
    .from("quickbooks_connections")
    .update({
      access_token_enc: accessEnc,
      refresh_token_enc: refreshEnc,
      access_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      refresh_expires_at: new Date(
        Date.now() + tokens.x_refresh_token_expires_in * 1000
      ).toISOString(),
      status: "connected",
    })
    .eq("id", conn.id)
    .eq("refresh_token_enc", oldRefreshEnc) // optimistic guard
    .select("id");

  if (updated && updated.length > 0) {
    conn.access_token_enc = accessEnc;
    conn.refresh_token_enc = refreshEnc;
  } else {
    // Lost the race — someone else rotated first. Use their tokens.
    const { data: fresh } = await db
      .from("quickbooks_connections")
      .select("access_token_enc, refresh_token_enc")
      .eq("id", conn.id)
      .single();
    if (fresh) {
      conn.access_token_enc = fresh.access_token_enc;
      conn.refresh_token_enc = fresh.refresh_token_enc;
    }
  }
}

export async function getConnection(orgId: string): Promise<Connection | null> {
  const { data } = await supabaseAdmin()
    .from("quickbooks_connections")
    .select("id, org_id, realm_id, access_token_enc, refresh_token_enc, status")
    .eq("org_id", orgId)
    .single();
  return (data as Connection) ?? null;
}

export async function getConnectionByRealm(realmId: string): Promise<Connection | null> {
  const { data } = await supabaseAdmin()
    .from("quickbooks_connections")
    .select("id, org_id, realm_id, access_token_enc, refresh_token_enc, status")
    .eq("realm_id", realmId)
    .single();
  return (data as Connection) ?? null;
}
