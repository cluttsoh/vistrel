import Link from "next/link";
import { durationSince, type OpenAlert } from "@/lib/health/data";

/** "Lobby left has been offline for 2 h" on the church's home and screens pages. */
export function OfflineBanner({ slug, alerts, names }: { slug: string; alerts: OpenAlert[]; names: Map<string, string> }) {
  if (alerts.length === 0) return null;
  const first = alerts[0];
  const name = (a: OpenAlert) => names.get(a.panelId) ?? "A screen";
  const text =
    alerts.length === 1
      ? `${name(first)} has been offline for ${durationSince(first.startedAt)}.`
      : `${alerts.length} screens are offline: ${alerts.map(name).join(", ")}.`;
  return (
    <Link
      href={alerts.length === 1 ? `/o/${slug}/panels/${first.panelId}#health` : `/o/${slug}/panels`}
      className="mb-6 flex items-start gap-3 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100 hover:border-amber-300"
    >
      <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
      <span>
        <span className="font-semibold">{text}</span>{" "}
        <span className="text-amber-100/80">It keeps showing what it last received, but changes can&apos;t reach it. Tap for what to check.</span>
      </span>
    </Link>
  );
}
