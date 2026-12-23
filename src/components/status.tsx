import { Check, CircleAlert, EyeOff } from "lucide-react";
import { STATUS_LABEL, type Status } from "@/lib/status";
import { Chip, cx } from "./ui";

const STYLE: Record<Status, [string, typeof Check]> = {
  ok: ["bg-sage-100 text-sage-700", Check],
  needs_care: ["bg-apricot-100 text-ember-800", CircleAlert],
  not_seen: ["bg-dusk-100 text-dusk-700", EyeOff],
};

/** Status is always text plus an icon — never colour alone. */
export function StatusChip({ status, label, className }: { status: Status; label?: string; className?: string }) {
  const [cls, Icon] = STYLE[status];
  return (
    <Chip className={cx(cls, className)}>
      <Icon className="size-4" aria-hidden="true" />
      {label ?? STATUS_LABEL[status]}
    </Chip>
  );
}
