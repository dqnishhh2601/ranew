import Link from "next/link";
import { activityDetail, activityLine } from "@/lib/format";
import { formatWhen } from "@/lib/time";
import type { CareLogItem } from "@/lib/types";
import { EventIcon } from "./EventIcon";
import { cx } from "./ui";

export function ActivityList({ items, now, timeZone, linkTo = "cat", showCat = true }: { items: CareLogItem[]; now: Date; timeZone: string; linkTo?: "cat" | "log"; showCat?: boolean }) {
  return (
    <ul className="divide-y divide-cream-200">
      {items.map((l) => {
        const voided = !!l.voidedAt;
        const detail = activityDetail(l);
        return (
          <li key={l.id}>
            <Link href={linkTo === "cat" ? `/cats/${l.catId}` : `/logs/${l.id}`} className="flex min-h-14 items-start gap-3 py-3 hover:bg-cream-100/60">
              <span className={cx("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", voided ? "bg-cream-200 text-cocoa-500" : "bg-apricot-100 text-ember-700")}>
                <EventIcon type={l.eventType} className="size-[1.15rem]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cx("block font-semibold text-cocoa-900 [overflow-wrap:anywhere]", voided && "line-through decoration-2")}>
                  {showCat ? activityLine(l) : activityLine({ ...l, catName: "this cat" }).replace(" this cat", "").replace("for this cat", "")}
                </span>
                {detail ? <span className="block text-cocoa-700">{detail}</span> : null}
                {l.note ? <span className="block text-cocoa-700 [overflow-wrap:anywhere]">“{l.note}”</span> : null}
                <span className="block text-sm text-cocoa-500">
                  {formatWhen(new Date(l.occurredAt), now, timeZone)}
                  {voided ? ` · removed${l.voidReason ? `: ${l.voidReason}` : ""}` : l.version > 1 ? " · edited" : ""}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
