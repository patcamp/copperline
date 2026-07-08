import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { EmptyState } from "@/components/EmptyState";
import { money, shortDate, daysOverdue } from "@/lib/format";

export const dynamic = "force-dynamic";

const FILTERS = [
  { key: "open", label: "Open" },
  { key: "overdue", label: "Overdue" },
  { key: "paid", label: "Paid" },
] as const;

export default async function Invoices({
  searchParams,
}: {
  searchParams: { filter?: string };
}) {
  const filter = searchParams.filter ?? "open";
  const supabase = supabaseServer();

  let query = supabase
    .from("invoices")
    .select("id, doc_number, customer_name, customer_email, balance, total, due_date, txn_date, state")
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(200);

  if (filter === "paid") query = query.eq("state", "paid");
  else query = query.eq("state", "open").gt("balance", 0);

  const { data } = await query;
  const today = new Date().toISOString().slice(0, 10);
  const rows =
    filter === "overdue"
      ? (data ?? []).filter((i) => i.due_date && i.due_date < today)
      : data ?? [];

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Invoices</h1>
      <p className="text-sm text-ink-faint mt-1">
        A read-only mirror of QuickBooks. To edit an invoice, edit it in QuickBooks — changes
        sync here automatically.
      </p>

      <div className="mt-5 flex gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/invoices?filter=${f.key}`}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              filter === f.key ? "bg-ink text-white" : "bg-white border border-line text-ink-soft hover:border-ink-faint"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title={filter === "paid" ? "No paid invoices yet" : "No invoices here"}
            body={
              filter === "overdue"
                ? "Nothing is overdue. That's the goal."
                : "Once QuickBooks is connected and the first sync finishes, invoices appear here."
            }
          />
        </div>
      ) : (
        <div className="card mt-4 overflow-hidden">
          <table className="w-full">
            <thead className="bg-canvas">
              <tr>
                <th className="th">Invoice</th>
                <th className="th">Customer</th>
                <th className="th">Email</th>
                <th className="th text-right">Balance</th>
                <th className="th text-right">Due</th>
                <th className="th text-right">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => {
                const od = daysOverdue(inv.due_date);
                return (
                  <tr key={inv.id}>
                    <td className="td font-medium">#{inv.doc_number ?? "—"}</td>
                    <td className="td">{inv.customer_name ?? "—"}</td>
                    <td className="td text-ink-faint">
                      {inv.customer_email ?? <span className="text-warn">no email in QuickBooks</span>}
                    </td>
                    <td className="td num text-right">{money(inv.balance)}</td>
                    <td className="td num text-right">{shortDate(inv.due_date)}</td>
                    <td className={`td num text-right font-semibold ${od > 0 ? "text-copper-deep" : "text-ink-faint"}`}>
                      {od > 0 ? `${od}d` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
