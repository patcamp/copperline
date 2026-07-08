import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { exchangeCode } from "@/lib/qbo/oauth";
import { encrypt } from "@/lib/crypto";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enqueue } from "@/lib/jobs/queue";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const realmId = url.searchParams.get("realmId");
  const state = url.searchParams.get("state");
  const savedState = cookies().get("qbo_oauth_state")?.value;
  cookies().delete("qbo_oauth_state");

  const fail = (reason: string) =>
    NextResponse.redirect(new URL(`/settings?error=${encodeURIComponent(reason)}`, env.APP_URL));

  if (!code || !realmId) return fail("QuickBooks did not return an authorization code.");
  if (!state || state !== savedState) return fail("Sign-in state check failed. Try connecting again.");

  const supabase = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", env.APP_URL));

  const { data: membership } = await supabase
    .from("org_members")
    .select("org_id")
    .eq("user_id", user.id)
    .limit(1)
    .single();
  if (!membership) return fail("No organization found for this account.");

  let tokens;
  try {
    tokens = await exchangeCode(code);
  } catch {
    return fail("Token exchange with QuickBooks failed. Try again.");
  }

  const db = supabaseAdmin();
  await db.from("quickbooks_connections").upsert(
    {
      org_id: membership.org_id,
      realm_id: realmId,
      access_token_enc: encrypt(tokens.access_token),
      refresh_token_enc: encrypt(tokens.refresh_token),
      access_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      refresh_expires_at: new Date(
        Date.now() + tokens.x_refresh_token_expires_in * 1000
      ).toISOString(),
      status: "connected",
    },
    { onConflict: "org_id" }
  );

  // First sync runs in the background; the UI shows "syncing" until done.
  await enqueue("seed_invoices", {}, { orgId: membership.org_id });

  return NextResponse.redirect(new URL("/settings?connected=1", env.APP_URL));
}
