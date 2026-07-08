import { money, BUCKET_LABEL, type AgingBucket } from "@/lib/format";

/**
 * The signature element: outstanding AR as one segmented strip.
 * Current money is green; overdue money deepens through copper —
 * the longer it sits, the hotter the wire.
 */
const COLORS: Record<AgingBucket, string> = {
  current: "#177A3E",
  d1_30: "#D89B62",
  d31_60: "#B4651F",
  d61_90: "#8C4A12",
  d90_plus: "#5C2E08",
};

const ORDER: AgingBucket[] = ["current", "d1_30", "d31_60", "d61_90", "d90_plus"];

export function AgingStrip({ totals }: { totals: Record<AgingBucket, number> }) {
  const grand = ORDER.reduce((s, b) => s + totals[b], 0);
  if (grand <= 0) {
    return (
      <div className="card p-6 text-center text-sm text-ink-faint">
        Nothing outstanding. Every invoice is paid — the strip is empty on purpose.
      </div>
    );
  }
  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm font-semibold text-ink">Outstanding by age</h2>
        <span className="num font-display text-lg font-semibold">{money(grand)}</span>
      </div>
      <div className="flex h-4 w-full overflow-hidden rounded-full bg-canvas" role="img"
           aria-label={ORDER.map((b) => `${BUCKET_LABEL[b]}: ${money(totals[b])}`).join(", ")}>
        {ORDER.map((b) =>
          totals[b] > 0 ? (
            <div key={b} style={{ width: `${(totals[b] / grand) * 100}%`, background: COLORS[b] }} />
          ) : null
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {ORDER.map((b) => (
          <span key={b} className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[b] }} />
            {BUCKET_LABEL[b]}
            <span className="num text-ink-faint">{money(totals[b])}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
