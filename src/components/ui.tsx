import type { ReactNode } from "react";
import { BRAND } from "@/lib/config";

const GOOD = new Set(["processed", "succeeded", "live", "verified", "approved", "quote_drafted", "ok"]);
const ATTENTION = new Set(["received", "running", "unverified", "pending", "review", "degraded", "escalated"]);
const BAD = new Set(["failed", "invalid", "error", "critical", "rejected"]);

const TONES = {
  good: "bg-good-wash text-good",
  attention: "bg-lamp-wash text-lamp-ink",
  bad: "bg-bad-wash text-bad",
  neutral: "bg-page text-slate",
} as const;

const toneFor = (status: string): keyof typeof TONES => {
  const key = status.toLowerCase();
  if (BAD.has(key)) return "bad";
  if (GOOD.has(key)) return "good";
  if (ATTENTION.has(key)) return "attention";
  return "neutral";
};

const sentence = (value: string): string => {
  const text = value.replace(/[_-]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function StatusPill({ status, label }: { status: string; label?: string }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-[13px] font-semibold ${TONES[toneFor(status)]}`}
    >
      {sentence(label ?? status)}
    </span>
  );
}

export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block whitespace-nowrap rounded border border-line px-2 py-0.5 text-[13px] text-slate">
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="break-words text-[32px] font-extrabold leading-tight tracking-[-0.02em]">{title}</h1>
        <p className="mt-1 max-w-[68ch] text-slate">{description}</p>
      </div>
      {actions ? <div className="flex flex-wrap items-start gap-2 sm:shrink-0 sm:justify-end sm:[&>p]:text-right">{actions}</div> : null}
    </header>
  );
}

export function Panel({
  title,
  action,
  children,
  className = "",
  bodyClassName = "p-5",
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`panel min-w-0 ${className}`}>
      {title || action ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          {title ? <h2 className="text-lg font-bold leading-snug">{title}</h2> : null}
          {action}
        </div>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/** Related figures read as one ruled strip rather than separate cards. */
export function FigureStrip({
  items,
}: {
  items: Array<{ label: string; value: string | number; hint?: string }>;
}) {
  return (
    <dl className="panel grid grid-cols-2 gap-px overflow-hidden bg-line lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {items.map((item) => (
        <div key={item.label} className="bg-surface px-5 py-4 last:odd:col-span-2 lg:last:odd:col-span-1">
          <dt className="text-sm text-slate">{item.label}</dt>
          <dd className="mt-0.5 text-2xl font-bold leading-tight">{item.value}</dd>
          {item.hint ? <dd className="mt-0.5 text-[13px] text-slate">{item.hint}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export function Field({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="border-b border-line py-2.5 last:border-b-0">
      <p className="text-[13px] text-slate">{label}</p>
      <div className={`break-words ${mono ? "font-mono text-[13px]" : "font-semibold"}`}>{value}</div>
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="px-5 py-10 text-center">
      <p className="text-lg font-bold">{title}</p>
      <p className="mx-auto mt-1 max-w-[52ch] text-slate">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

const format = (value: Date | string | null | undefined, options: Intl.DateTimeFormatOptions): string => {
  if (!value) return "Not recorded";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-US", { timeZone: BRAND.timezone, ...options }).format(date);
};

export const formatDateTime = (value: Date | string | null | undefined): string =>
  format(value, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const formatFullDateTime = (value: Date | string | null | undefined): string =>
  format(value, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
