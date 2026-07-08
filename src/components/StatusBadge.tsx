const STYLES: Record<string, string> = {
  sent: "bg-green-tint text-green-deep",
  queued: "bg-warn-tint text-warn",
  failed: "bg-danger-tint text-danger",
  skipped: "bg-canvas text-ink-faint",
  open: "bg-copper-tint text-copper-deep",
  paid: "bg-green-tint text-green-deep",
  connected: "bg-green-tint text-green-deep",
  needs_reconnect: "bg-danger-tint text-danger",
  disconnected: "bg-canvas text-ink-faint",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLES[status] ?? "bg-canvas text-ink-soft"}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}
