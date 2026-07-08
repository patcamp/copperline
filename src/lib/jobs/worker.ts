import "server-only";
import crypto from "node:crypto";
import { claim, complete, fail, type Job } from "@/lib/jobs/queue";
import { getConnection, NeedsReconnect } from "@/lib/qbo/client";
import { seedInvoices, cdcSweep, fetchOneInvoice } from "@/lib/qbo/sync";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import { renderTemplate } from "@/lib/reminders/engine";
import { money, shortDate, daysOverdue } from "@/lib/format";

type Handler = (job: Job) => Promise<void>;

const handlers: Record<string, Handler> = {
  async seed_invoices(job) {
    const conn = await requireConnection(job);
    if (!conn) return;
    await seedInvoices(conn);
  },

  async cdc_sweep(job) {
    const conn = await requireConnection(job);
    if (!conn) return;
    await cdcSweep(conn);
  },

  async fetch_invoice(job) {
    const conn = await requireConnection(job);
    if (!conn) return;
    await fetchOneInvoice(conn, String(job.payload.qboId));
  },

  async send_reminder(job) {
    const db = supabaseAdmin();
    const { data: log } = await db
      .from("reminder_log")
      .select(
        `id, status, org_id,
         invoices:invoice_id (doc_number, customer_name, customer_email, balance, due_date, state),
         reminder_rules:rule_id (template_subject, template_body, days_overdue),
         orgs:org_id (name)`
      )
      .eq("id", job.payload.logId)
      .single();

    if (!log || log.status !== "queued") return; // already handled — idempotent replay
    const inv: any = log.invoices;
    const rule: any = log.reminder_rules;
    const org: any = log.orgs;

    // The invoice may have been paid between the morning pass and now.
    if (!inv || inv.state !== "open" || Number(inv.balance) <= 0) {
      await db.from("reminder_log").update({ status: "skipped", error: "invoice no longer open" }).eq("id", log.id);
      return;
    }
    if (!inv.customer_email) {
      await db.from("reminder_log").update({ status: "skipped", error: "no customer email on file in QuickBooks" }).eq("id", log.id);
      return;
    }

    const vars = {
      doc_number: inv.doc_number ?? "",
      customer_name: inv.customer_name ?? "there",
      balance: money(inv.balance),
      due_date: shortDate(inv.due_date),
      days_overdue: String(daysOverdue(inv.due_date)),
      company: org?.name ?? "",
    };

    const subject = renderTemplate(rule.template_subject, vars);
    const body = renderTemplate(rule.template_body, vars);

    try {
      await notify({ channel: "email", to: inv.customer_email, subject, body });
      await db
        .from("reminder_log")
        .update({ status: "sent", sent_to: inv.customer_email, subject, sent_at: new Date().toISOString() })
        .eq("id", log.id);
    } catch (e) {
      await db
        .from("reminder_log")
        .update({ status: "failed", error: e instanceof Error ? e.message : String(e) })
        .eq("id", log.id);
      throw e; // let the queue retry
    }
  },
};

async function requireConnection(job: Job) {
  if (!job.org_id) return null;
  const conn = await getConnection(job.org_id);
  if (!conn || conn.status === "disconnected") return null;
  return conn;
}

/**
 * Drain a batch. Called by /api/cron/worker every 5 minutes. Sized to
 * finish comfortably inside a serverless invocation; anything unclaimed
 * waits for the next tick.
 */
export async function drainJobs(): Promise<{ processed: number; failed: number }> {
  const workerId = `worker-${crypto.randomUUID().slice(0, 8)}`;
  const jobs = await claim(workerId, 10);
  let processed = 0;
  let failed = 0;

  for (const job of jobs) {
    const handler = handlers[job.type];
    try {
      if (!handler) throw new Error(`no handler for job type "${job.type}"`);
      await handler(job);
      await complete(job.id);
      processed++;
    } catch (e) {
      // NEEDS_RECONNECT is not retryable — the connection row is already
      // flagged; retrying burns attempts for nothing.
      if (e instanceof NeedsReconnect) {
        await fail({ ...job, attempts: job.max_attempts }, e);
      } else {
        await fail(job, e);
      }
      failed++;
    }
  }
  return { processed, failed };
}
