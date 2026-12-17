"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

// One list drives the laptop sidebar and the phone "More" sheet, so the two
// never drift apart. Grouped so the everyday jobs sit at the top.
type IconName = "home" | "screens" | "plan" | "library" | "create" | "playlists" | "approvals" | "reports" | "brand" | "settings";

interface Item {
  href: string;
  label: string;
  icon: IconName;
}

const groups: { title?: string; items: Item[] }[] = [
  {
    items: [
      { href: "", label: "Home", icon: "home" },
      { href: "/panels", label: "Screens", icon: "screens" },
      { href: "/schedule", label: "Plan ahead", icon: "plan" },
    ],
  },
  {
    title: "Graphics",
    items: [
      { href: "/library", label: "Library", icon: "library" },
      { href: "/create", label: "Create", icon: "create" },
      { href: "/playlists", label: "Playlists", icon: "playlists" },
    ],
  },
  {
    title: "Manage",
    items: [
      { href: "/approvals", label: "Approvals", icon: "approvals" },
      { href: "/reports", label: "Reports", icon: "reports" },
      { href: "/brand", label: "Brand kit", icon: "brand" },
      { href: "/settings", label: "Settings and team", icon: "settings" },
    ],
  },
];

export interface ChurchBadge {
  name: string;
  initials: string;
  primary: string;
  secondary: string;
  logoUrl: string | null;
  campus: string | null;
}

function useActive(base: string) {
  const path = usePathname();
  return (href: string) => (href === "" ? path === base : path === base + href || path.startsWith(base + href + "/"));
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

function Badge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="ml-auto rounded-full bg-violet px-2 py-px text-xs font-bold text-white" aria-label={`${n} waiting`}>
      {n}
    </span>
  );
}

