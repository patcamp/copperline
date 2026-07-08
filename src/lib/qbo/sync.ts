import "server-only";
import { qboFetch, type Connection } from "@/lib/qbo/client";
import { supabaseAdmin } from "@/lib/supabase/admin";

type QboInvoice = {
  Id: string;
  DocNumber?: string;
  CustomerRef?: { name?: string };
  BillEmail?: { Address?: string };
  TotalAmt?: number;
  Balance?: number;
  TxnDate?: string;
  DueDate?: string;
  MetaData?: { LastUpdatedTime?: string };
  status?: string; // "Deleted" in CDC payloads
};

function toRow(orgId: string, inv: QboInvoice) {
  return {
    org_id: orgId,
    qbo_id: inv.Id,
    doc_number: inv.DocNumber ?? null,
    customer_name: inv.CustomerRef?.name ?? null,
    customer_email: inv.BillEmail?.Address ?? null,
    total: inv.TotalAmt ?? 0,
    balance: inv.Balance ?? 0,
    txn_date: inv.TxnDate ?? null,
    due_date: inv.DueDate ?? null,
    state: (inv.Balance ?? 0) > 0 ? "open" : "paid",
    qbo_updated_at: inv.MetaData?.LastUpdatedTime ?? null,
  };
}

export async function upsertInvoices(orgId: string, invoices: QboInvoice[]) {
  const db = supabaseAdmin();
  for (const inv of invoices) {
    if (inv.status === "Deleted") {
      await db
        .from("invoices")
        .update({ state: "deleted", balance: 0 })
        .eq("org_id", orgId)
        .eq("qbo_id", inv.Id);
      continue;
    }
    await db
      .from("invoices")
      .upsert(toRow(orgId, inv), { onConflict: "org_id,qbo_id" });
  }
}

/**
 * Initial full pull. CDC only reaches ~30 days back, so first sync is a
 * paged query. The cursor is set to a timestamp captured BEFORE the read
 * begins — changes that land mid-seed get re-picked-up by the next CDC
 * sweep instead of falling into a gap.
 */
export async function seedInvoices(conn: Connection): Promise<number> {
  const db = supabaseAdmin();
  const cursor = new Date().toISOString();
  let start = 1;
  let count = 0;

  for (;;) {
    const page = await qboFetch<any>(
      conn,
      `/query?query=${encodeURIComponent(
        `SELECT * FROM Invoice WHERE Balance > '0' STARTPOSITION ${start} MAXRESULTS 100`
      )}`
    );
    const rows: QboInvoice[] = page.QueryResponse?.Invoice ?? [];
    await upsertInvoices(conn.org_id, rows);
    count += rows.length;
    if (rows.length < 100) break;
    start += 100;
  }

  await db
    .from("quickbooks_connections")
    .update({ cdc_cursor: cursor, last_synced_at: new Date().toISOString() })
    .eq("id", conn.id);

  return count;
}

/**
 * CDC delta sweep — the safety net under webhooks (which are
 * best-effort). Window overlaps the cursor by 5 minutes so clock skew
 * never drops a change; upserts are idempotent so overlap is free.
 */
export async function cdcSweep(conn: Connection): Promise<number> {
  const db = supabaseAdmin();
  const { data: row } = await db
    .from("quickbooks_connections")
    .select("cdc_cursor")
    .eq("id", conn.id)
    .single();

  if (!row?.cdc_cursor) return seedInvoices(conn);

  const since = new Date(new Date(row.cdc_cursor).getTime() - 5 * 60_000).toISOString();
  const newCursor = new Date().toISOString();

  const data = await qboFetch<any>(
    conn,
    `/cdc?entities=Invoice&changedSince=${encodeURIComponent(since)}`
  );

  let changed = 0;
  for (const qr of data.CDCResponse?.[0]?.QueryResponse ?? []) {
    if (qr.Invoice) {
      await upsertInvoices(conn.org_id, qr.Invoice);
      changed += qr.Invoice.length;
    }
  }

  await db
    .from("quickbooks_connections")
    .update({ cdc_cursor: newCursor, last_synced_at: new Date().toISOString() })
    .eq("id", conn.id);

  return changed;
}

/** Targeted single-invoice refetch (webhooks carry IDs, not data). */
export async function fetchOneInvoice(conn: Connection, qboId: string) {
  const data = await qboFetch<any>(conn, `/invoice/${qboId}`);
  if (data?.Invoice) await upsertInvoices(conn.org_id, [data.Invoice]);
}
