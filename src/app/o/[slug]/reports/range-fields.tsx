"use client";

import { useState } from "react";

const input = "min-h-11 rounded-lg border border-line bg-midnight px-3 text-snow";

/** Dates picker: choosing From or To switches to "Pick dates"; a preset ignores them. */
export function RangeFields({ range, from, to, labels }: { range: string; from: string; to: string; labels: Record<string, string> }) {
  const [key, setKey] = useState(range);
  const custom = key === "custom";
  return (
    <>
      <label className="text-sm">
        <span className="mb-1 block font-medium text-silver">Dates</span>
        <select name="range" value={key} onChange={(e) => setKey(e.target.value)} className={input}>
          {Object.entries(labels).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-medium text-silver">From</span>
        <input type="date" name={custom ? "from" : undefined} defaultValue={from} onChange={() => setKey("custom")} className={input} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-medium text-silver">To</span>
        <input type="date" name={custom ? "to" : undefined} defaultValue={to} onChange={() => setKey("custom")} className={input} />
      </label>
    </>
  );
}
