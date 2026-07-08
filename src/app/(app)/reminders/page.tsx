import { supabaseServer } from "@/lib/supabase/server";
import { createRule, toggleRule, deleteRule } from "./actions";

export const dynamic = "force-dynamic";

const VARS = "{{customer_name}} {{doc_number}} {{balance}} {{due_date}} {{days_overdue}} {{company}}";

export default async function Reminders() {
  const supabase = supabaseServer();
  const { data: rules } = await supabase
    .from("reminder_rules")
    .select("id, name, days_overdue, template_subject, template_body, active")
    .order("days_overdue", { ascending: true });

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Reminders</h1>
      <p className="text-sm text-ink-faint mt-1">
        The ladder runs every morning. Each rule fires once per invoice — an invoice that
        crosses 7, then 14, then 30 days overdue gets exactly three emails, ever.
      </p>

      <div className="mt-6 space-y-4">
        {(rules ?? []).map((rule) => (
          <div key={rule.id} className="card p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="font-semibold">{rule.name}</h2>
                  <span className="rounded-full bg-copper-tint px-2.5 py-0.5 text-xs font-semibold text-copper-deep">
                    {rule.days_overdue} days overdue
                  </span>
                  {!rule.active && (
                    <span className="rounded-full bg-canvas px-2.5 py-0.5 text-xs font-semibold text-ink-faint">
                      paused
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm font-medium text-ink-soft">{rule.template_subject}</p>
                <p className="mt-1 whitespace-pre-line text-sm text-ink-faint line-clamp-3">
                  {rule.template_body}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <form action={toggleRule}>
                  <input type="hidden" name="id" value={rule.id} />
                  <input type="hidden" name="active" value={String(!rule.active)} />
                  <button className="btn-secondary">{rule.active ? "Pause" : "Resume"}</button>
                </form>
                <form action={deleteRule}>
                  <input type="hidden" name="id" value={rule.id} />
                  <button className="btn-danger">Delete</button>
                </form>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card mt-8 p-5">
        <h2 className="font-semibold">Add a rule</h2>
        <p className="mt-1 text-xs text-ink-faint">
          Available variables: <code className="rounded bg-canvas px-1.5 py-0.5">{VARS}</code>
        </p>
        <form action={createRule} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="name">Rule name</label>
            <input id="name" name="name" className="field" placeholder="Second notice" required />
          </div>
          <div>
            <label className="label" htmlFor="days_overdue">Send when invoice is (days overdue)</label>
            <input id="days_overdue" name="days_overdue" type="number" min={0} className="field"
              placeholder="14" required />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="template_subject">Email subject</label>
            <input id="template_subject" name="template_subject" className="field"
              placeholder="Reminder: invoice {{doc_number}} from {{company}}" required />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="template_body">Email body</label>
            <textarea id="template_body" name="template_body" className="field" rows={6}
              placeholder={"Hi {{customer_name}},\n\nInvoice {{doc_number}} for {{balance}} was due {{due_date}}…"} required />
          </div>
          <div className="sm:col-span-2">
            <button className="btn-primary">Add rule</button>
          </div>
        </form>
      </div>
    </>
  );
}
