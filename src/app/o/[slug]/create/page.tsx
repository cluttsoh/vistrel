import { ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { signPaths } from "@/lib/content/data";
import { loadBrand, loadCanvasSizes } from "@/lib/design/data";
import { loadCustomFonts } from "@/lib/design/fonts-data";
import { shelfFor } from "@/lib/design/templates";
import { docPaths, type DesignDoc } from "@/lib/design/types";
import { aiConfigured, monthlyLimit } from "@/lib/ai/run";
import { aiUsedThisMonth } from "@/lib/ai/usage";
import { loadOrg } from "@/lib/tenant";
import { AiBox } from "./ai-box";
import { Gallery, type SavedDesign } from "./gallery";

export const metadata = { title: "Create" };

export default async function CreatePage(props: PageProps<"/o/[slug]/create">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, org, userId, canEdit, canUpload, needsApproval } = await loadOrg(slug);

  const added = typeof search.added === "string" ? search.added : null;
  const aiOn = aiConfigured();
  const [{ brand, saved }, sizes, { data: rows }, aiUsed] = await Promise.all([
    loadBrand(supabase, org),
    loadCanvasSizes(supabase, org.id),
    supabase
      .from("designs")
      .select("id, name, width_px, height_px, parts, doc, created_by, updated_at")
      .eq("org_id", org.id)
      .order("updated_at", { ascending: false })
      .limit(60),
    aiOn && canUpload ? aiUsedThisMonth(org.id).catch(() => 0) : Promise.resolve(0),
  ]);

  // Designs with no picture in the library yet (e.g. just added from a pack).
  const ids = (rows ?? []).map((d) => d.id);
  const { data: saved_ } = ids.length
    ? await supabase.from("media").select("design_id").in("design_id", ids)
    : { data: [] as { design_id: string }[] };
  const inLibrary = new Set((saved_ ?? []).map((m) => m.design_id as string));
  const designs: SavedDesign[] = (rows ?? []).map((d) => ({
    id: d.id,
    name: d.name,
    parts: d.parts,
    doc: d.doc as DesignDoc,
    updatedAt: d.updated_at,
    canChange: canEdit || d.created_by === userId,
    inLibrary: inLibrary.has(d.id),
  }));
  const paths = designs.flatMap((d) => docPaths(d.doc));
  if (brand.logoPath) paths.push(brand.logoPath);
  const [urls, fonts] = await Promise.all([signPaths(supabase, paths).then((m) => Object.fromEntries(m)), loadCustomFonts(supabase, org.id)]);

  return (
    <>
      <PageHeader
        title="Create"
        subtitle="Make wayfinding, welcome and event graphics in your own colours. Saved designs go straight into your library."
        action={<ButtonLink href={`/o/${slug}/brand`} variant="secondary">Brand kit</ButtonLink>}
      />
      {!saved && (
        <Card className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-semibold">Add your logo and colours first</p>
            <p className="mt-1 text-sm text-muted">Every template below picks them up automatically. Until then you&apos;ll see sample colours.</p>
          </div>
          {canEdit && <ButtonLink href={`/o/${slug}/brand`}>Set up brand kit</ButtonLink>}
        </Card>
      )}
      {added && (
        <div className="mb-6">
          <Notice>The {added === "easter" ? "Easter" : "Christmas"} pack is in Your designs below. Open each one, put in your own times, and save it to send it to the library.</Notice>
        </div>
      )}
      {!canUpload && <div className="mb-6"><Notice>You can look around, but making graphics needs a contributor role or higher.</Notice></div>}
      <div className="mb-10">
        <AiBox slug={slug} sizes={sizes} configured={aiOn} canCreate={canUpload} used={aiUsed} limit={monthlyLimit()} needsApproval={needsApproval} />
      </div>
      <Gallery
        slug={slug}
        brand={brand}
        sizes={sizes}
        designs={designs}
        urls={urls}
        shelf={shelfFor(org.kind)}
        canCreate={canUpload}
        timeZone={org.time_zone || "America/New_York"}
        fonts={fonts}
      />
    </>
  );
}
