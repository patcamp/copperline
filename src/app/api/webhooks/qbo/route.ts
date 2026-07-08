import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/qbo/webhook";
import { getConnectionByRealm } from "@/lib/qbo/client";
import { enqueue } from "@/lib/jobs/queue";

export const dynamic = "force-dynamic";

/**
 * QBO webhooks are a DOORBELL, not the data: payloads carry entity IDs
 * only, arrive out of order, and can repeat. So this handler does the
 * minimum — verify HMAC, enqueue, ack fast (Intuit retries on non-200).
 * All real work happens in the job worker, where idempotent upserts
 * make duplicate deliveries harmless.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  const signature = req.headers.get("intuit-signature") ?? "";

  if (!verifyWebhookSignature(raw, signature)) {
    return new NextResponse("bad signature", { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse("bad payload", { status: 400 });
  }

  for (const n of payload.eventNotifications ?? []) {
    const conn = await getConnectionByRealm(String(n.realmId));
    if (!conn || conn.status !== "connected") continue;

    let sawPayment = false;
    for (const e of n.dataChangeEvent?.entities ?? []) {
      if (e.name === "Invoice") {
        await enqueue("fetch_invoice", { qboId: e.id }, { orgId: conn.org_id });
      } else if (e.name === "Payment") {
        sawPayment = true; // payments change linked invoices → one sweep covers all
      }
    }
    if (sawPayment) await enqueue("cdc_sweep", {}, { orgId: conn.org_id });
  }

  return NextResponse.json({ ok: true });
}
