import { supabaseServer } from "@/lib/supabase/server";
import { StatusBadge } from "@/components/StatusBadge";
import { EmptyState } from "@/components/EmptyState";
import { shortDate, money } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Activity() {
  const supabase = supabaseServer();
  const { data: log } = await supabase
    .from("reminder_log")
    .select(
      `id, status, sent_to, subject, error, sent_at, created_at,
       invoices:invoice_id (doc_number, customer_name, balance),
       reminder_rules:rule_id (name)`
    )
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Activity</h1>
      <p className="text-sm text-ink-faint mt-1">
        Every reminder Copperline has sent — or decided not to send, and why.
      </p>

      {(log ?? []).length === 0 ? (
        <div className="mt-6">
          <EmptyState
            title="No activity yet"
            body="Reminders appear here after the morning pass finds an overdue invoice that matches one of your rules."
            actionHref="/reminders"
            actionLabel="Review your rules"
          />
        </div>
      ) : (
        <div className="card mt-5 overflow-hidden">
          <table className="w-full">
            <thead className="bg-canvas">
              <tr>
                <th className="th">When</th>
                <th className="th">Invoice</th>
                <th className="th">Customer</th>
                <th className="th">Rule</th>
                <th className="th">Status</th>
                <th className="th">Detail</th>
              </tr>
            </thead>
            <tbody>
              {(log ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td className="td num whitespace-nowrap">{shortDate(row.sent_at ?? row.created_at)}</td>
                  <td className="td font-medium">
                    #{row.invoices?.doc_number ?? "—"}
                    <span className="num text-ink-faint"> · {money(row.invoices?.balance ?? 0)}</span>
                  </td>
                  <td className="td">{row.invoices?.customer_name ?? "—"}</td>
                  <td className="td">{row.reminder_rules?.name ?? "—"}</td>
                  <td className="td"><StatusBadge status={row.status} /></td>
                  <td className="td text-ink-faint max-w-[220px] truncate">
                    {row.status === "sent" ? row.sent_to : row.error ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
