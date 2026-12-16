"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "", label: "Home" },
  { href: "/panels", label: "Screens" },
  { href: "/create", label: "Create" },
  { href: "/library", label: "Library" },
  { href: "/playlists", label: "Playlists" },
  { href: "/schedule", label: "Plan ahead" },
  { href: "/emergency", label: "Emergency" },
  { href: "/settings", label: "Settings" },
];

export function TenantNav({ slug }: { slug: string }) {
  const path = usePathname();
  const base = `/o/${slug}`;
  return (
    <nav className="flex gap-1 overflow-x-auto px-4 sm:px-6">
      {items.map((item) => {
        const href = base + item.href;
        const active = item.href === "" ? path === base : path.startsWith(href);
        return (
          <Link
            key={item.label}
            href={href}
            className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition ${
              active ? "border-cloud text-snow" : "border-transparent text-muted hover:text-snow"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
