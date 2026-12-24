// "Yishun together": the shared weekly list, for the expanded Home sheet and the Fieldbook page.
// A plain sentence and one mark per request. No percentage, no countdown, and nothing at all when there is
// nothing to show. Pass whatever `yishunTogether(tx)` returned; null renders nothing.
import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { cx } from "@/components/ui";
import { dateLabel, newThisWeekLine, togetherLine, togetherState, type Together } from "@/lib/fieldbook";
import { PostcardArt } from "./art";

export function YishunTogether({ data, place = "Yishun", className, headingLevel = 2 }: {
  data: Together | null; place?: string; className?: string; headingLevel?: 2 | 3;
}) {
  if (!data) return null;
  const state = togetherState(data);
  const fresh = newThisWeekLine(data.newThisWeek);
  const H = headingLevel === 2 ? "h2" : "h3";
  const marks = state !== "none" && data.total <= 12;
  return (
    <section aria-labelledby="yishun-together" data-testid="yishun-together" data-state={state} className={cx("text-ink", className)}>
      <H id="yishun-together" className="font-display text-xl font-semibold">{place} together</H>
      <p className="mt-1" data-testid="together-line">{togetherLine(data, place)}</p>
      {marks ? (
        <div aria-hidden="true" className="mt-2 flex flex-wrap gap-1.5" data-testid="together-marks">
          {Array.from({ length: data.total }, (_, i) => (
            <span key={i} className={cx("flex size-6 items-center justify-center rounded-full border-2", i < data.done ? "border-ink bg-ink text-paper" : "border-line bg-paper")}>
              {i < data.done ? <Check className="size-4" strokeWidth={3} /> : null}
            </span>
          ))}
        </div>
      ) : null}
      {state === "complete" && data.postcard ? (
        <div className="mt-3">
          <PostcardArt place={place} label={`Week of ${dateLabel(data.weekStart)}`} className="w-full max-w-sm rounded-xl" />
          <p className="mt-1 text-sm text-muted">This week&apos;s postcard is the same for everyone in {place}.</p>
        </div>
      ) : null}
      {fresh ? <p className="mt-2 text-sm text-muted" data-testid="together-new">{fresh} {data.newThisWeek === 1 ? "It is" : "They are"} not part of this week&apos;s list.</p> : null}
      <Link href="/tasks" className="mt-1 inline-flex min-h-12 items-center gap-1 font-semibold underline underline-offset-4">
        See requests<ChevronRight className="size-5" aria-hidden="true" />
      </Link>
    </section>
  );
}
