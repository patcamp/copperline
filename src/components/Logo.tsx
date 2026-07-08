export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      {/* The mark: a coil of copper wire — the material of the trade. */}
      <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
        <circle cx="11" cy="11" r="9" stroke="#B4651F" strokeWidth="2.5" />
        <circle cx="11" cy="11" r="4.5" stroke="#B4651F" strokeWidth="2.5" />
        <line x1="11" y1="2" x2="11" y2="6.5" stroke="#B4651F" strokeWidth="2.5" />
      </svg>
      <span className={`font-display font-semibold text-lg tracking-tight ${light ? "text-white" : "text-ink"}`}>
        Copperline
      </span>
    </span>
  );
}
