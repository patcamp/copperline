import "server-only";
import { sendEmail } from "@/lib/notify/email-resend";

export type Notification = {
  channel: "email"; // "sms" arrives in v2 behind this same interface
  to: string;
  subject: string;
  body: string;
};

/**
 * The single seam between "what to say" and "how it's delivered".
 * Adding SMS later = a new adapter behind this function, not a rewrite
 * of every call site.
 */
export async function notify(n: Notification): Promise<{ id: string }> {
  switch (n.channel) {
    case "email":
      return sendEmail(n);
  }
}
