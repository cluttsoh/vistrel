import { notFound } from "next/navigation";
import { Notice } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { signPaths } from "@/lib/content/data";
import { loadBrand, loadCanvasSizes } from "@/lib/design/data";
import { blankDoc, findTemplate } from "@/lib/design/templates";
import { docPaths, type DesignDoc } from "@/lib/design/types";
import { ownPath } from "@/lib/design/validate";
import { loadOrg } from "@/lib/tenant";
import { Editor, type LibraryPicture } from "./editor";

export const metadata = { title: "Design" };

export default async function DesignPage(props: PageProps<"/o/[slug]/create/[id]">) {
  const { slug, id } = await props.params;
  const search = await props.searchParams;
  const { supabase, org, userId, canEdit, canUpload } = await loadOrg(slug);

  const [{ brand }, sizes, { data: media }] = await Promise.all([
    loadBrand(supabase, org),
    loadCanvasSizes(supabase, org.id),
    supabase
      .from("media")
      .select("id, title, storage_path, width_px, height_px")
      .eq("org_id", org.id)
      .eq("kind", "image")
      .is("design_id", null)
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  let doc: DesignDoc;
  let name: string;
  let designId: string | null = null;
  let templateId: string | null = null;
  let canOverwrite = canUpload;
  let wideNote: string | null = null;

  if (id === "new") {
    const sizeKey = typeof search.size === "string" ? search.size : sizes[0].key;
    const size = sizes.find((s) => s.key === sizeKey) ?? sizes[0];
    const template = findTemplate(typeof search.template === "string" ? search.template : null);
    doc = template ? template.build(size.width, size.height, brand, { timeZone: org.time_zone || undefined }) : blankDoc(size.width, size.height, brand);
    // A wide picture just uploaded for screens side by side: it fills the
    // canvas, ready to save as one graphic per screen.
    const picture = typeof search.picture === "string" && ownPath(search.picture, org.id) ? search.picture : null;
    if (picture) {
      doc = { ...doc, photo: { path: picture, dim: 0 }, layers: [] };
      wideNote = `Your picture is sized for ${size.partWidths.length} screens side by side. The lines show where each screen ends. Add words if you like, then press Save: each screen gets its own part.`;
    }
    if (size.partWidths.length > 1) doc.screens = size.partWidths.map((w, i) => ({ width: w, label: size.partLabels[i] }));
    name = picture ? "Wide picture" : template ? template.name : "Untitled design";
    templateId = template?.id ?? null;
  } else {
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { data } = await supabase
      .from("designs")
      .select("id, name, template_id, doc, created_by")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle();
    if (!data) notFound();
    doc = data.doc as DesignDoc;
    name = data.name;
    designId = data.id;
    templateId = data.template_id;
    canOverwrite = canEdit || data.created_by === userId;
  }

  const pictures: LibraryPicture[] = (media ?? []).map((m) => ({
    path: m.storage_path,
    title: m.title ?? "Untitled",
    width: m.width_px,
    height: m.height_px,
  }));
  const paths = [...docPaths(doc), ...pictures.map((p) => p.path)];
  if (brand.logoPath) paths.push(brand.logoPath);
  const urls = Object.fromEntries(await signPaths(supabase, paths));

  // Just made by AI graphics: say so, and pass on anything to double-check.
  let aiNote: string | null = null;
  const aiJob = typeof search.ai === "string" && /^[0-9a-f-]{36}$/i.test(search.ai) ? search.ai : null;
  if (aiJob && designId) {
    const { data: job } = await createAdminClient()
      .from("ai_generations")
      .select("note")
      .eq("id", aiJob)
      .eq("org_id", org.id)
      .eq("design_id", designId)
      .maybeSingle();
    if (job) aiNote = (job.note as string | null) ?? "";
  }

  const editor = (
    <Editor
      slug={slug}
      orgId={org.id}
      timeZone={org.time_zone || "America/New_York"}
      brand={brand}
      initialDoc={doc}
      initialName={name}
      designId={designId}
      templateId={templateId}
      canSave={canUpload}
      canOverwrite={canOverwrite}
      pictures={pictures}
      urls={urls}
    />
  );
  if (wideNote) {
    return (
      <>
        <div className="mb-4"><Notice>{wideNote}</Notice></div>
        {editor}
      </>
    );
  }
  if (aiNote === null) return editor;
  return (
    <>
      <div className="mb-4">
        <Notice>
          Made with AI. Check the words, dates and times, change anything you like, then press Save to put it in your library.
          {aiNote ? ` ${aiNote}` : ""}
        </Notice>
      </div>
      {editor}
    </>
  );
}
