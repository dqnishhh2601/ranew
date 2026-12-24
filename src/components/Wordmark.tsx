import { cx } from "./ui";

/** The Ranew wordmark: set in the heading face, with a terracotta ear-notch dot so it stays recognisable when small. */
export function Wordmark({ className, size = "md" }: { className?: string; size?: "sm" | "md" }) {
  return (
    <p className={cx("font-display font-extrabold leading-none tracking-tight text-ink", size === "sm" ? "text-xl" : "text-2xl", className)}>
      Ranew<span aria-hidden="true" className="ml-0.5 inline-block size-[0.32em] translate-y-[-0.05em] rounded-full bg-terracotta" />
    </p>
  );
}
