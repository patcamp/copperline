import "server-only";
import crypto from "node:crypto";
import { env } from "@/lib/env";

/** Constant-time HMAC-SHA256 check of the intuit-signature header. */
export function verifyWebhookSignature(rawBody: string, signature: string): boolean {
  if (!env.QBO_WEBHOOK_VERIFIER || !signature) return false;
  const expected = crypto
    .createHmac("sha256", env.QBO_WEBHOOK_VERIFIER)
    .update(rawBody)
    .digest("base64");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
