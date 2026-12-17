import Link from "next/link";

// Unknown pages, and organizations or items the signed-in person can't see.
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-5 py-16">
      <h1 className="mb-2 text-2xl font-bold">We couldn&apos;t find that page</h1>
      <p className="mb-6 text-sm text-muted">
        It may have been removed, or your account doesn&apos;t have access to it. If someone invited you, open the link from
        your invitation email, or ask them to invite this email address.
      </p>
      <Link href="/o" className="w-fit rounded-xl bg-cloud px-4 py-2 text-sm font-semibold text-white hover:bg-cloud-hover">
        Go to my organizations
      </Link>
    </main>
  );
}
