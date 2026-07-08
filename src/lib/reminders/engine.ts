import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enqueue } from "@/lib/jobs/queue";

/**
 * The morning pass. For every org with an active QBO connection:
 * find open invoices whose overdue age has crossed a rule threshold,
 * CLAIM the (invoice, rule) pair by inserting into reminder_log with
 * ON CONFLICT DO NOTHING, and enqueue a send job only for rows we won.
 *
 * The unique constraint is the idempotency mechanism — not application
 * logic. Run this pass five times in a row and exactly the same emails
 * go out: none extra.
 */
export async function runReminderPass(): Promise<{ queued: number }> {
  const db = supabaseAdmin();
  let queued = 0;

  const { data: conns } = await db
    .from("quickbooks_connections")
    .select("org_id")
    .eq("status", "connected");

  for (const { org_id } of conns ?? []) {
    const { data: rules } = await db
      .from("reminder_rules")
      .select("id, days_overdue")
      .eq("org_id", org_id)
      .eq("active", true);
    if (!rules?.length) continue;

    for (const rule of rules) {
      const cutoff = new Date(Date.now() - rule.days_overdue * 86_400_000)
        .toISOString()
        .slice(0, 10);

      const { data: due } = await db
        .from("invoices")
        .select("id")
        .eq("org_id", org_id)
        .eq("state", "open")
        .gt("balance", 0)
        .not("due_date", "is", null)
        .lte("due_date", cutoff);

      for (const inv of due ?? []) {
        // Claim. Conflict = already handled (now or any earlier day).
        const { data: claimed } = await db
          .from("reminder_log")
          .insert({ org_id, invoice_id: inv.id, rule_id: rule.id, status: "queued" })
          .select("id")
          .maybeSingle();

        if (claimed) {
          await enqueue("send_reminder", { logId: claimed.id }, { orgId: org_id });
          queued++;
        }
      }
    }
  }
  return { queued };
}

/** {{var}} template rendering. Deliberately dumb — no logic in templates. */
export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
}
