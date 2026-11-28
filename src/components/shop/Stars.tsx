/** Read-only star rating. Works with whole and half values; the text label is for screen readers. */
export default function Stars({ value, count }: { value: number; count?: number }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className="inline-flex items-center gap-1 align-middle" role="img" aria-label={`${value} out of 5 stars${count !== undefined ? `, ${count} review${count === 1 ? "" : "s"}` : ""}`}>
      <span aria-hidden className="relative inline-block text-lg leading-none tracking-tight text-line">
        ★★★★★<span className="absolute inset-y-0 left-0 overflow-hidden whitespace-nowrap text-amber" style={{ width: `${pct}%` }}>★★★★★</span>
      </span>
      {count !== undefined && <span className="text-sm text-muted">({count})</span>}
    </span>
  );
}
