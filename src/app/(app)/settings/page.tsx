import { supabaseServer } from "@/lib/supabase/server";
import { StatusBadge } from "@/components/StatusBadge";
import { shortDate } from "@/lib/format";
import { renameOrg } from "./actions";

export const dynamic = "force-dynamic";

export default async function Settings({
  searchParams,
}: {
  searchParams: { connected?: string; error?: string };
}) {
  const supabase = supabaseServer();
  const { data: org } = await supabase.from("orgs").select("id, name").limit(1).single();
  const { data: conn } = await supabase
    .from("quickbooks_connections")
    .select("status, last_synced_at, realm_id")
    .limit(1)
    .maybeSingle();

  const connected = conn?.status === "connected";

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Settings</h1>

      {searchParams.connected && (
        <div className="mt-4 rounded-md bg-green-tint px-4 py-3 text-sm font-medium text-green-deep">
          QuickBooks connected. Your invoices are syncing now — the dashboard fills in as the
          first sync completes.
        </div>
      )}
      {searchParams.error && (
        <div className="mt-4 rounded-md bg-danger-tint px-4 py-3 text-sm font-medium text-danger">
          {searchParams.error}
        </div>
      )}

      <div className="card mt-6 p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold">QuickBooks Online</h2>
            <p className="mt-1 text-sm text-ink-faint max-w-md">
              Copperline reads open invoices and payment status. It never writes to your books.
            </p>
            <div className="mt-3 flex items-center gap-3 text-sm">
              <StatusBadge status={conn?.status ?? "disconnected"} />
              {conn?.last_synced_at && (
                <span className="text-ink-faint">Last synced {shortDate(conn.last_synced_at)}</span>
              )}
            </div>
            {conn?.status === "needs_reconnect" && (
              <p className="mt-3 text-sm text-danger max-w-md">
                QuickBooks revoked this connection (this happens after password changes,
                disconnecting the app in Intuit, or long inactivity). Reconnect below —
                your rules and history are untouched.
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-col gap-2">
            {connected ? (
              <form action="/api/qbo/disconnect" method="post">
                <button className="btn-danger w-full">Disconnect</button>
              </form>
            ) : (
              <a href="/api/qbo/connect" className="btn-primary">
                {conn?.status === "needs_reconnect" ? "Reconnect QuickBooks" : "Connect QuickBooks"}
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="card mt-4 p-5">
        <h2 className="font-semibold">Company</h2>
        <p className="mt-1 text-sm text-ink-faint">
          Shown in reminder emails as <code className="rounded bg-canvas px-1.5 py-0.5">{"{{company}}"}</code>.
        </p>
        <form action={renameOrg} className="mt-3 flex max-w-md gap-2">
          <input name="name" className="field" defaultValue={org?.name ?? ""} required />
          <button className="btn-secondary shrink-0">Save name</button>
        </form>
      </div>
    </>
  );
}
