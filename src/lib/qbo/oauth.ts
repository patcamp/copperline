import "server-only";
import { env, QBO_AUTH_URL, QBO_TOKEN_URL, QBO_REVOKE_URL } from "@/lib/env";

const basicAuth = () =>
  "Basic " + Buffer.from(`${env.QBO_CLIENT_ID}:${env.QBO_CLIENT_SECRET}`).toString("base64");

export const redirectUri = () => `${env.APP_URL}/api/qbo/callback`;

export function authorizeUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: env.QBO_CLIENT_ID,
    response_type: "code",
    scope: "com.intuit.quickbooks.accounting",
    redirect_uri: redirectUri(),
    state,
  });
  return `${QBO_AUTH_URL}?${q}`;
}

export type TokenSet = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  x_refresh_token_expires_in: number;
};

export async function exchangeCode(code: string): Promise<TokenSet> {
  const res = await fetch(QBO_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuth(),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
    }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`QBO token exchange failed: ${res.status} ${JSON.stringify(body)}`);
  return body as TokenSet;
}

export async function refreshTokenGrant(refreshToken: string): Promise<TokenSet> {
  const res = await fetch(QBO_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuth(),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // invalid_grant → refresh token is dead. Terminal. Reconnect only.
    const err = new Error(`refresh failed: ${res.status} ${JSON.stringify(body)}`) as Error & {
      code?: string;
    };
    err.code = "NEEDS_RECONNECT";
    throw err;
  }
  return body as TokenSet;
}

export async function revokeToken(refreshToken: string): Promise<void> {
  await fetch(QBO_REVOKE_URL, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/json" },
    body: JSON.stringify({ token: refreshToken }),
  }).catch(() => {});
}
