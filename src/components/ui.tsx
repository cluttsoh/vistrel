import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function Logo({ className = "h-7 w-auto", tone = "auto" }: { className?: string; tone?: "dark" | "light" | "auto" }) {
  // Official lockup from the brand pack; never retype the wordmark.
  // tone = the background it sits on; "auto" follows the light/dark theme.
  if (tone !== "auto") {
    const src = tone === "light" ? "/brand/vistrel-cloud-on-light.svg" : "/brand/vistrel-cloud-on-dark.svg";
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="Vistrel Cloud" className={className} />;
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/vistrel-cloud-on-light.svg" alt="Vistrel Cloud" className={`logo-on-light ${className}`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/vistrel-cloud-on-dark.svg" alt="" aria-hidden="true" className={`logo-on-dark ${className}`} />
    </>
  );
}

const buttonStyles = {
  primary: "bg-cloud text-white shadow-[0_10px_20px_-12px_rgba(59,107,255,0.8)] hover:bg-cloud-hover",
  secondary: "border border-line bg-midnight-2 text-snow shadow-[var(--shadow-card)] hover:border-cloud",
  danger: "bg-danger-soft text-danger-ink hover:brightness-95",
  ghost: "text-muted hover:text-snow",
} as const;

type Variant = keyof typeof buttonStyles;

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:opacity-50 ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return (
    <Link
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-midnight-2 p-5 shadow-[var(--shadow-card)] ${className}`}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  action,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  /** Small spaced capitals above the title, e.g. the date. */
  eyebrow?: string;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.08em] text-cloud">{eyebrow}</p>}
        <h1 className={`${eyebrow ? "mt-1.5 " : ""}text-[28px] font-bold leading-tight tracking-[-0.015em] sm:text-[34px]`}>{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-[15px] text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Field({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-silver">{label}</span>
      <input
        className="min-h-11 w-full rounded-xl border border-line bg-midnight-2 px-3 text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
        {...props}
      />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...props }: ComponentProps<"select"> & { label: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-silver">{label}</span>
      <select
        className="min-h-11 w-full rounded-xl border border-line bg-midnight-2 px-3 text-snow focus:border-cloud focus:outline-none"
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

const dot = {
  online: "bg-emerald-400",
  offline: "bg-red-500",
  unknown: "bg-muted",
  active: "bg-emerald-400",
  suspended: "bg-amber-400",
  disconnected: "bg-red-500",
} as const;

export function StatusDot({ status, label }: { status: keyof typeof dot; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-silver">
      <span className={`h-2.5 w-2.5 rounded-full ${dot[status]}`} />
      {label ?? status}
    </span>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "warn"; children: ReactNode }) {
  const tones = {
    info: "border-cloud/30 bg-cloud/10 text-silver",
    error: "border-red-500/40 bg-red-500/10 text-red-200",
    warn: "border-amber-400/50 bg-amber-400/10 text-amber-100",
  };
  return <div className={`rounded-xl border px-4 py-3 text-sm ${tones[tone]}`}>{children}</div>;
}

export function ComingSoon({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-muted">{children}</p>
      <p className="mt-4 text-xs uppercase tracking-widest text-cloud">Coming in the next build step</p>
    </Card>
  );
}
