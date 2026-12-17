import type { Metadata } from "next";
import Link from "next/link";
import { Card, Logo } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { AccountForm } from "./account-form";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const { supabase, userId, email } = await requireUser();
  const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-5 py-10">
      <div className="mb-8 flex items-center justify-between">
        <Logo />
        <Link href="/o" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-cloud hover:underline"><span aria-hidden className="text-lg leading-none">‹</span> Back</Link>
      </div>
      <h1 className="mb-1 text-2xl font-bold">Your account</h1>
      <p className="mb-6 text-sm text-muted">Signed in as {email}</p>
      <Card>
        <AccountForm fullName={profile?.full_name ?? ""} />
      </Card>
    </main>
  );
}
