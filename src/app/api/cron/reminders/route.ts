import { NextResponse } from "next/server";
import { assertCron } from "@/lib/cron";
import { runReminderPass } from "@/lib/reminders/engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Daily 13:00 UTC (morning US-Eastern): evaluate rules, claim, enqueue. */
export async function GET(req: Request) {
  const denied = assertCron(req);
  if (denied) return denied;
  const result = await runReminderPass();
  return NextResponse.json(result);
}
