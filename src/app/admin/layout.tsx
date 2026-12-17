import Link from "next/link";
import { cookies } from "next/headers";
import { Logo } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";
import { AdminNav } from "./admin-nav";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { supabase, staffRole, email } = await requireStaff();
  const [{ count: openAlerts }, cookieStore] = await Promise.all([
    supabase.from("panel_alerts").select("id", { count: "exact", head: true }).is("resolved_at", null),
    cookies(),
  ]);
  const theme = parseTheme(cookieStore.get(THEME_COOKIE)?.value);

  const brand = (
    <>
      <Logo className="h-7 w-auto" />
      <span className="rounded-md border border-cloud/40 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-cloud">Admin</span>
    </>
  );
  const account = (
    <div className="flex flex-col gap-2 px-1">
      <Link href="/account" className="flex min-w-0 items-center gap-2.5 rounded-lg hover:text-snow">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cloud/15 text-[11px] font-bold uppercase text-cloud">
          {email.slice(0, 2)}
        </span>
        <span className="min-w-0 text-xs">
          <span className="block truncate font-medium text-snow">{email}</span>
          <span className="block capitalize text-muted">{staffRole.replace("_", " ")}</span>
        </span>
      </Link>
      <form action="/auth/signout" method="post">
        <button className="text-xs font-medium text-muted hover:text-snow">Sign out</button>
      </form>
    </div>
  );
  const navProps = { isOwner: staffRole === "platform_owner", openAlerts: openAlerts ?? 0, brand, account, theme };

  return (
    <div className="flex min-h-full flex-1">
      <AdminNav variant="side" {...navProps} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="spectrum-rule h-[3px] print:hidden" />
        <AdminNav variant="mobile" {...navProps} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-28 sm:px-8 lg:px-10 lg:pt-9 lg:pb-12">{children}</main>
      </div>
    </div>
  );
}
