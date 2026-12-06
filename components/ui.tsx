"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Card({
  title,
  subtitle,
  right,
  children,
  className = "",
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-white/10 bg-white/[0.03] p-5 shadow-2xl shadow-black/20 ${className}`}>
      {(title || right) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-base font-semibold text-slate-100">{title}</h2>}
            {subtitle && <p className="mt-1 text-xs leading-relaxed text-slate-400">{subtitle}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

const buttonStyles = {
  primary:
    "bg-emerald-400 text-emerald-950 hover:bg-emerald-300 disabled:bg-emerald-400/40 disabled:text-emerald-950/50",
  ghost: "border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 disabled:opacity-40",
  danger: "bg-rose-400 text-rose-950 hover:bg-rose-300 disabled:opacity-40",
  sky: "bg-sky-400 text-sky-950 hover:bg-sky-300 disabled:opacity-40",
};

export function Button({
  children,
  variant = "primary",
  loading,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof buttonStyles;
  loading?: boolean;
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed ${buttonStyles[variant]} ${className}`}
    >
      {loading && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[11px] leading-relaxed text-slate-500">{hint}</span>}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/10 ${props.className ?? ""}`}
    />
  );
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/10 ${props.className ?? ""}`}
    />
  );
}

const alertStyles = {
  error: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  success: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  info: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  warn: "border-amber-400/30 bg-amber-400/10 text-amber-200",
};

export function Alert({ tone = "info", children }: { tone?: keyof typeof alertStyles; children: ReactNode }) {
  return <div className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${alertStyles[tone]}`}>{children}</div>;
}

const pillStyles = {
  green: "bg-emerald-400/15 text-emerald-300",
  red: "bg-rose-400/15 text-rose-300",
  amber: "bg-amber-400/15 text-amber-300",
  sky: "bg-sky-400/15 text-sky-300",
  slate: "bg-white/10 text-slate-300",
};

export function Pill({ tone = "slate", children }: { tone?: keyof typeof pillStyles; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${pillStyles[tone]}`}>
      {children}
    </span>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-1 truncate text-sm font-semibold text-slate-100">{value}</div>
      {hint && <div className="mt-1 text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}

export function Pre({ data, maxHeight = "28rem" }: { data: unknown; maxHeight?: string }) {
  const text =
    typeof data === "string"
      ? data
      : JSON.stringify(data, (_key, value) => (typeof value === "bigint" ? value.toString() : value), 2);
  return (
    <pre
      className="overflow-auto rounded-xl border border-white/10 bg-black/40 p-3 text-[11px] leading-relaxed text-slate-300"
      style={{ maxHeight }}
    >
      {text}
    </pre>
  );
}

export function LinkOut({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return <span className="text-slate-400">{children}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-sky-300 underline decoration-sky-300/30 underline-offset-2 hover:decoration-sky-300"
    >
      {children}
    </a>
  );
}

export function CopyButton({ text }: { text: string }) {
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(text)}
      className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-white/10"
    >
      copy
    </button>
  );
}
