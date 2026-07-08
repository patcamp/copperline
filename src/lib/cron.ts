import "server-only";
import { env } from "@/lib/env";

/**
 * Vercel Cron sends "Authorization: Bearer <CRON_SECRET>" automatically
 * when the CRON_SECRET env var exists. Anything else gets a 401.
 */
export function assertCron(req: Request): Response | null {
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return null;
}
