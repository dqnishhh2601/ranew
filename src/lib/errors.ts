// One error type for everything a person can recover from. `code` is stable; `message` is safe to show.
export type ErrorCode = "auth" | "forbidden" | "not_found" | "conflict" | "invalid" | "rate_limited" | "unavailable";

export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public detail?: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

const UNSAFE_REASON: Record<string, string> = {
  coordinates: "This looks like map coordinates. Shared notes can't include exact locations — pick a zone instead.",
  link: "Links aren't allowed in shared text (they can reveal a location).",
  contact: "This looks like contact details. Please leave phone numbers, emails and handles out of shared text.",
  address: "This looks like an address or unit number. Use the broad zone instead of an exact place.",
  accusation:
    "This reads like a concern about someone's actions. Shared notes can't carry accusations — use a private report instead.",
};

const SQLSTATE: Record<string, ErrorCode> = {
  RN401: "auth",
  RN403: "forbidden",
  RN404: "not_found",
  RN409: "conflict",
  RN422: "invalid",
  RN429: "rate_limited",
};

type PgLikeError = { code?: string; message?: string; constraint?: string };

/** Translate database errors into AppError. Unknown errors are returned unchanged (and never shown raw). */
export function fromDbError(e: unknown): unknown {
  const err = e as PgLikeError;
  if (!err || typeof err.code !== "string") return e;
  const mapped = SQLSTATE[err.code];
  if (mapped) {
    const msg = err.message ?? "";
    if (msg.startsWith("unsafe_text:")) {
      const [, reason, field] = msg.split(":");
      return new AppError("invalid", UNSAFE_REASON[reason] ?? "That text can't be shared.", `unsafe_text:${reason}:${field}`);
    }
    return new AppError(mapped, humanise(msg), msg);
  }
  if (err.code === "42501") return new AppError("forbidden", "You don't have access to do that.");
  if (err.code === "23514") return new AppError("invalid", "Some of those details aren't valid.", err.constraint);
  if (err.code === "23503") return new AppError("invalid", "That refers to something that isn't in your neighbourhood.", err.constraint);
  if (err.code === "22P02") return new AppError("invalid", "That link or value isn't valid.");
  return e;
}

function humanise(msg: string): string {
  if (msg.startsWith("follow_up_not_open")) return "Someone else is already on this follow-up.";
  if (msg.startsWith("follow_up_not_claimed")) return "This follow-up is no longer claimed.";
  if (msg.startsWith("follow_up_already_resolved")) return "This follow-up was already resolved.";
  if (msg.startsWith("follow_up_not_resolved")) return "This follow-up is already open.";
  if (msg.startsWith("report_changed")) return "Another moderator updated this report first. Review the latest version and try again.";
  if (msg.startsWith("report_bad_transition")) return "That status change isn't allowed from the current status.";
  if (msg.startsWith("report_check_taken")) return "Another caretaker has already taken this report.";
  if (msg.startsWith("report_check_done")) return "A caretaker has already recorded what they found for this report.";
  if (msg.startsWith("report_check_not_taken")) return "Nobody is holding this report any more.";
  if (msg.startsWith("report_check_closed")) return "A moderator has closed this report.";
  if (msg.startsWith("guest_report_limit")) return "You've sent several reports from this browser. If a cat is in immediate danger, contact your local animal welfare service directly.";
  if (msg.startsWith("guest_report_busy")) return "The demo has received a lot of guest reports today and is not taking more for now.";
  if (msg.startsWith("cat_already_merged")) return "One of these cats was already merged.";
  if (msg.startsWith("cat_changed")) return "One of these cats changed since you opened this page. Review and try again.";
  if (msg.startsWith("merge_test_failure")) return "Merge failed and was rolled back.";
  return msg;
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

/** Result shape returned by server actions so client forms can keep drafts in memory on failure. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string; detail?: string };

export function fail(e: unknown): { ok: false; code: ErrorCode; message: string; detail?: string } {
  if (isAppError(e)) return { ok: false, code: e.code, message: e.message, detail: e.detail };
  console.error("[ranew] unexpected error:", (e as Error)?.name ?? "error", (e as PgLikeError)?.code ?? "");
  return { ok: false, code: "unavailable", message: "Something went wrong on our side. Nothing was saved — please try again." };
}
