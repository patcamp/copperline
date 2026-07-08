import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { AgingStrip } from "@/components/AgingStrip";
import { StatCard } from "@/components/StatCard";
import { EmptyState } from "@/components/EmptyState";
import { money, shortDate, daysOverdue, agingBucket, type AgingBucket } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const supabase = supabaseServer();

  const { data: conn } = await supabase
    .from("quickbooks_connections")
    .select("status, last_synced_at")
    .limit(1)
    .maybeSingle();

  if (!conn || conn.status === "disconnected") {
    return (
      <>
        <h1 className="font-display text-2xl font-semibold">Dashboard</h1>
        <div className="mt-6">
          <EmptyState
            title="Connect QuickBooks to begin"
            body="Copperline needs read-only access to your QuickBooks Online invoices. Connecting takes about a minute, and nothing is ever written to your books."
            actionHref="/settings"
            actionLabel="Go to Settings"
          />
        </div>
      </>
    );
  }

  const { data: open } = await supabase
    .from("invoices")
    .select("id, doc_number, customer_name, balance, due_date")
    .eq("state", "open")
    .gt("balance", 0)
    .order("due_date", { ascending: true });

  const totals: Record<AgingBucket, number> = {
    current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0,
  };
  let overdueTotal = 0;
  for (const inv of open ?? []) {
    const b = agingBucket(inv.due_date);
    totals[b] += Number(inv.balance);
    if (b !== "current") overdueTotal += Number(inv.balance);
  }

  const thirtyAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { count: sent30 } = await supabase
    .from("reminder_log")
    .select("id", { count: "exact", head: true })
    .eq("status", "sent")
    .gte("sent_at", thirtyAgo);

  const overdueList = (open ?? []).filter((i) => daysOverdue(i.due_date) > 0).slice(0, 8);

  return (
    <>
      <div className="flex items-baseline justify-between">
        <h1 className="font-display text-2xl font-semibold">Dashboard</h1>
        <p className="text-xs text-ink-faint">
          {conn.status === "needs_reconnect"
            ? <Link href="/settings" className="text-danger font-semibold underline">QuickBooks needs to be reconnected →</Link>
            : conn.last_synced_at ? `Synced ${shortDate(conn.last_synced_at)}` : "First sync in progress…"}
        </p>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Open invoices" value={String(open?.length ?? 0)} />
        <StatCard label="Overdue balance" value={money(overdueTotal)} tone="copper"
          hint="Money past its due date" />
        <StatCard label="Reminders sent" value={String(sent30 ?? 0)} tone="green"
          hint="Last 30 days" />
      </div>

      <div className="mt-4">
        <AgingStrip totals={totals} />
      </div>

      <div className="mt-8">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Most overdue</h2>
          <Link href="/invoices?filter=overdue" className="text-xs font-semibold text-green-deep underline underline-offset-2">
            View all invoices
          </Link>
        </div>
        {overdueList.length === 0 ? (
          <div className="card mt-3 p-6 text-sm text-ink-faint text-center">
            Nothing overdue right now.
          </div>
        ) : (
          <div className="card mt-3 overflow-hidden">
            <table className="w-full">
              <thead className="bg-canvas">
                <tr>
                  <th className="th">Invoice</th>
                  <th className="th">Customer</th>
                  <th className="th text-right">Balance</th>
                  <th className="th text-right">Days overdue</th>
                </tr>
              </thead>
              <tbody>
                {overdueList.map((inv) => (
                  <tr key={inv.id}>
                    <td className="td font-medium">#{inv.doc_number ?? "—"}</td>
                    <td className="td">{inv.customer_name ?? "—"}</td>
                    <td className="td num text-right">{money(inv.balance)}</td>
                    <td className="td num text-right text-copper-deep font-semibold">
                      {daysOverdue(inv.due_date)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
