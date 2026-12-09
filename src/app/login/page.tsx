import type { Metadata } from "next";
import { Logo } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const errors: Record<string, string> = {
  link: "That sign-in link has expired or was already used. Request a new one.",
  google: "Google sign-in isn't available right now. Use your email instead.",
};

export default async function LoginPage(props: PageProps<"/login">) {
  const params = await props.searchParams;
  const next = typeof params.next === "string" ? params.next : "/o";
  const error = typeof params.error === "string" ? errors[params.error] : undefined;

  return (
    <main className="flex flex-1 items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Logo className="h-10 w-auto" />
        </div>
        <div className="rounded-2xl border border-line bg-midnight-2 p-6 shadow-2xl shadow-black/40">
          <h1 className="mb-1 text-xl font-bold">Welcome back</h1>
          <p className="mb-6 text-sm text-muted">Sign in to manage what plays on your panels.</p>
          <LoginForm next={next} initialError={error} />
        </div>
        <p className="mt-6 text-center text-xs text-muted">
          Vistrel Cloud is invitation only. Ask your admin, or Vistrel support, for an invite.
        </p>
      </div>
    </main>
  );
}
