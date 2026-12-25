// Small, accessible building blocks shared by every screen. Touch targets are at least 48px.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, WifiOff } from "lucide-react";

type Tone = "primary" | "secondary" | "quiet" | "danger";
const TONE: Record<Tone, string> = {
  // White on tangerine is 3.4:1, which is enough only for large bold type: the primary label is always 19px bold.
  primary: "bg-tangerine text-white text-[1.1875rem] font-bold shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-tangerine-deep active:bg-tangerine-deep",
  secondary: "font-semibold bg-paper text-ink border border-line hover:bg-cream-100 active:bg-cream-200",
  quiet: "font-semibold bg-transparent text-terracotta underline underline-offset-4",
  danger: "font-semibold bg-paper text-urgent border border-urgent hover:bg-alert-100",
};
const BTN = "inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-display text-base tracking-[0.01em] transition-colors disabled:cursor-not-allowed disabled:opacity-60 select-none";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export function Button({ tone = "primary", className, ...props }: ComponentProps<"button"> & { tone?: Tone }) {
  return <button {...props} className={cx(BTN, TONE[tone], className)} />;
}

export function LinkButton({ tone = "primary", className, ...props }: ComponentProps<typeof Link> & { tone?: Tone }) {
  return <Link {...props} className={cx(BTN, TONE[tone], className)} />;
}

export function Card({ className, children, as: As = "div" }: { className?: string; children: ReactNode; as?: "div" | "section" | "article" | "li" }) {
  return <As className={cx("rounded-[var(--radius-card)] border border-hairline bg-surface p-4", className)}>{children}</As>;
}

export function SectionTitle({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 mt-8 flex items-end justify-between gap-3 border-b border-hairline pb-2 first:mt-0">
      <h2 id={id} className="text-xl font-semibold text-ink">{children}</h2>
      {action}
    </div>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-5">
      {eyebrow ? <p className="text-sm text-muted">{eyebrow}</p> : null}
      <h1 className="text-[1.75rem] font-bold leading-tight text-ink [overflow-wrap:anywhere]">{title}</h1>
      {children ? <div className="mt-1 text-cocoa-700">{children}</div> : null}
    </header>
  );
}

type NoticeTone = "info" | "success" | "warning" | "error" | "offline";
const NOTICE: Record<NoticeTone, [string, typeof Info]> = {
  info: ["bg-cream-100 text-ink ring-hairline", Info],
  success: ["bg-sage-100 text-ink ring-sage-200", CheckCircle2],
  warning: ["bg-apricot-100 text-ink ring-apricot-300", AlertTriangle],
  error: ["bg-alert-100 text-ink ring-urgent/40", AlertTriangle],
  offline: ["bg-dusk-100 text-ink ring-dusk-700/30", WifiOff],
};

/** Status message. Errors and warnings interrupt (role=alert); the rest are polite. */
export function Notice({ tone = "info", title, children, className }: { tone?: NoticeTone; title?: ReactNode; children?: ReactNode; className?: string }) {
  const [cls, Icon] = NOTICE[tone];
  return (
    <div role={tone === "error" || tone === "warning" ? "alert" : "status"} className={cx("flex gap-3 rounded-xl p-3.5 ring-1 ring-inset", cls, className)}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 text-[0.95rem] leading-snug">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}

export function Field({ label, hint, error, htmlFor, children }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; htmlFor: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={htmlFor} className="mb-1.5 block font-semibold text-cocoa-900">{label}</label>
      {children}
      {hint ? <p id={`${htmlFor}-hint`} className="mt-1.5 text-sm text-cocoa-500">{hint}</p> : null}
      {error ? <p id={`${htmlFor}-error`} role="alert" className="mt-1.5 text-sm font-semibold text-alert-700">{error}</p> : null}
    </div>
  );
}

export const inputClass =
  "block min-h-12 w-full rounded-xl border border-line bg-surface px-4 py-3 text-base text-ink placeholder:text-muted focus:border-ink";

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cx(inputClass, props.className)} />;
}
export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={cx(inputClass, "min-h-24", props.className)} />;
}
export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={cx(inputClass, "appearance-none bg-[length:1.1rem] bg-[right_1rem_center] bg-no-repeat pr-10", props.className)}
    style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='%2355392b'%3E%3Cpath d='M5.2 7.6a1 1 0 0 1 1.4 0L10 11l3.4-3.4a1 1 0 1 1 1.4 1.4l-4.1 4.1a1 1 0 0 1-1.4 0L5.2 9a1 1 0 0 1 0-1.4z'/%3E%3C/svg%3E\")" }} />;
}

export function EmptyState({ title, children, action, art }: { title: string; children?: ReactNode; action?: ReactNode; art?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-[var(--radius-card)] bg-cream-100 px-6 py-10 text-center">
      {art ?? <CatMark className="size-14 text-line" />}
      <p className="mt-3 font-display text-lg font-semibold text-ink">{title}</p>
      {children ? <p className="mt-1 max-w-xs text-cocoa-700">{children}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** Original line illustration: a sitting cat, used for empty states and missing portraits. */
export function CatMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M20 22 17 9l10 6a17 17 0 0 1 10 0l10-6-3 13" />
      <path d="M20 22c-3 4-4 9-2 14 2 6 8 9 14 9s12-3 14-9c2-5 1-10-2-14" />
      <path d="M22 44c-4 3-6 7-6 11h32c0-4-2-8-6-11" />
      <path d="M48 55c5 0 8-3 8-7s-3-6-6-5" />
      <path d="M27 30v2M37 30v2M30 36l2 2 2-2" />
    </svg>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("pulse-soft rounded-2xl bg-cream-200", className)} aria-hidden="true" />;
}

export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold", className)}>{children}</span>;
}
