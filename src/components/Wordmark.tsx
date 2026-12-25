import { cx } from "./ui";

/** The Ranew wordmark: set in the heading face, with a tangerine dot. `compact` is the short form for the side rail. */
export function Wordmark({ className, size = "md", compact = false }: { className?: string; size?: "sm" | "md" | "lg"; compact?: boolean }) {
  return (
    <p className={cx("font-display font-bold leading-none tracking-tight text-ink", size === "sm" ? "text-xl" : size === "lg" ? "text-4xl" : "text-2xl", className)}>
      {compact ? "R" : "Ranew"}<span aria-hidden="true" className="ml-0.5 inline-block size-[0.3em] translate-y-[-0.05em] rounded-full bg-tangerine-bright" />
      {compact ? <span className="sr-only">anew</span> : null}
    </p>
  );
}
