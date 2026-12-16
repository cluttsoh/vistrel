import Link from "next/link";
import { Logo } from "@/components/ui";
import { loadPendingCounts } from "@/lib/approvals/data";
import { loadEmergencyState } from "@/lib/emergency/data";
import { loadOrg } from "@/lib/tenant";
import { TenantNav } from "./nav";

export default async function TenantLayout(props: LayoutProps<"/o/[slug]">) {
  const { slug } = await props.params;
  const { supabase, org, supportMode, userId, canPublish } = await loadOrg(slug);
  const [{ active: alert }, pending] = await Promise.all([
    loadEmergencyState(supabase, org.id),
    loadPendingCounts(supabase, org.id, userId, canPublish),
  ]);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {supportMode && (
        <div
          className={`px-4 py-2 text-center text-sm font-medium ${
            supportMode === "assist" ? "bg-amber-400 text-midnight" : "bg-yellow-300 text-midnight"
          }`}
        >
          {supportMode === "assist"
            ? `Helping ${org.name}: your changes are recorded in their audit log.`
            : `Viewing as ${org.name}, read-only.`}{" "}
          <Link href={`/admin/organizations/${org.id}`} className="underline">
            Back to admin
          </Link>
        </div>
      )}
      {alert && (
        <Link
          href={`/o/${slug}/emergency`}
          className="flex items-center justify-center gap-3 bg-red-700 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-red-600"
        >
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
          {alert.name} message is on {alert.allScreens ? "every screen" : `${alert.panelIds.length} screen${alert.panelIds.length === 1 ? "" : "s"}`}. Tap to end it.
        </Link>
      )}
      <header className="border-b border-line bg-midnight-2">
        <div className="flex items-center justify-between gap-4 px-4 pt-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/o" aria-label="All organizations">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/vistrel-symbol.svg" alt="" className="h-8 w-8" />
            </Link>
            <span className="truncate font-display text-lg font-semibold">{org.name}</span>
          </div>
          <div className="hidden sm:block">
            <Logo className="h-5 w-auto opacity-70" />
          </div>
        </div>
        <TenantNav slug={slug} approvals={pending.toReview} showApprovals={pending.ready} />
        <div className="spectrum-rule opacity-60" />
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">{props.children}</main>
    </div>
  );
}
