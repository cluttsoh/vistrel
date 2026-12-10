import Link from "next/link";
import { Button, Card, PageHeader, StatusDot } from "@/components/ui";
import { loadOrg } from "@/lib/tenant";
import { renamePanel } from "./actions";

export default async function PanelsPage(props: PageProps<"/o/[slug]/panels">) {
  const { slug } = await props.params;
  const { supabase, org, canManage, words } = await loadOrg(slug);

  const { data: panels } = await supabase
    .from("panels")
    .select("id, friendly_name, serial_number, model, status, width_px, height_px, firmware_version, last_seen_at, campuses(name)")
    .eq("org_id", org.id)
    .order("friendly_name");

  return (
    <>
      <PageHeader title="Screens" subtitle="Give each screen a name everyone recognizes, like “Lobby left”." />
      <div className="space-y-3">
        {(panels ?? []).map((p) => (
          <Card key={p.id}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                {canManage ? (
                  <form action={renamePanel} className="flex max-w-md gap-2">
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="slug" value={slug} />
                    <input
                      name="friendly_name"
                      defaultValue={p.friendly_name ?? ""}
                      placeholder={p.serial_number}
                      aria-label="Screen name"
                      className="min-h-11 flex-1 rounded-lg border border-line bg-midnight px-3 font-semibold focus:border-cloud focus:outline-none"
                    />
                    <Button variant="secondary">Save</Button>
                  </form>
                ) : (
                  <p className="font-semibold">{p.friendly_name ?? p.serial_number}</p>
                )}
                <p className="mt-2 text-xs text-muted">
                  {(p.campuses as unknown as { name: string } | null)?.name ?? `No ${words.site}`} · Serial {p.serial_number}
                  {p.model ? ` · ${p.model}` : ""}
                  {p.width_px && p.height_px ? ` · ${p.width_px}×${p.height_px}px` : ""}
                  {p.firmware_version ? ` · Firmware ${p.firmware_version}` : ""}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <StatusDot status={p.status as "online" | "offline" | "unknown"} />
                <Link href={`/o/${slug}/panels/${p.id}`} className="text-sm text-cloud hover:underline">
                  Preview
                </Link>
              </div>
            </div>
          </Card>
        ))}
        {(panels ?? []).length === 0 && (
          <Card>
            <p className="text-sm text-muted">No screens are assigned to your {words.org} yet.</p>
          </Card>
        )}
      </div>
    </>
  );
}
