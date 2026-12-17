"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface AdminNavItem {
  href: string;
  label: string;
}

/** Staff admin tabs, with the current page marked. */
export function AdminNav({ items }: { items: AdminNavItem[] }) {
  const path = usePathname();
  const isActive = (href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(href + "/"));
  return (
    <nav aria-label="Admin" className="-mx-1 flex gap-1 overflow-x-auto text-sm">
      {items.map((n) => {
        const active = isActive(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-lg px-3 py-2.5 transition ${
              active ? "bg-[#1A2440] font-semibold text-white shadow-[inset_0_-2px_0_#3B6BFF]" : "font-medium text-[#C9CFDB] hover:bg-white/5 hover:text-white"
            }`}
          >
            {n.label}
          </Link>
        );
      })}
      <span className="flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 font-medium text-[#6B7488]">
        Lighting
        <span className="rounded-md border border-magenta/40 px-1.5 text-[11px] font-semibold text-[#FF7AD9]">Soon</span>
      </span>
    </nav>
  );
}
