// A single-series bar chart for play reports (plays per day, per hour).
// Plain HTML: hover or focus a bar for its value; a table view sits beside it.

export interface Bar {
  key: string;
  /** Shown under the bar (sparsely) and in the tooltip. */
  label: string;
  value: number;
  /** Tooltip text, e.g. "1,204 plays". */
  valueLabel: string;
}

export function PlayBars({ bars, title, height = 140, labelEvery }: { bars: Bar[]; title: string; height?: number; labelEvery?: number }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const every = labelEvery ?? Math.max(1, Math.ceil(bars.length / 8));
  const peak = bars.reduce((best, b) => (b.value > (best?.value ?? 0) ? b : best), null as Bar | null);
  return (
    <figure aria-label={title} className="[print-color-adjust:exact]">
      <div className="relative mt-4" style={{ height }}>
        {/* Recessive guide lines at the top and middle. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line" />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-line/60" />
        <span className="pointer-events-none absolute -top-4 right-0 text-[10px] leading-none text-muted">{Math.round(max).toLocaleString("en-US")}</span>
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-line">
          {bars.map((b) => {
            const pct = (b.value / max) * 100;
            return (
              <div key={b.key} tabIndex={0} className="group relative flex h-full flex-1 items-end outline-none" aria-label={`${b.label}: ${b.valueLabel}`}>
                <div
                  className="w-full rounded-t-[4px] bg-cloud transition group-hover:bg-cloud-hover group-focus:bg-cloud-hover"
                  style={{ height: b.value > 0 ? `max(${pct}%, 2px)` : 0 }}
                />
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-midnight px-2 py-1 text-xs text-snow shadow-lg group-hover:block group-focus:block">
                  <span className="text-muted">{b.label}</span> · {b.valueLabel}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-1 flex h-3 gap-[2px] text-[10px] text-muted">
        {bars.map((b, i) => (
          <span key={b.key} className="relative flex-1">
            {i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{b.label}</span>}
          </span>
        ))}
      </div>
      {peak && peak.value > 0 && (
        <figcaption className="mt-2 text-xs text-muted">
          Busiest: <span className="text-silver">{peak.label}</span> ({peak.valueLabel})
        </figcaption>
      )}
    </figure>
  );
}
