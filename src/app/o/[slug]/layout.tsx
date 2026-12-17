import Link from "next/link";
import { Logo } from "@/components/ui";
import { loadPendingCounts } from "@/lib/approvals/data";
import { signPaths } from "@/lib/content/data";
import { loadBrand } from "@/lib/design/data";
import { loadEmergencyState } from "@/lib/emergency/data";
import { loadOrg } from "@/lib/tenant";
import { cookies } from "next/headers";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";
import { ChurchNav, type ChurchBadge } from "./nav";

function initials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(the|of|and|church|a)$/i.test(w));
  const picked = (words.length ? words : name.split(/\s+/)).slice(0, 2);
  return picked.map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
}

export default async function TenantLayout(props: LayoutProps<"/o/[slug]">) {
  const { slug } = await props.params;
  const { supabase, org, supportMode, userId, canPublish, campuses, homeCampusId } = await loadOrg(slug);
  const [{ active: alert }, pending, { brand }] = await Promise.all([
    loadEmergencyState(supabase, org.id),
    loadPendingCounts(supabase, org.id, userId, canPublish),
    loadBrand(supabase, org),
  ]);
  const logoUrl = brand.logoPath ? ((await signPaths(supabase, [brand.logoPath])).get(brand.logoPath) ?? null) : null;

  // The church's own brand leads; Vistrel Cloud stays a small "powered by" mark.
  const church: ChurchBadge = {
    name: org.name,
    initials: initials(org.name),
    primary: brand.primary,
    secondary: brand.secondary,
    logoUrl,
    campus: (homeCampusId ? campuses.find((c) => c.id === homeCampusId)?.name : campuses.length === 1 ? campuses[0].name : null) ?? null,
  };
  const poweredBy = (
    <Link href="/o" className="flex flex-col gap-1.5" aria-label="Vistrel Cloud: all your organizations">
      <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted">Powered by</span>
      <Logo className="h-auto w-[116px]" />
    </Link>
  );
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <div className="flex min-h-full flex-1">
      <ChurchNav
        variant="side"
        slug={slug}
        church={church}
        approvals={pending.toReview}
        showApprovals={pending.ready}
        emergencyOn={!!alert}
        poweredBy={poweredBy}
        theme={theme}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {supportMode && (
          <div
            className={`px-4 py-2 text-center text-sm font-medium text-night print:hidden ${
              supportMode === "assist" ? "bg-amber-400" : "bg-yellow-300"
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
            className="flex items-center justify-center gap-3 bg-danger px-4 py-2.5 text-center text-sm font-semibold text-white hover:brightness-110 print:hidden"
          >
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
            {alert.name} message is on {alert.allScreens ? "every screen" : `${alert.panelIds.length} screen${alert.panelIds.length === 1 ? "" : "s"}`}. Tap to end it.
          </Link>
        )}
        <ChurchNav
          variant="mobile"
          slug={slug}
          church={church}
          approvals={pending.toReview}
          showApprovals={pending.ready}
          emergencyOn={!!alert}
          poweredBy={poweredBy}
          theme={theme}
        />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 sm:px-8 lg:px-10 lg:pt-9 lg:pb-12">{props.children}</main>
      </div>
    </div>
  );
}
