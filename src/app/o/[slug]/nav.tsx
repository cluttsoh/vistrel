"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { MobileNav, SideNav, ThemeToggle, type NavGroup } from "@/components/app-shell";
import type { Theme } from "@/lib/theme";

export interface ChurchBadge {
  name: string;
  initials: string;
  primary: string;
  secondary: string;
  logoUrl: string | null;
  campus: string | null;
}

export function Monogram({ church, size = 40 }: { church: ChurchBadge; size?: number }) {
  if (church.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={church.logoUrl}
        alt=""
        className="shrink-0 rounded-full bg-white object-contain p-1 shadow-[0_1px_2px_rgba(16,24,48,0.12)]"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full font-display font-semibold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: church.primary,
        color: "#FFF8EC",
        boxShadow: `inset 0 0 0 2px ${church.primary}, inset 0 0 0 3px ${church.secondary}`,
      }}
    >
      {church.initials}
    </span>
  );
}

// Grouped so the everyday jobs sit at the top.
function churchGroups(base: string, approvals: number, showApprovals: boolean): NavGroup[] {
  return [
    {
      items: [
        { href: base, label: "Home", icon: "home", exact: true },
        { href: `${base}/panels`, label: "Screens", icon: "screens" },
        { href: `${base}/schedule`, label: "Plan ahead", icon: "plan" },
      ],
    },
    {
      title: "Graphics",
      items: [
        { href: `${base}/library`, label: "Library", icon: "library" },
        { href: `${base}/create`, label: "Create", icon: "create" },
        { href: `${base}/playlists`, label: "Playlists", icon: "playlists" },
      ],
    },
    {
      title: "Manage",
      items: [
        ...(showApprovals ? [{ href: `${base}/approvals`, label: "Approvals", icon: "approvals" as const, badge: approvals }] : []),
        { href: `${base}/reports`, label: "Reports", icon: "reports" },
        { href: `${base}/brand`, label: "Brand kit", icon: "brand" },
        { href: `${base}/settings`, label: "Settings and team", icon: "settings" },
      ],
    },
  ];
}

function AlertIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5M12 18h.01" />
    </svg>
  );
}

export function ChurchNav({
  slug,
  church,
  approvals,
  showApprovals,
  emergencyOn,
  poweredBy,
  theme,
  variant,
}: {
  /** "side": laptop sidebar. "mobile": phone top bar and tabs. */
  variant: "side" | "mobile";
  slug: string;
  church: ChurchBadge;
  approvals: number;
  showApprovals: boolean;
  emergencyOn: boolean;
  poweredBy: ReactNode;
  theme: Theme;
}) {
  const base = `/o/${slug}`;
  const groups = churchGroups(base, approvals, showApprovals);
  const footer = (
    <div className="flex flex-col gap-4">
      <ThemeToggle initial={theme} />
      {poweredBy}
    </div>
  );
  const badge = (size: number) => (
    <Link href={base} className="flex min-w-0 items-center gap-3 rounded-xl px-2 py-1">
      <Monogram church={church} size={size} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-snow">{church.name}</span>
        {church.campus && <span className="block truncate text-xs text-muted">{church.campus}</span>}
      </span>
    </Link>
  );
  if (variant === "side") {
    return (
      <SideNav
        header={badge(40)}
        groups={groups}
        footer={footer}
        pinned={
          <Link
            href={`${base}/emergency`}
            className={`flex min-h-12 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition ${
              emergencyOn ? "bg-danger text-white" : "bg-danger-soft text-danger-ink hover:brightness-95"
            }`}
          >
            <AlertIcon />
            {emergencyOn ? "Emergency message is on" : "Emergency message"}
          </Link>
        }
      />
    );
  }
  return (
      <MobileNav
        header={badge(36)}
        action={
          <Link
            href={`${base}/emergency`}
            aria-label={emergencyOn ? "Emergency message is on" : "Emergency message"}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${emergencyOn ? "bg-danger text-white" : "bg-danger-soft text-danger-ink"}`}
          >
            <AlertIcon />
          </Link>
        }
        tabs={[
          { href: base, label: "Home", icon: "home", exact: true },
          { href: `${base}/schedule`, label: "Plan", icon: "plan" },
          { href: `${base}/library`, label: "Library", icon: "library" },
        ]}
        center={{ href: `${base}/playlists`, label: "Change", ariaLabel: "Change what's showing" }}
        groups={groups}
        footer={footer}
      />
  );
}
