import { ComingSoon, PageHeader } from "@/components/ui";

export default function LibraryPage() {
  return (
    <>
      <PageHeader title="Library" subtitle="Your graphics and videos, sized for your screens." />
      <ComingSoon title="Uploads, templates and playlists">
        Upload JPG, PNG or MP4, auto-fit to each screen, and build playlists. The storage bucket and
        tables are ready; the screens come next.
      </ComingSoon>
    </>
  );
}
