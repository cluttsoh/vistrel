import Link from "next/link";
import { Logo } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { AdminNav } from "./admin-nav";

const nav = [
  { href: "/admin", label: "Fleet" },
  { href: "/admin/health", label: "Screen health" },
  { href: "/admin/organizations", label: "Customers" },
  { href: "/admin/panels", label: "Panel registry" },
  { href: "/admin/catalog", label: "Panel catalog" },
  { href: "/admin/audit", label: "Audit log" },
  { href: "/admin/staff", label: "Staff", ownerOnly: true },
];

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { staffRole, email } = await requireStaff();
  return (
    <div className="flex min-h-full flex-1 flex-col bg-[radial-gradient(900px_420px_at_85%_-80px,rgba(59,107,255,0.14),rgba(59,107,255,0))]">
      <div className="spectrum-rule h-[3px]" />
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-8">
          <Link href="/admin" className="flex items-center gap-3">
            <Logo className="h-7 w-auto" />
            <span className="rounded-md border border-cyan/40 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-cyan">
              Admin
            </span>
          </Link>
          <div className="order-last w-full min-w-0 xl:order-none xl:w-auto xl:flex-1">
            <AdminNav items={nav.filter((n) => !n.ownerOnly || staffRole === "platform_owner")} />
          </div>
          <div className="ml-auto flex items-center gap-3 text-xs text-muted">
            <Link href="/account" className="flex items-center gap-2 hover:text-snow">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-midnight-3 text-[11px] font-bold uppercase text-silver">
                {email.slice(0, 2)}
              </span>
              <span className="hidden 2xl:inline">
                {email}
                <span className="block text-[11px] capitalize text-muted">{staffRole.replace("_", " ")}</span>
              </span>
            </Link>
            <form action="/auth/signout" method="post">
              <button className="rounded-lg px-2 py-2 hover:bg-white/5 hover:text-snow">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-8">{children}</main>
    </div>
  );
}
