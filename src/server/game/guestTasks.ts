// The answer key and the feedback for the guest game's tasks. SERVER ONLY: nothing in src/components or any
// "use client" file may import this module, so neither the key nor the feedback is ever in a browser bundle.
// The view a player sees is built by src/lib/guestGame.ts and carries no hint of which option is right.
//
// Every option has its own reasoned feedback, and a wrong answer can be tried again as often as the player likes.
import { AppError } from "@/lib/errors";
import {
  GUEST_OPTION_IDS, GUEST_REVIEWER, buildGuestTask, guestTaskVariant,
  type GuestOptionId, type GuestTaskCat, type GuestTaskSeq, type GuestTaskView,
} from "@/lib/guestGame";

export { buildGuestTask };
export type { GuestTaskView };

type Role = "supported" | "single" | "disagree";
type Feedback = Record<GuestOptionId, string>;

// ── task 1: profile correction ──
// Which position holds which kind of statement, per authored case (see PROFILE_CASES in src/lib/guestGame.ts).
const PROFILE_ROLES: Record<string, [Role, Role, Role]> = {
  mochi: ["single", "supported", "disagree"],
  oreo: ["supported", "disagree", "single"],
  kopi: ["disagree", "single", "supported"],
  ginger: ["disagree", "supported", "single"],
  pepper: ["single", "disagree", "supported"],
  kaya: ["supported", "single", "disagree"],
  generic: ["single", "supported", "disagree"],
};

// The detail both observers reported, the detail only one did, who that one was, and who could not tell.
const PROFILE_FACTS: Record<string, { both: string; extra: string; sawExtra: string; couldNot: string }> = {
  mochi: { both: "the dark face mask", extra: "the dark front paws", sawExtra: "Wei Jie", couldNot: "Rani" },
  oreo: { both: "the white front paws", extra: "the white tail tip", sawExtra: "Farid", couldNot: "Hui Min" },
  kopi: { both: "the 'M' on the forehead", extra: "the pale chin", sawExtra: "Suresh", couldNot: "Wei Jie" },
  ginger: { both: "the clear tail rings", extra: "the pale tail tip", sawExtra: "Rani", couldNot: "Farid" },
  pepper: { both: "the white bib on the chest", extra: "the white stripe on the nose", sawExtra: "Hui Min", couldNot: "Suresh" },
  kaya: { both: "the white chest", extra: "the mostly black tail", sawExtra: "Suresh", couldNot: "Rani" },
  generic: { both: "the pale chest patch", extra: "the dark tail tip", sawExtra: "Wei Jie", couldNot: "Rani" },
};

function profileFeedback(variant: string): Feedback {
  const f = PROFILE_FACTS[variant];
  const byRole: Record<Role, string> = {
    supported: `Yes. ${f.couldNot} and ${f.sawExtra} each reported ${f.both} on their own, so that detail is supported. Only ${f.sawExtra} reported ${f.extra}, so that part waits for a second observation.`,
    single: `Not quite. Only ${f.sawExtra} reported ${f.extra}. ${f.couldNot} could not see it, so it rests on one observation, and one is not enough to change a shared profile. One detail was reported by both of them.`,
    disagree: `Not quite. The observations don't disagree: ${f.couldNot} simply could not see ${f.extra}, which is not the same as saying otherwise. Both of them did report one detail in common.`,
  };
  const roles = PROFILE_ROLES[variant];
  return { a: byRole[roles[0]], b: byRole[roles[1]], c: byRole[roles[2]] };
}

// ── task 2: coordination ──
type Reply = "skip" | "both" | "look";
const COORDINATION_ROLES: Record<string, [Reply, Reply, Reply]> = {
  v0: ["both", "skip", "look"],
  v1: ["look", "both", "skip"],
  v2: ["skip", "look", "both"],
};

function coordinationFeedback(variant: string, name: string): Feedback {
  const byRole: Record<Reply, string> = {
    skip: `Yes. The shared log shows ${name} was fed 40 minutes ago, so the helpful reply tells both neighbours and skips tonight. That is what the log is for: fewer double feeds, and nobody left guessing.`,
    both: `Not quite. The log already shows a feed 40 minutes ago. More meals on top of that is exactly the double feeding the shared log exists to prevent. Read the log entry again.`,
    look: `Not quite. Nobody needs to go looking for ${name}: the record already answers the question, and searching for a cat is never part of a Ranew task. Read the log entry again.`,
  };
  const roles = COORDINATION_ROLES[variant];
  return { a: byRole[roles[0]], b: byRole[roles[1]], c: byRole[roles[2]] };
}

// ── task 3: safe record ──
// The position of the note that names an exact spot.
const RECORD_UNSAFE: Record<string, GuestOptionId> = { v0: "b", v1: "a", v2: "c" };

function recordFeedback(variant: string, name: string): Feedback {
  const unsafe = `Yes. That note gives an exact spot. The shared record only ever carries a broad area, because an exact spot could lead a stranger straight to ${name}. When a precise place matters for a cat's safety it goes in a private report, which only the moderators see.`;
  const fine = "Not quite. That note is fine as written: it describes the moment and names no exact place. One of the notes would let a stranger walk straight to the spot: it has a block or unit number, or says exactly where.";
  const out = { a: fine, b: fine, c: fine };
  out[RECORD_UNSAFE[variant]] = unsafe;
  return out;
}

function keyFor(cat: GuestTaskCat, seq: GuestTaskSeq): { correct: GuestOptionId; feedback: Feedback } {
  const variant = guestTaskVariant(cat, seq);
  const name = cat.name.trim();
  if (seq === 1) return { correct: GUEST_OPTION_IDS[PROFILE_ROLES[variant].indexOf("supported")], feedback: profileFeedback(variant) };
  if (seq === 2) return { correct: GUEST_OPTION_IDS[COORDINATION_ROLES[variant].indexOf("skip")], feedback: coordinationFeedback(variant, name) };
  return { correct: RECORD_UNSAFE[variant], feedback: recordFeedback(variant, name) };
}

const isOptionId = (id: string): id is GuestOptionId => (GUEST_OPTION_IDS as readonly string[]).includes(id);

/**
 * Decide one answer. An option that is not one of this task's options is refused as invalid.
 * This is the only place a right answer is known; the browser's opinion is never asked.
 */
export function checkGuestTask(cat: GuestTaskCat, seq: GuestTaskSeq, optionId: string): { correct: boolean; feedback: string } {
  if (!isOptionId(optionId)) throw new AppError("invalid", "Choose one of the answers shown.");
  const k = keyFor(cat, seq);
  return { correct: optionId === k.correct, feedback: k.feedback[optionId] };
}

/** The labelled, simulated approval shown after a right answer. No real person reviewed anything. */
export function simulatedReview(cat: GuestTaskCat, seq: GuestTaskSeq): { by: string; simulated: true; note: string } {
  const name = cat.name.trim();
  const note = seq === 1
    ? `Simulated review: in this demo story a moderator checked your answer against both observations and approved the correction. ${name}'s demo profile itself is not changed.`
    : seq === 2
      ? "Simulated review: in this demo story a moderator confirmed the reply. No message was sent to anyone."
      : "Simulated review: in this demo story a moderator agreed the note should be held back. Nothing was added to any shared record.";
  return { by: GUEST_REVIEWER, simulated: true, note };
}
