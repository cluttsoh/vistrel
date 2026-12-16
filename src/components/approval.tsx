// Small labels for approval state and campus ownership.

export function ApprovalBadge({ status, note }: { status?: string | null; note?: string | null }) {
  if (status === "pending") {
    return (
      <span className="inline-block rounded bg-amber-400/90 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-midnight">
        Waiting for approval
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span title={note ?? undefined} className="inline-block rounded bg-red-700 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
        Needs changes
      </span>
    );
  }
  return null;
}

export function CampusTag({ label, shared }: { label: string; shared?: boolean }) {
  return (
    <span className="inline-block rounded border border-line px-1.5 py-0.5 text-[11px] text-silver">
      {label}
      {shared ? " · shared" : ""}
    </span>
  );
}
