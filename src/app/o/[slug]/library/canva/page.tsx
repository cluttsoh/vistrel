import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { campusName } from "@/lib/access";
import { getStaffRole } from "@/lib/auth";
import { accessToken, CanvaError, canvaConfig, getConnection, listDesigns, missingCanvaSettings, type CanvaDesign } from "@/lib/canva/client";
import { loadScreens } from "@/lib/content/data";
import { screenSizes } from "@/lib/content/sizes";
import { loadOrg } from "@/lib/tenant";
import { disconnectCanva } from "./actions";
import { CanvaImporter } from "./importer";

export default async function CanvaImportPage(props: PageProps<"/o/[slug]/library/canva">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const param = (k: string) => (typeof search[k] === "string" ? (search[k] as string) : "");
  const { supabase, org, userId, canUpload, campuses, homeCampusId, uploadPlaces, needsApproval } = await loadOrg(slug);
  if (!canUpload) redirect(`/o/${slug}/library`);

  const header = (
    <PageHeader
      title="Import from Canva"
      subtitle="Bring designs from your Canva account into your library, sized for your screens."
      action={<ButtonLink href={`/o/${slug}/library`} variant="secondary">Back to library</ButtonLink>}
    />
  );
  const notices = (
    <>
      {param("error") && <div className="mb-4"><Notice tone="error">{param("error")}</Notice></div>}
      {param("notice") && <div className="mb-4"><Notice>{param("notice")}</Notice></div>}
    </>
  );

  const cfg = canvaConfig();
  if (!cfg) {
    const staff = await getStaffRole();
    return (
      <>
        {header}
        <Card>
          <p className="font-semibold">Canva import is almost ready.</p>
          <p className="mt-2 text-sm text-muted">
            Vistrel Cloud is being registered with Canva. Once that&apos;s done you&apos;ll connect your own Canva account here and bring
            designs straight into your library. Until then, download your design from Canva as a PNG or MP4 and use Upload graphics in
            the <Link href={`/o/${slug}/library`} className="text-cloud hover:underline">library</Link>.
          </p>
          {staff && (
            <div className="mt-4">
              <Notice tone="warn">
                Staff only: this deployment can&apos;t see {missingCanvaSettings().join(" and ")}. In Netlify, check the exact name, that
                its scopes include Functions, and that it has a value for the Production context, then redeploy.
              </Notice>
            </div>
          )}
        </Card>
      </>
    );
  }

  const connectHref = `/api/canva/connect?slug=${encodeURIComponent(slug)}`;
  const connectCard = (message?: string) => (
    <Card>
      {message && <div className="mb-4"><Notice tone="warn">{message}</Notice></div>}
      <p className="font-semibold">Connect your Canva account</p>
      <p className="mt-2 text-sm text-muted">
        Each person connects their own Canva account. Vistrel Cloud can only see your designs&apos; names and previews and export the
        ones you pick. It never changes anything in Canva. You can disconnect any time.
      </p>
      <a
        href={connectHref}
        className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-cloud px-4 text-sm font-semibold text-white hover:bg-cloud-hover"
      >
        Connect Canva
      </a>
    </Card>
  );

  const connection = await getConnection(userId);
  if (!connection) {
    return (
      <>
        {header}
        {notices}
        {connectCard()}
      </>
    );
  }

  const q = param("q").slice(0, 255);
  let designs: CanvaDesign[] = [];
  let continuation: string | null = null;
  try {
    const token = await accessToken(cfg, userId);
    ({ designs, continuation } = await listDesigns(token, { query: q || undefined, continuation: param("after") || undefined }));
  } catch (err) {
    if (err instanceof CanvaError && err.needsReconnect) {
      return (
        <>
          {header}
          {connectCard(err.message)}
        </>
      );
    }
    return (
      <>
        {header}
        <Notice tone="error">{err instanceof CanvaError ? err.message : "Canva couldn't be reached. Please try again in a moment."}</Notice>
      </>
    );
  }

  // Which of these designs are already in the library (works before the database update too).
  const imported: Record<string, number> = {};
  if (designs.length) {
    const { data } = await supabase.from("media").select("canva_design_id").eq("org_id", org.id).in("canva_design_id", designs.map((d) => d.id));
    for (const r of (data ?? []) as { canva_design_id: string }[]) imported[r.canva_design_id] = (imported[r.canva_design_id] ?? 0) + 1;
  }

  const screens = await loadScreens(supabase, org.id);
  const sizes = screenSizes(screens);
  const hasCampuses = campuses.length > 0;

  return (
    <>
      {header}
      {notices}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <form className="flex min-w-0 flex-1 gap-2" action={`/o/${slug}/library/canva`}>
          <input
            name="q"
            defaultValue={q}
            placeholder="Search your Canva designs"
            aria-label="Search your Canva designs"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-midnight px-3 text-sm focus:border-cloud focus:outline-none"
          />
          <button className="min-h-11 rounded-lg border border-line bg-midnight-3 px-4 text-sm font-semibold hover:border-cloud">Search</button>
        </form>
        <form action={disconnectCanva} className="flex items-center gap-2 text-sm text-muted">
          <input type="hidden" name="slug" value={slug} />
          <span>Connected{connection.displayName ? ` as ${connection.displayName}` : ""}</span>
          <button className="min-h-9 rounded-md px-2 text-xs hover:text-snow">Disconnect</button>
        </form>
      </div>

      {designs.length === 0 ? (
        <Card>
          <p className="text-silver">{q ? `No Canva designs match “${q}”.` : "No designs in this Canva account yet."}</p>
        </Card>
      ) : (
        <CanvaImporter
          slug={slug}
          orgId={org.id}
          designs={designs}
          imported={imported}
          sizes={sizes}
          places={hasCampuses ? uploadPlaces.map((id) => ({ id, label: campusName(campuses, id) })) : []}
          defaultPlace={homeCampusId}
          needsApproval={needsApproval}
        />
      )}

      {(continuation || param("after")) && (
        <div className="mt-6 flex gap-3">
          {param("after") && (
            <ButtonLink href={`/o/${slug}/library/canva${q ? `?q=${encodeURIComponent(q)}` : ""}`} variant="secondary">
              Back to newest
            </ButtonLink>
          )}
          {continuation && (
            <ButtonLink href={`/o/${slug}/library/canva?${new URLSearchParams({ ...(q ? { q } : {}), after: continuation })}`} variant="secondary">
              More designs
            </ButtonLink>
          )}
        </div>
      )}
    </>
  );
}
