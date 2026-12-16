import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink, Card, Logo, Notice } from "@/components/ui";
import { getStaffRole, requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Choose where to work" };

// Landing page after sign-in: accepts pending invitations, then sends the user
// straight to their only organization, or lets them pick.
export default async function OrgPicker() {
  const { supabase, email } = await requireUser();
  await supabase.rpc("accept_pending_invitations");

  const [{ data: orgs }, staffRole] = await Promise.all([
    supabase.from("memberships").select("organizations(name, slug, kind, status)").order("created_at"),
    getStaffRole(),
  ]);

  const unique = new Map<string, { name: string; slug: string; kind: string }>();
  for (const row of orgs ?? []) {
    const o = row.organizations as unknown as { name: string; slug: string; kind: string; status: string } | null;
    if (o && o.status === "active") unique.set(o.slug, o);
  }
  const list = [...unique.values()];

  if (!staffRole && list.length === 1) redirect(`/o/${list[0].slug}`);

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-10">
      <div className="mb-8 flex items-center justify-between">
        <Logo />
        <form action="/auth/signout" method="post">
          <button className="text-sm text-muted hover:text-snow">Sign out</button>
        </form>
      </div>
      <h1 className="mb-1 text-2xl font-bold">Where are you working today?</h1>
      <p className="mb-6 text-sm text-muted">
        Signed in as {email} · <Link href="/account" className="text-cloud hover:underline">Your account and password</Link>
      </p>

      {staffRole && (
        <Card className="mb-6 border-cloud/50">
          <p className="text-sm text-silver">You are Vistrel staff ({staffRole.replace("_", " ")}).</p>
          <ButtonLink href="/admin" className="mt-3">Open the Vistrel admin</ButtonLink>
        </Card>
      )}

      <div className="space-y-3">
        {list.map((o) => (
          <Link
            key={o.slug}
            href={`/o/${o.slug}`}
            className="flex items-center justify-between rounded-2xl border border-line bg-midnight-2 p-5 transition hover:border-cloud"
          >
            <span className="font-semibold">{o.name}</span>
            <span className="text-xs uppercase tracking-widest text-muted">{o.kind}</span>
          </Link>
        ))}
      </div>

      {list.length === 0 && !staffRole && (
        <Notice tone="warn">
          Your account isn&apos;t linked to any organization yet. Ask your admin to invite this email address.
        </Notice>
      )}
    </main>
  );
}
