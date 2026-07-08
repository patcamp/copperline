import { NextResponse } from "next/server";
import { assertCron } from "@/lib/cron";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enqueue } from "@/lib/jobs/queue";

export const dynamic = "force-dynamic";

/**
 * Every 4 hours: enqueue a CDC sweep per connected org. Webhooks are
 * best-effort; this is the net that catches whatever they drop.
 */
export async function GET(req: Request) {
  const denied = assertCron(req);
  if (denied) return denied;

  const { data: conns } = await supabaseAdmin()
    .from("quickbooks_connections")
    .select("org_id")
    .eq("status", "connected");

  for (const c of conns ?? []) {
    await enqueue("cdc_sweep", {}, { orgId: c.org_id });
  }
  return NextResponse.json({ enqueued: conns?.length ?? 0 });
}
