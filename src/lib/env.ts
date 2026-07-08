import { z } from "zod";

/**
 * Server-side env, validated once at import. A missing var fails loudly
 * at boot instead of mysteriously at 2am inside a cron run.
 */
const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  QBO_CLIENT_ID: z.string().min(1),
  QBO_CLIENT_SECRET: z.string().min(1),
  QBO_ENV: z.enum(["sandbox", "production"]).default("sandbox"),
  QBO_WEBHOOK_VERIFIER: z.string().default(""),

  APP_URL: z.string().url(),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, "TOKEN_ENCRYPTION_KEY must be 64 hex chars (openssl rand -hex 32)"),
  CRON_SECRET: z.string().min(16, "CRON_SECRET must be at least 16 chars"),

  RESEND_API_KEY: z.string().min(1),
  EMAIL_FROM: z.string().min(3),
});

export const env = schema.parse(process.env);

export const QBO_API_BASE =
  env.QBO_ENV === "production"
    ? "https://quickbooks.api.intuit.com"
    : "https://sandbox-quickbooks.api.intuit.com";

export const QBO_AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
export const QBO_TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
export const QBO_REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
/** minorversion is mandatory — v1–74 were sunset Aug 2025. */
export const QBO_MINOR_VERSION = 75;
