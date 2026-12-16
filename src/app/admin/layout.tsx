import Link from "next/link";
import { Logo } from "@/components/ui";
import { requireStaff } from "@/lib/auth";

const nav = [
  { href: "/admin", label: "Fleet" },
  { href: "/admin/health", label: "Screen health" },
  { href: "/admin/organizations", label: "Organizations" },
  { href: "/admin/panels", label: "Panel registry" },
  { href: "/admin/catalog", label: "Panel catalog" },
  { href: "/admin/audit", label: "Audit log" },
  { href: "/admin/staff", label: "Staff", ownerOnly: true },
];

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { staffRole, email } = await requireStaff();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b border-line bg-midnight-2">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo className="h-6 w-auto" />
            <span className="rounded bg-cloud/20 px-2 py-0.5 text-xs font-semibold uppercase tracking-widest text-cloud">
              Staff
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs text-muted">
            <Link href="/account" className="hover:text-snow">{email} · {staffRole.replace("_", " ")}</Link>
            <form action="/auth/signout" method="post">
              <button className="hover:text-snow">Sign out</button>
            </form>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-4 sm:px-6">
          {nav.filter((n) => !n.ownerOnly || staffRole === "platform_owner").map((n) => (
            <Link key={n.href} href={n.href} className="whitespace-nowrap px-3 py-2 text-sm text-muted hover:text-snow">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="spectrum-rule opacity-60" />
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
