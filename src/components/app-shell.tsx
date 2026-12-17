"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { THEME_COOKIE, THEME_MAX_AGE, type Theme } from "@/lib/theme";

// The app's frame, shared by the church portal and the staff admin: a grouped
// sidebar on laptops, and on phones a top bar plus big-thumb tabs with a
// "More" sheet listing every page. One list of pages drives both.

export type IconName =
  | "home"
  | "screens"
  | "plan"
  | "library"
  | "create"
  | "playlists"
  | "approvals"
  | "reports"
  | "brand"
  | "settings"
  | "more"
  | "fleet"
  | "health"
  | "customers"
  | "registry"
  | "catalog"
  | "audit"
  | "staff"
  | "lighting";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  badge?: number;
  /** Active only on this exact path (a section's home page). */
  exact?: boolean;
  /** Shown greyed out with a "Soon" tag; not a link. */
  soon?: boolean;
}

export interface NavGroup {
  title?: string;
  items: NavItem[];
}

export interface TabItem {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
}

function useIsActive() {
  const path = usePathname();
  return (item: { href: string; exact?: boolean }) =>
    item.exact ? path === item.href : path === item.href || path.startsWith(item.href + "/");
}

function Badge({ n }: { n?: number }) {
  if (!n || n <= 0) return null;
  return (
    <span className="ml-auto rounded-full bg-violet px-2 py-px text-xs font-bold text-white" aria-label={`${n} waiting`}>
      {n}
    </span>
  );
}

function SoonTag() {
  return <span className="ml-auto rounded-md border border-magenta/40 px-1.5 text-[11px] font-semibold text-magenta">Soon</span>;
}

