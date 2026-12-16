import { Notice, PageHeader, ButtonLink } from "@/components/ui";
import { signPaths } from "@/lib/content/data";
import { loadBrand } from "@/lib/design/data";
import { loadOrg } from "@/lib/tenant";
import { BrandForm } from "./brand-form";

export const metadata = { title: "Brand kit" };

export default async function BrandPage(props: PageProps<"/o/[slug]/brand">) {
  const { slug } = await props.params;
  const { supabase, org, canEdit, words } = await loadOrg(slug);
  const { brand } = await loadBrand(supabase, org);
  const urls = Object.fromEntries(await signPaths(supabase, brand.logoPath ? [brand.logoPath] : []));

  return (
    <>
      <PageHeader
        title="Brand kit"
        subtitle={`Your logo, colours and fonts. Every template uses them, so graphics look like your ${words.org}.`}
        action={<ButtonLink href={`/o/${slug}/create`} variant="secondary">Create a graphic</ButtonLink>}
      />
      {!canEdit && <div className="mb-6"><Notice>Only owners, admins and editors can change the brand kit.</Notice></div>}
      <BrandForm slug={slug} orgId={org.id} orgName={org.name} initial={brand} urls={urls} canEdit={canEdit} />
    </>
  );
}
