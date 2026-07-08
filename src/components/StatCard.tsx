export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "copper" | "green";
}) {
  const valueColor =
    tone === "copper" ? "text-copper-deep" : tone === "green" ? "text-green-deep" : "text-ink";
  return (
    <div className="card p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{label}</p>
      <p className={`num font-display text-2xl font-semibold mt-1.5 ${valueColor}`}>{value}</p>
      {hint && <p className="text-xs text-ink-faint mt-1">{hint}</p>}
    </div>
  );
}
