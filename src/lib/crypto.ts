import crypto from "node:crypto";
import { env } from "@/lib/env";

/**
 * AES-256-GCM for QBO tokens at rest. These are credentials to other
 * businesses' books — they get the same treatment as passwords.
 *
 * Wire format: base64(iv[12] | authTag[16] | ciphertext)
 */
const KEY = Buffer.from(env.TOKEN_ENCRYPTION_KEY, "hex");

export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64");
}

export function decrypt(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
