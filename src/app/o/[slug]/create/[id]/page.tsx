import { notFound } from "next/navigation";
import { Notice } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { signPaths } from "@/lib/content/data";
import { loadBrand, loadCanvasSizes } from "@/lib/design/data";
import { blankDoc, shelfFor } from "@/lib/design/templates";
import { buildForChurch, resolveTemplate } from "@/lib/design/library-server";
import { docPaths, type DesignDoc } from "@/lib/design/types";
import { ownPath } from "@/lib/design/validate";
import { loadOrg } from "@/lib/tenant";
import { imagesConfigured } from "@/lib/ai/image";
import { aiImagesLeft } from "@/lib/ai/usage";
import { SOURCE_INFO, stockSource } from "@/lib/design/stock";
import { loadCustomFonts } from "@/lib/design/fonts-data";
import type { EditorPhoto } from "../photo-actions";
import { Editor, type LibraryPicture } from "./editor";
import type { SetSibling } from "./set-dialog";

export const metadata = { title: "Design" };

export default async function DesignPage(props: PageProps<"/o/[slug]/create/[id]">) {
  const { slug, id } = await props.params;
  const search = await props.searchParams;
  const { supabase, org, userId, canEdit, canUpload } = await loadOrg(slug);

  const [{ brand }, sizes, { data: media }, { data: clips }] = await Promise.all([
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
    supabase
      .from("media")
      .select("title, storage_path, duration_ms")
      .eq("org_id", org.id)
      .eq("kind", "video")
      .is("design_id", null)
      .order("created_at", { ascending: false })
      .limit(30),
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
    const template = await resolveTemplate(typeof search.template === "string" ? search.template : null, shelfFor(org.kind));
    doc = template ? await buildForChurch(template, size, brand, org) : blankDoc(size.width, size.height, brand);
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

  // Free photos and AI backgrounds this church brought in before.
  const aiOn = imagesConfigured();
  const [{ data: assetRows }, aiLeft, fonts] = await Promise.all([
    createAdminClient()
      .from("design_assets")
      .select("id, kind, storage_path, width_px, height_px, title, credit, credit_url")
      .eq("org_id", org.id)
      .eq("status", "ready")
      .in("kind", ["stock", "ai"])
      .not("storage_path", "is", null)
      .order("created_at", { ascending: false })
      .limit(48),
    aiOn ? aiImagesLeft(org.id) : Promise.resolve(0),
    loadCustomFonts(supabase, org.id),
  ]);

  const pictures: LibraryPicture[] = (media ?? []).map((m) => ({
    path: m.storage_path,
    title: m.title ?? "Untitled",
    width: m.width_px,
    height: m.height_px,
  }));
  // The other sizes of this design's set, to keep them in step.
  let siblings: SetSibling[] = [];
  if (doc.series?.id && designId) {
    const { data: sib } = await supabase
      .from("designs")
      .select("id, name, doc, created_by")
      .eq("org_id", org.id)
      .filter("doc->series->>id", "eq", doc.series.id)
      .neq("id", designId)
      .limit(20);
    siblings = (sib ?? []).map((d) => ({ id: d.id as string, name: d.name as string, doc: d.doc as DesignDoc, canChange: canEdit || d.created_by === userId }));
  }

  const assetPaths = (assetRows ?? []).map((a) => a.storage_path as string);
  const paths = [...docPaths(doc), ...pictures.map((p) => p.path), ...(clips ?? []).map((c) => c.storage_path as string), ...assetPaths, ...siblings.flatMap((s) => docPaths(s.doc))];
  if (brand.logoPath) paths.push(brand.logoPath);
  const urls = Object.fromEntries(await signPaths(supabase, paths));
  const photos: EditorPhoto[] = (assetRows ?? [])
    .filter((a) => urls[a.storage_path as string])
    .map((a) => ({
      id: a.id as string,
      kind: a.kind as "stock" | "ai",
      path: a.storage_path as string,
      url: urls[a.storage_path as string],
      title: (a.title as string | null) ?? "Photo",
      width: a.width_px as number | null,
      height: a.height_px as number | null,
      credit: a.credit as string | null,
      creditUrl: a.credit_url as string | null,
    }));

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
      photos={photos}
      sizes={sizes}
      siblings={siblings}
      fonts={fonts}
      videos={(clips ?? [])
        .filter((c) => urls[c.storage_path as string])
        .map((c) => ({ path: c.storage_path as string, title: (c.title as string | null) ?? "Video", seconds: ((c.duration_ms as number | null) ?? 0) / 1000, url: urls[c.storage_path as string] }))}
      photoTools={{ stock: !!stockSource(), stockSource: stockSource() ? SOURCE_INFO[stockSource()!] : null, ai: aiOn, aiLeft }}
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
