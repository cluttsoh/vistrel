import { ConfirmButton } from "@/components/confirm-button";
import { Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { STAFF_ROLES } from "@/lib/admin/accounts";
import { createAdminClient } from "@/lib/supabase/admin";
import { addStaff, changeStaffRole, removeStaff } from "../setup-actions";
import { SignInLinkButton } from "../sign-in-link";

const roleHelp: Record<string, string> = {
  platform_owner: "Platform owner: everything, including staff",
  support: "Support: set up churches, invite people, help make changes",
  installer: "Installer: panel registry and assigning panels",
  read_only: "Read only: look, don't touch",
};

export default async function StaffPage(props: PageProps<"/admin/staff">) {
  const { userId } = await requireStaff("platform_owner");
  const { error, notice } = await props.searchParams;
  // platform_staff is managed with the service role only.
  const { data: staff } = await createAdminClient()
    .from("platform_staff")
    .select("user_id, role, created_at, profiles(email, full_name)")
    .order("created_at");

  return (
    <>
      <PageHeader title="Vistrel staff" subtitle="Who can use this admin, and what they can do." />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <ul className="divide-y divide-line text-sm">
            {(staff ?? []).map((s) => {
              const p = s.profiles as unknown as { email: string; full_name: string | null } | null;
              const me = s.user_id === userId;
              return (
                <li key={s.user_id} className="space-y-2 py-3">
                  <p>
                    {p?.full_name ?? p?.email}{me ? " (you)" : ""}
                    {p?.full_name && <span className="block text-xs text-muted">{p.email}</span>}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <form action={changeStaffRole} className="flex gap-2">
                      <input type="hidden" name="user_id" value={s.user_id} />
                      <select name="role" defaultValue={s.role} className="min-h-9 rounded-lg border border-line bg-midnight px-2 text-sm">
                        {STAFF_ROLES.map((r) => <option key={r} value={r}>{r.replace("_", " ")}</option>)}
                      </select>
                      <Button variant="secondary" className="min-h-9">Save</Button>
                    </form>
                    {!me && (
                      <form action={removeStaff}>
                        <input type="hidden" name="user_id" value={s.user_id} />
                        <ConfirmButton message={`Remove ${p?.email} from Vistrel staff? Their account stays, without staff access.`}>Remove</ConfirmButton>
                      </form>
                    )}
                    {!me && p?.email && <SignInLinkButton email={p.email} />}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-4 text-lg font-semibold">Add staff</h2>
          <form action={addStaff} className="space-y-4">
            <Field label="Email" name="email" type="email" required placeholder="name@worshiptechresources.com" />
            <Select label="Role" name="role" defaultValue="support">
              {STAFF_ROLES.map((r) => <option key={r} value={r}>{roleHelp[r]}</option>)}
            </Select>
            <Button className="w-full">Add and invite</Button>
            <p className="text-xs text-muted">They get an invitation email if it can be delivered; otherwise use &quot;Sign-in link&quot; next to their name.</p>
          </form>
        </Card>
      </div>
    </>
  );
}
