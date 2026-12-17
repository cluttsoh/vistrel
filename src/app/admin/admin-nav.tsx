"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { MobileNav, SideNav, ThemeToggle, type NavGroup } from "@/components/app-shell";
import type { Theme } from "@/lib/theme";

function adminGroups(isOwner: boolean, openAlerts: number): NavGroup[] {
  return [
    {
      items: [
        { href: "/admin", label: "Fleet", icon: "fleet", exact: true },
        { href: "/admin/health", label: "Screen health", icon: "health", badge: openAlerts },
      ],
    },
    {
      title: "Customers",
      items: [
        { href: "/admin/organizations", label: "Customers", icon: "customers" },
        { href: "/admin/panels", label: "Panel registry", icon: "registry" },
        { href: "/admin/catalog", label: "Panel catalog", icon: "catalog" },
        { href: "/admin/library", label: "Template library", icon: "create" },
      ],
    },
    {
      title: "Platform",
      items: [
        { href: "/admin/audit", label: "Audit log", icon: "audit" },
        ...(isOwner ? [{ href: "/admin/staff", label: "Staff", icon: "staff" as const }] : []),
        { href: "#lighting", label: "Lighting", icon: "lighting", soon: true },
      ],
    },
  ];
}

/** Staff admin frame: same sidebar and phone tabs as the church portal. */
export function AdminNav({
  variant,
  isOwner,
  openAlerts,
  brand,
  account,
  theme,
}: {
  variant: "side" | "mobile";
  isOwner: boolean;
  openAlerts: number;
  brand: ReactNode;
  account: ReactNode;
  theme: Theme;
}) {
  const groups = adminGroups(isOwner, openAlerts);
  const footer = (
    <div className="flex flex-col gap-4">
      <ThemeToggle initial={theme} />
      {account}
    </div>
  );
  const header = (
    <Link href="/admin" className="flex items-center gap-3 px-2 py-1">
      {brand}
    </Link>
  );
  if (variant === "side") return <SideNav header={header} groups={groups} footer={footer} />;
  return (
    <MobileNav
      header={header}
      tabs={[
        { href: "/admin", label: "Fleet", icon: "fleet", exact: true },
        { href: "/admin/health", label: "Health", icon: "health" },
        { href: "/admin/organizations", label: "Customers", icon: "customers" },
        { href: "/admin/panels", label: "Panels", icon: "registry" },
      ]}
      groups={groups}
      footer={footer}
    />
  );
}
