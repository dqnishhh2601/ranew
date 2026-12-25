import { CHECK_OUTCOME_LABEL, REPORT_STATUS_LABEL, REPORT_TYPE_LABEL, type ReportCheck, type ReportStatus, type ReportType, type Urgency } from "@/lib/types";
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
      <Chip className="bg-cream-100 text-cocoa-700 border border-line">{REPORT_TYPE_LABEL[type]}</Chip>
      {urgency === "urgent" ? <Chip className={cx("bg-alert-100 text-alert-700")}>Urgent</Chip> : null}
    </>
  );
}

/** The reporter's one-line status for a guest's report: what the caretakers have done, in plain words. */
export function GUEST_STATUS_HELP(status: ReportStatus, check: ReportCheck, moderatorsOnly: boolean): string {
  if (status === "closed") return "The moderators have finished with this report.";
  if (status === "referred") return "A moderator has passed this to an outside organisation.";
  if (check.state === "done") return "A caretaker went to check. What they found is below.";
  if (check.state === "taken") return "A caretaker has taken your report and is going to check.";
  if (moderatorsOnly) return status === "new" ? "Received. A moderator hasn't opened it yet." : "A moderator is looking into it.";
  return "Received. No caretaker has taken it yet.";
}

/** Whether a caretaker has taken a guest's report, and what they found. Names the caretaker only to other caretakers. */
export function CheckChip({ check, showName = false }: { check: ReportCheck; showName?: boolean }) {
  if (check.state === "open") return <Chip className="bg-apricot-100 text-ember-800">Waiting for a caretaker</Chip>;
  if (check.state === "taken") return <Chip className="bg-dusk-100 text-dusk-700">{showName ? (check.byMe ? "You're checking" : `${check.byName ?? "A caretaker"} is checking`) : "A caretaker is checking"}</Chip>;
  return <Chip className="bg-sage-100 text-sage-700">{check.outcome ? CHECK_OUTCOME_LABEL[check.outcome] : "Checked"}</Chip>;
}

export function GuestChip() {
  return <Chip className="bg-cream-100 text-cocoa-700 border border-line">From a guest</Chip>;
}
