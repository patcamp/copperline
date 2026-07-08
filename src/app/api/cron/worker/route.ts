import { NextResponse } from "next/server";
import { assertCron } from "@/lib/cron";
import { drainJobs } from "@/lib/jobs/worker";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every 5 minutes: claim a batch of jobs and run them. */
export async function GET(req: Request) {
  const denied = assertCron(req);
  if (denied) return denied;
  const result = await drainJobs();
  return NextResponse.json(result);
}