export function SideNav({
  slug,
  church,
  approvals,
  showApprovals,
  emergencyOn,
  footer,
}: {
  slug: string;
  church: ChurchBadge;
  approvals: number;
  showApprovals: boolean;
  emergencyOn: boolean;
  footer: ReactNode;
}) {
  const base = `/o/${slug}`;
  const isActive = useActive(base);
  return (
    <div className="hidden w-64 shrink-0 border-r border-line bg-midnight-3 lg:block print:hidden">
    <aside className="sticky top-0 flex h-dvh flex-col overflow-y-auto px-4 py-6">
      <Link href={base} className="mb-6 flex items-center gap-3 rounded-xl px-2 py-1">
        <Monogram church={church} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-snow">{church.name}</span>
          {church.campus && <span className="block truncate text-xs text-muted">{church.campus}</span>}
        </span>
      </Link>
      <nav aria-label="Main" className="flex flex-col gap-5">
        {groups.map((g, gi) => (
          <div key={gi} className="flex flex-col gap-0.5">
            {g.title && <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{g.title}</p>}
            {g.items
              .filter((it) => showApprovals || it.href !== "/approvals")
              .map((it) => {
                const active = isActive(it.href);
                return (
                  <Link
                    key={it.href}
                    href={base + it.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm transition ${
                      active
                        ? "bg-midnight-2 font-semibold text-cloud shadow-[0_1px_2px_rgba(16,24,48,0.08)]"
                        : "font-medium text-silver hover:bg-midnight-2/70 hover:text-snow"
                    }`}
                  >
                    <Icon name={it.icon} />
                    {it.label}
                    {it.href === "/approvals" && <Badge n={approvals} />}
                  </Link>
                );
              })}
          </div>
        ))}
      </nav>
      <div className="min-h-6 flex-1" />
      <Link
        href={`${base}/emergency`}
        className={`flex min-h-12 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition ${
          emergencyOn ? "bg-danger text-white" : "bg-danger-soft text-danger-ink hover:brightness-95"
        }`}
      >
        <AlertIcon />
        {emergencyOn ? "Emergency message is on" : "Emergency message"}
      </Link>
      <div className="mt-5 px-2">{footer}</div>
    </aside>
    </div>
  );
}

/** Phone: church name and emergency button on top, big-thumb tabs at the bottom. */
export function MobileNav({
  slug,
  church,
  approvals,
  showApprovals,
  emergencyOn,
  footer,
}: {
  slug: string;
  church: ChurchBadge;
  approvals: number;
  showApprovals: boolean;
  emergencyOn: boolean;
  footer: ReactNode;
}) {
  const base = `/o/${slug}`;
  const isActive = useActive(base);
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // Close the sheet whenever the page changes.
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const tab = (href: string, label: string, icon: IconName) => {
    const active = isActive(href);
    return (
      <Link
        href={base + href}
        aria-current={active ? "page" : undefined}
        className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? "text-cloud" : "text-muted"}`}
      >
        <Icon name={icon} size={22} />
        {label}
      </Link>
    );
  };
  const moreActive = !["", "/schedule", "/library", "/playlists"].some((h) => isActive(h));

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-midnight/95 px-4 py-2.5 backdrop-blur lg:hidden print:hidden">
        <Link href={base} className="flex min-w-0 items-center gap-2.5">
          <Monogram church={church} size={36} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold leading-tight text-snow">{church.name}</span>
            {church.campus && <span className="block truncate text-xs text-muted">{church.campus}</span>}
          </span>
        </Link>
        <Link
          href={`${base}/emergency`}
          aria-label={emergencyOn ? "Emergency message is on" : "Emergency message"}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${emergencyOn ? "bg-danger text-white" : "bg-danger-soft text-danger-ink"}`}
        >
          <AlertIcon />
        </Link>
      </header>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-midnight-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-18px_rgba(16,24,48,0.4)] lg:hidden print:hidden"
      >
        {tab("", "Home", "home")}
        {tab("/schedule", "Plan", "plan")}
        <Link href={`${base}/playlists`} className="-mt-6 flex flex-col items-center gap-1 text-[11px] font-semibold text-snow" aria-label="Change what's showing">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-cloud text-white shadow-[0_10px_20px_-8px_rgba(59,107,255,0.7)] ring-[5px] ring-midnight">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          Change
        </Link>
        {tab("/library", "Library", "library")}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          className={`relative flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${moreActive && !open ? "text-cloud" : "text-muted"}`}
        >
          <Icon name="more" size={22} />
          More
          {approvals > 0 && showApprovals && <span className="absolute right-[22%] top-2 h-2.5 w-2.5 rounded-full bg-violet ring-2 ring-midnight-2" />}
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="All pages">
          <button type="button" className="absolute inset-0 bg-night/40" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-midnight-2 px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line" />
            {groups.map((g, gi) => (
              <div key={gi} className="mb-4">
                {g.title && <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{g.title}</p>}
                <div className="grid grid-cols-2 gap-2">
                  {g.items
                    .filter((it) => showApprovals || it.href !== "/approvals")
                    .map((it) => {
                      const active = isActive(it.href);
                      return (
                        <Link
                          key={it.href}
                          href={base + it.href}
                          className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-3 text-sm font-semibold ${
                            active ? "border-cloud/40 bg-cloud/10 text-cloud" : "border-line bg-midnight text-snow"
                          }`}
                        >
                          <Icon name={it.icon} />
                          {it.label}
                          {it.href === "/approvals" && <Badge n={approvals} />}
                        </Link>
                      );
                    })}
                </div>
              </div>
            ))}
            <div className="border-t border-line px-2 pt-4">{footer}</div>
          </div>
        </div>
      )}
    </>
  );
}

function AlertIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5M12 18h.01" />
    </svg>
  );
}

export function Icon({ name, size = 18 }: { name: IconName | "more"; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "shrink-0",
  };
  switch (name) {
    case "home":
      return <svg {...common}><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /></svg>;
    case "screens":
      return <svg {...common}><rect x="4" y="2.5" width="7" height="15" rx="1.5" /><rect x="13" y="2.5" width="7" height="15" rx="1.5" /><path d="M7.5 17.5v4M16.5 17.5v4" /></svg>;
    case "plan":
      return <svg {...common}><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
    case "library":
      return <svg {...common}><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" /></svg>;
    case "create":
      return <svg {...common}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>;
    case "playlists":
      return <svg {...common}><path d="M4 6h11M4 12h11M4 18h7" /><path d="M17 15v6l4-3z" /></svg>;
    case "approvals":
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.7 2.7L16 9.8" /></svg>;
    case "reports":
      return <svg {...common}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>;
    case "brand":
      return <svg {...common}><circle cx="13.5" cy="7" r="2.2" /><circle cx="7" cy="11" r="2.2" /><circle cx="15.5" cy="14.5" r="2.2" /><path d="M12 21a9 9 0 110-18 9 9 0 019 9c0 2-1.5 3-3 3h-2a2 2 0 00-1.5 3.3A1.6 1.6 0 0112 21z" /></svg>;
    case "settings":
      return <svg {...common}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" /><path d="M16 4.5a3.2 3.2 0 010 6.3M18.5 14.8c1.4.8 2.3 2.4 2.5 4.7" /></svg>;
    case "more":
      return <svg {...common}><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></svg>;
  }
}
