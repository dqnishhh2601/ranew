import { REPORT_STATUS_LABEL, REPORT_TYPE_LABEL, type ReportStatus, type ReportType, type Urgency } from "@/lib/types";
import { Chip, cx } from "./ui";

const STATUS_CLASS: Record<ReportStatus, string> = {
  new: "bg-apricot-100 text-ember-800", reviewing: "bg-dusk-100 text-dusk-700", referred: "bg-sage-100 text-sage-700", closed: "bg-cream-200 text-cocoa-700",
};
export const STATUS_HELP: Record<ReportStatus, string> = {
  new: "Received. A moderator hasn't opened it yet.",
  reviewing: "A moderator is looking into it.",
  referred: "A moderator has passed this to an outside organisation.",
  closed: "Moderators have finished with this report.",
};

export function ReportStatusChip({ status }: { status: ReportStatus }) {
  return <Chip className={STATUS_CLASS[status]}>{REPORT_STATUS_LABEL[status]}</Chip>;
}
export function ReportTypeChip({ type, urgency }: { type: ReportType; urgency: Urgency }) {
  return (
    <>
      <Chip className="bg-cream-100 text-cocoa-700 ring-1 ring-inset ring-cream-300">{REPORT_TYPE_LABEL[type]}</Chip>
      {urgency === "urgent" ? <Chip className={cx("bg-alert-100 text-alert-700")}>Urgent</Chip> : null}
    </>
  );
}