export function SideNav({ header, groups, pinned, footer }: { header: ReactNode; groups: NavGroup[]; pinned?: ReactNode; footer?: ReactNode }) {
  const isActive = useIsActive();
  return (
    <div className="hidden w-64 shrink-0 border-r border-line bg-rail lg:block print:hidden">
      <aside className="sticky top-0 flex h-dvh flex-col overflow-y-auto px-4 py-6">
        <div className="mb-6">{header}</div>
        <nav aria-label="Main" className="flex flex-col gap-5">
          {groups.map((g, gi) => (
            <div key={gi} className="flex flex-col gap-0.5">
              {g.title && <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{g.title}</p>}
              {g.items.map((it) => {
                if (it.soon) {
                  return (
                    <span key={it.label} className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted/70">
                      <Icon name={it.icon} />
                      {it.label}
                      <SoonTag />
                    </span>
                  );
                }
                const active = isActive(it);
                return (
                  <Link
                    key={it.href}
                    href={it.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm transition ${
                      active
                        ? "bg-midnight-2 font-semibold text-cloud shadow-[var(--shadow-card)] ring-1 ring-line"
                        : "font-medium text-silver hover:bg-midnight-2/70 hover:text-snow"
                    }`}
                  >
                    <Icon name={it.icon} />
                    {it.label}
                    <Badge n={it.badge} />
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="min-h-6 flex-1" />
        {pinned}
        {footer && <div className="mt-5 px-2">{footer}</div>}
      </aside>
    </div>
  );
}

export function MobileNav({
  header,
  action,
  tabs,
  center,
  groups,
  footer,
}: {
  header: ReactNode;
  /** Round button on the right of the top bar (e.g. emergency). */
  action?: ReactNode;
  /** Exactly four tabs: two either side of the center button, or four in a row. */
  tabs: TabItem[];
  /** Big round button in the middle of the tab bar. */
  center?: { href: string; label: string; ariaLabel: string };
  groups: NavGroup[];
  footer?: ReactNode;
}) {
  const isActive = useIsActive();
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

  const tab = (t: TabItem) => {
    const active = isActive(t);
    return (
      <Link
        key={t.href}
        href={t.href}
        aria-current={active ? "page" : undefined}
        className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? "text-cloud" : "text-muted"}`}
      >
        <Icon name={t.icon} size={22} />
        {t.label}
      </Link>
    );
  };
  const moreActive = !tabs.some((t) => isActive(t)) && !(center && isActive(center));
  const pending = groups.some((g) => g.items.some((i) => (i.badge ?? 0) > 0));

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-midnight/95 px-4 py-2.5 backdrop-blur lg:hidden print:hidden">
        <div className="min-w-0">{header}</div>
        {action}
      </header>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-midnight-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-18px_rgba(16,24,48,0.4)] lg:hidden print:hidden"
      >
        {tab(tabs[0])}
        {tab(tabs[1])}
        {center ? (
          <Link href={center.href} className="-mt-6 flex flex-col items-center gap-1 text-[11px] font-semibold text-snow" aria-label={center.ariaLabel}>
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-cloud text-white shadow-[0_10px_20px_-8px_rgba(59,107,255,0.7)] ring-[5px] ring-midnight">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            {center.label}
          </Link>
        ) : (
          tabs[2] && tab(tabs[2])
        )}
        {tab(center ? tabs[2] : tabs[3])}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          className={`relative flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${moreActive && !open ? "text-cloud" : "text-muted"}`}
        >
          <Icon name="more" size={22} />
          More
          {pending && <span className="absolute right-[22%] top-2 h-2.5 w-2.5 rounded-full bg-violet ring-2 ring-midnight-2" />}
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="All pages">
          <button type="button" className="absolute inset-0 bg-night/50" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-midnight-2 px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line" />
            {groups.map((g, gi) => (
              <div key={gi} className="mb-4">
                {g.title && <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{g.title}</p>}
                <div className="grid grid-cols-2 gap-2">
                  {g.items.map((it) => {
                    if (it.soon) {
                      return (
                        <span key={it.label} className="flex min-h-12 items-center gap-2.5 rounded-xl border border-line px-3 text-sm font-semibold text-muted/70">
                          <Icon name={it.icon} />
                          {it.label}
                          <SoonTag />
                        </span>
                      );
                    }
                    const active = isActive(it);
                    return (
                      <Link
                        key={it.href}
                        href={it.href}
                        className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-3 text-sm font-semibold ${
                          active ? "border-cloud/40 bg-cloud/10 text-cloud" : "border-line bg-midnight text-snow"
                        }`}
                      >
                        <Icon name={it.icon} />
                        {it.label}
                        <Badge n={it.badge} />
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
            {footer && <div className="border-t border-line px-2 pt-4">{footer}</div>}
          </div>
        </div>
      )}
    </>
  );
}

/** Repaints the page in a theme and remembers it on this device. */
function applyTheme(next: Theme) {
  const root = document.documentElement;
  root.classList.remove("theme-light", "theme-dark");
  root.classList.add(`theme-${next}`);
  document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=${THEME_MAX_AGE}; samesite=lax`;
}

/** Light / dark switch. Saves the choice on this device and repaints at once. */
export function ThemeToggle({ initial, className = "" }: { initial: Theme; className?: string }) {
  const router = useRouter();
  const [theme, setTheme] = useState<Theme>(initial);
  const choose = (next: Theme) => {
    applyTheme(next);
    setTheme(next);
    router.refresh();
  };
  const option = (value: Theme, label: string, icon: ReactNode) => (
    <button
      type="button"
      onClick={() => choose(value)}
      aria-pressed={theme === value}
      className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
        theme === value ? "bg-midnight-2 text-snow shadow-[var(--shadow-card)] ring-1 ring-line" : "text-muted hover:text-snow"
      }`}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Appearance" className={`flex gap-1 rounded-xl border border-line bg-midnight p-1 ${className}`}>
      {option(
        "light",
        "Light",
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>,
      )}
      {option(
        "dark",
        "Dark",
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
        </svg>,
      )}
    </div>
  );
}

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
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
    case "staff":
      return <svg {...common}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" /><path d="M16 4.5a3.2 3.2 0 010 6.3M18.5 14.8c1.4.8 2.3 2.4 2.5 4.7" /></svg>;
    case "more":
      return <svg {...common}><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></svg>;
    case "fleet":
      return <svg {...common}><path d="M3 13a9 9 0 0118 0" /><path d="M12 13l4-4" /><circle cx="12" cy="13" r="1.3" /><path d="M5 19h14" /></svg>;
    case "health":
      return <svg {...common}><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg>;
    case "customers":
      return <svg {...common}><path d="M4 21V8l8-5 8 5v13" /><path d="M9 21v-6h6v6M4 21h16" /></svg>;
    case "registry":
      return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M7 9h10M7 13h10M7 17h6" /></svg>;
    case "catalog":
      return <svg {...common}><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></svg>;
    case "audit":
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case "lighting":
      return <svg {...common}><path d="M9 3h6l-1 7h-4z" /><path d="M12 10v4M6 21l6-7 6 7" /></svg>;
  }
}
