import { ComingSoon, PageHeader } from "@/components/ui";

export default function SchedulePage() {
  return (
    <>
      <PageHeader title="Plan ahead" subtitle="Every Sunday morning, Christmas Eve, and everything in between." />
      <ComingSoon title="Weekly, one-off and default schedules">
        Weekly blocks, date ranges planned months ahead, and a default playlist so a screen is never
        blank.
      </ComingSoon>
    </>
  );
}
