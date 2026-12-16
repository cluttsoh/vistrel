import { notFound } from "next/navigation";
import { signPaths } from "@/lib/content/data";
import { loadBrand, loadCanvasSizes } from "@/lib/design/data";
import { blankDoc, findTemplate } from "@/lib/design/templates";
import { docPaths, type DesignDoc } from "@/lib/design/types";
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

  if (id === "new") {
    const sizeKey = typeof search.size === "string" ? search.size : sizes[0].key;
    const size = sizes.find((s) => s.key === sizeKey) ?? sizes[0];
    const template = findTemplate(typeof search.template === "string" ? search.template : null);
    doc = template ? template.build(size.width, size.height, brand, { timeZone: org.time_zone || undefined }) : blankDoc(size.width, size.height, brand);
    if (size.partWidths.length > 1) doc.screens = size.partWidths.map((w, i) => ({ width: w, label: size.partLabels[i] }));
    name = template ? template.name : "Untitled design";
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

  return (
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
}
