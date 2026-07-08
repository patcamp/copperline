import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type JobType = "seed_invoices" | "cdc_sweep" | "fetch_invoice" | "send_reminder";

export type Job = {
  id: number;
  org_id: string | null;
  type: JobType;
  payload: Record<string, any>;
  attempts: number;
  max_attempts: number;
};

export async function enqueue(
  type: JobType,
  payload: Record<string, any>,
  opts: { orgId?: string; runAt?: Date } = {}
) {
  const db = supabaseAdmin();
  const { error } = await db.from("jobs").insert({
    type,
    payload,
    org_id: opts.orgId ?? null,
    run_at: (opts.runAt ?? new Date()).toISOString(),
  });
  if (error) throw new Error(`enqueue ${type} failed: ${error.message}`);
}

/** Atomic claim via the claim_jobs RPC (FOR UPDATE SKIP LOCKED). */
export async function claim(workerId: string, batch = 10): Promise<Job[]> {
  const db = supabaseAdmin();
  const { data, error } = await db.rpc("claim_jobs", { p_worker: workerId, p_batch: batch });
  if (error) throw new Error(`claim_jobs failed: ${error.message}`);
  return (data ?? []) as Job[];
}

export async function complete(id: number) {
  await supabaseAdmin().from("jobs").update({ status: "done", last_error: null }).eq("id", id);
}

/** Exponential backoff: 1m, 4m, 9m… until max_attempts, then dead. */
export async function fail(job: Job, err: unknown) {
  const db = supabaseAdmin();
  const message = err instanceof Error ? err.message : String(err);
  const dead = job.attempts >= job.max_attempts;
  await db
    .from("jobs")
    .update(
      dead
        ? { status: "failed", last_error: message }
        : {
            status: "pending",
            last_error: message,
            run_at: new Date(Date.now() + job.attempts ** 2 * 60_000).toISOString(),
          }
    )
    .eq("id", job.id);
}
