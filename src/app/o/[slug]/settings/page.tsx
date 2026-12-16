import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { loadOrg } from "@/lib/tenant";

export default async function SettingsPage(props: PageProps<"/o/[slug]/settings">) {
  const { slug } = await props.params;
  const { supabase, org, role, words } = await loadOrg(slug);

  const { data: members } = await supabase
    .from("memberships")
    .select("id, role, profiles(email, full_name)")
    .eq("org_id", org.id)
    .order("role");

  return (
    <>
      <PageHeader title="Settings" subtitle={`${words.Org} details, people and roles.`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">{words.Org}</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Name</dt><dd>{org.name}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Time zone</dt><dd>{org.time_zone}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Your role</dt><dd className="capitalize">{role ?? "Vistrel staff"}</dd></div>
          </dl>
          <Link href={`/o/${slug}/brand`} className="mt-4 inline-block text-sm font-medium text-cloud hover:underline">Brand kit: logo, colours and fonts</Link>
        </Card>
        <Card>
          <h2 className="mb-3 text-lg font-semibold">People</h2>
          <ul className="divide-y divide-line text-sm">
            {(members ?? []).map((m) => {
              const p = m.profiles as unknown as { email: string; full_name: string | null } | null;
              return (
                <li key={m.id} className="flex justify-between py-2">
                  <span>{p?.full_name ?? p?.email}</span>
                  <span className="capitalize text-muted">{m.role}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted">Inviting your team from here comes in the next build step.</p>
        </Card>
      </div>
    </>
  );
}
