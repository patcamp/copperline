import "server-only";
import { Resend } from "resend";
import { env } from "@/lib/env";
import type { Notification } from "@/lib/notify";

const resend = new Resend(env.RESEND_API_KEY);

export async function sendEmail(n: Notification): Promise<{ id: string }> {
  const { data, error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: n.to,
    subject: n.subject,
    text: n.body,
  });
  if (error) throw new Error(`resend: ${error.message}`);
  return { id: data?.id ?? "unknown" };
}
