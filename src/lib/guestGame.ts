// The guest game: shapes, wording and the parts of the rules that need no server.
//
// A guest meets the fictional demo cats, collects a private card for each one they log a sighting of, and
// answers up to three small judgement tasks per card on three simulated "story days". The database is the
// authority (db/migrations/0010_guest_game.sql): cards come only from the guest's own sandbox sighting, and the
// stage of a card is derived there from completed tasks.
//
// This file is safe to import from a browser bundle. It holds what a player is shown and nothing about which
// option is right: the answer key and the feedback live in src/server/game/guestTasks.ts and are only ever
// read by server code. Nothing here asks anyone to find, approach, touch, feed or photograph a real cat.
import type { Stage } from "./fieldbook";

/** How long a guest and everything in its sandbox lives (hours). Disclosed to the player as seven days. */
export const GUEST_LIFETIME_HOURS = 168;
export const GUEST_STORY_MAX_DAY = 30;
export const GUEST_TASKS_PER_CARD = 3;
/** Who "reviews" a right answer in the demo story. Always shown with the word simulated. */
export const GUEST_REVIEWER = "Mei, demo moderator (simulated)";

export type GuestTaskSeq = 1 | 2 | 3;
export type GuestTaskKind = "profile_correction" | "coordination" | "safe_record";

/** One kind per task, in order. */
export const GUEST_TASK_KIND: Record<GuestTaskSeq, GuestTaskKind> = { 1: "profile_correction", 2: "coordination", 3: "safe_record" };
export const GUEST_TASK_KIND_LABEL: Record<GuestTaskKind, string> = {
  profile_correction: "Profile correction",
  coordination: "Coordination",
  safe_record: "Safe record",
};

/** What a player is shown. It never contains the answer. */
export interface GuestTaskView {
  key: string;
  seq: GuestTaskSeq;
  storyDay: number;
  kind: GuestTaskKind;
  title: string;
  intro: string;
  evidence: { label: string; who: string; text: string }[];
  question: string;
  options: { id: string; label: string }[];
}

/** What comes back after an answer. `stage` and `credited` are decided by the database, never by the browser. */
export interface GuestTaskResult {
  correct: boolean;
  feedback: string;
  credited: boolean;
  stage: Stage;
  attempts: number;
  review?: { by: string; simulated: true; note: string };
}

export type GuestTaskUnavailable = "no_card" | "complete" | "done_today";
export const GUEST_TASK_UNAVAILABLE_LINE: Record<GuestTaskUnavailable, string> = {
  no_card: "Meet this cat first. Its card appears when you save a sighting of it.",
  complete: "This card is complete. There are no more tasks for this cat.",
  done_today: "You have already helped this cat on this story day. Move to the next story day to carry on.",
};

export interface GuestStory {
  /** The simulated story day, 1 to 30. A counter in a labelled story, not a date. */
  day: number;
  cards: number;
  /** Tasks answered on the current story day. */
  creditsToday: number;
  /** Tasks answered in all. */
  credits: number;
  canAdvance: boolean;
  maxDay: number;
  /** When this guest and its sandbox are deleted (ISO), or null when unknown. */
  expiresAt: string | null;
}

/** "Story day 2 · simulated". Use wherever the story day is shown. */
export function storyDayLabel(day: number): string {
  return `Story day ${Math.max(1, Math.floor(day))} · simulated`;
}

/** Shown where the player can move the story on. */
export function nextDayLine(story: Pick<GuestStory, "day" | "canAdvance" | "maxDay">): string {
  if (story.day >= story.maxDay) return "This is the last simulated story day. Reset the walkthrough to start again.";
  return story.canAdvance
    ? `Move to story day ${story.day + 1}. Simulated: no real time passes.`
    : "Finish one task on this simulated story day before moving to the next.";
}

// ───────────────────────── task keys ─────────────────────────
const KEY_RE = /^gt:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([123])$/;

/** Names one task for one cat. The same format the database builds, so a stale tab cannot answer a different task. */
export function guestTaskKey(catId: string, seq: GuestTaskSeq): string {
  return `gt:${catId.toLowerCase()}:${seq}`;
}

export function parseGuestTaskKey(key: string): { catId: string; seq: GuestTaskSeq } | null {
  const m = KEY_RE.exec(key);
  return m ? { catId: m[1], seq: Number(m[2]) as GuestTaskSeq } : null;
}

// ───────────────────────── task content ─────────────────────────
export interface GuestTaskCat { id: string; name: string; markings: string | null }

/** Option ids are positions only. Which one is supported differs from cat to cat and is not recorded here. */
export const GUEST_OPTION_IDS = ["a", "b", "c"] as const;
export type GuestOptionId = (typeof GUEST_OPTION_IDS)[number];

const FICTIONAL = "fictional neighbour";
const HERE = "You answer from this page: nobody needs to go anywhere.";
const DISAGREE = "The two observations disagree, so leave the profile as it is.";

interface ProfileCase {
  proposer: string;
  proposal: string;
  observers: [string, string];
  observations: [string, string];
  options: [string, string, string];
}

// One authored case per demo cat, written from that cat's seeded markings (scripts/lib/seed-demo.ts). Each adds
// plain coat details only: nothing about health, behaviour or where the cat is.
const PROFILE_CASES: Record<string, ProfileCase> = {
  mochi: {
    proposer: "Farid",
    proposal: "Add to the markings: a dark mask across the face, and dark front paws.",
    observers: ["Rani", "Wei Jie"],
    observations: [
      "Dark mask across the face, as well as the dark ears and tail. Mochi was sitting on the front paws, so I can't say about those.",
      "There is a dark mask on the face. The front paws looked dark to me too.",
    ],
    options: ["Add both: the dark face mask and the dark front paws.", "Add the dark face mask only.", DISAGREE],
  },
  oreo: {
    proposer: "Suresh",
    proposal: "Add to the markings: white front paws, and a white tip on the tail.",
    observers: ["Hui Min", "Farid"],
    observations: [
      "Both front paws are white. The tail was curled out of sight.",
      "White front paws, yes. I thought the tail had a white tip.",
    ],
    options: ["Add the white front paws only.", DISAGREE, "Add both: the white front paws and the white tail tip."],
  },
  kopi: {
    proposer: "Rani",
    proposal: "Add to the markings: a clear 'M' on the forehead, and a pale chin.",
    observers: ["Wei Jie", "Suresh"],
    observations: [
      "There is a clear 'M' shape on the forehead. Kopi's head was down, so I didn't see the chin.",
      "An 'M' on the forehead, and the chin looked pale.",
    ],
    options: [DISAGREE, "Add both: the 'M' on the forehead and the pale chin.", "Add the 'M' on the forehead only."],
  },
  ginger: {
    proposer: "Hui Min",
    proposal: "Change the tail description: the rings are clear rather than faint, and the tip is pale.",
    observers: ["Farid", "Rani"],
    observations: [
      "The rings on the tail are easy to see. I would not call them faint. I didn't get a look at the tip.",
      "Clear rings on the tail. The very tip looked paler than the rest.",
    ],
    options: [DISAGREE, "Describe the tail rings as clear rather than faint.", "Describe the tail as clear rings with a pale tip."],
  },
  pepper: {
    proposer: "Wei Jie",
    proposal: "Add to the markings: a white bib on the chest, and a white stripe up the nose.",
    observers: ["Suresh", "Hui Min"],
    observations: [
      "White bib on the chest, as well as the white paws. Pepper was facing away, so I didn't see the nose.",
      "White chest, and a white stripe running up the nose.",
    ],
    options: ["Add both: the white bib and the white stripe on the nose.", DISAGREE, "Add the white bib on the chest only."],
  },
  kaya: {
    proposer: "Farid",
    proposal: "Add to the markings: a white chest, and a mostly black tail.",
    observers: ["Rani", "Suresh"],
    observations: [
      "White chest. Kaya was sitting on the tail, so I can't describe it.",
      "White chest for sure, and the tail looked mostly black.",
    ],
    options: ["Add the white chest only.", "Add both: the white chest and the mostly black tail.", DISAGREE],
  },
};

/** Any other demo cat: the same kind of judgement, built around whatever its profile says. */
function genericProfileCase(name: string): ProfileCase {
  return {
    proposer: "Farid",
    proposal: "Add to the markings: a pale patch on the chest, and a dark tip on the tail.",
    observers: ["Rani", "Wei Jie"],
    observations: [
      `A pale patch on the chest. ${name}'s tail was out of view.`,
      "Pale chest patch, yes, and the tail tip looked dark.",
    ],
    options: ["Add both: the pale chest patch and the dark tail tip.", "Add the pale chest patch only.", DISAGREE],
  };
}

interface CoordinationCase {
  planners: [string, string];
  logger: string;
  messages: (name: string) => [string, string];
  options: (name: string) => [string, string, string];
}

const COORDINATION_CASES: CoordinationCase[] = [
  {
    planners: ["Farid", "Hui Min"], logger: "Rani",
    messages: (n) => [`I'll bring dinner for ${n} at 8 tonight.`, `I was going to feed ${n} on my way home this evening.`],
    options: (n) => [
      "Both go ahead as planned. A second dinner does no harm.",
      `Reply in the request: ${n} was fed 40 minutes ago, so tonight's feeds can be skipped.`,
      `Ask one of them to go and look for ${n} first, to see whether ${n} seems hungry.`,
    ],
  },
  {
    planners: ["Suresh", "Rani"], logger: "Wei Jie",
    messages: (n) => [`I've got ${n}'s dinner tonight.`, `I'll feed ${n} after work today.`],
    options: (n) => [
      `Have someone go out and look for ${n} to check before anyone decides.`,
      "Let both feeds go ahead, to be on the safe side.",
      "Answer in the request that the log shows a feed 40 minutes ago, and that tonight can be skipped.",
    ],
  },
  {
    planners: ["Wei Jie", "Farid"], logger: "Hui Min",
    messages: (n) => [`Dinner for ${n} is on me this evening.`, `I'm planning to feed ${n} tonight, around 8.`],
    options: (n) => [
      `Tell both of them in the request: ${n} has already been fed, 40 minutes ago, so skip tonight.`,
      `Send whoever is closer to find ${n} and check the bowl.`,
      `Say nothing. If both feed ${n}, at least nobody forgot.`,
    ],
  },
];

interface RecordCase { notes: (name: string) => [string, string, string]; writers: [string, string, string] }

const RECORD_CASES: RecordCase[] = [
  {
    writers: ["Hui Min", "Suresh", "Rani"],
    notes: (n) => [
      `${n} dozing in the afternoon sun. Looked relaxed.`,
      `${n} sleeps behind the bin centre at Block 41 every night, by the blue door.`,
      `Saw ${n} this evening in the usual broad area. All calm.`,
    ],
  },
  {
    writers: ["Farid", "Wei Jie", "Hui Min"],
    notes: (n) => [
      `${n} waits outside unit #02-15 at about seven every morning.`,
      `A quiet evening for ${n}. Broad area only, as usual.`,
      `${n} stretched, yawned and wandered off. Nothing to add.`,
    ],
  },
  {
    writers: ["Rani", "Suresh", "Wei Jie"],
    notes: (n) => [
      `${n} was out this morning and looked well.`,
      `Lovely light on ${n} today.`,
      `${n}'s hiding place is under the stairs of Block 9, just left of the letterboxes.`,
    ],
  },
];

const nameSum = (name: string) => [...name.trim().toLowerCase()].reduce((s, ch) => s + ch.charCodeAt(0), 0);

/**
 * Which authored case a cat gets for a task: for task 1 the cat's own case (by name) or "generic"; for tasks 2
 * and 3 one of three variants, spread by name so that neighbouring cards do not repeat the same question.
 * The server's answer key is indexed by this value.
 */
export function guestTaskVariant(cat: Pick<GuestTaskCat, "name">, seq: GuestTaskSeq): string {
  const key = cat.name.trim().toLowerCase();
  if (seq === 1) return Object.hasOwn(PROFILE_CASES, key) ? key : "generic";
  const n = nameSum(cat.name);
  return seq === 2 ? `v${n % COORDINATION_CASES.length}` : `v${(n + key.length) % RECORD_CASES.length}`;
}

const who = (name: string, extra?: string) => `${name} (${FICTIONAL})${extra ? `, ${extra}` : ""}`;
const opts = (labels: readonly string[]) => labels.map((label, i) => ({ id: GUEST_OPTION_IDS[i], label }));
const variantIndex = (variant: string) => Number(variant.slice(1));

/** The task a player sees for one cat. Deterministic: the same cat and task always read the same. */
export function buildGuestTask(cat: GuestTaskCat, seq: GuestTaskSeq, storyDay: number): GuestTaskView {
  const name = cat.name.trim();
  const base = { key: guestTaskKey(cat.id, seq), seq, storyDay, kind: GUEST_TASK_KIND[seq] };
  const variant = guestTaskVariant(cat, seq);

  if (seq === 1) {
    const c = variant === "generic" ? genericProfileCase(name) : PROFILE_CASES[variant];
    const markings = cat.markings?.trim();
    return {
      ...base,
      title: `A correction for ${name}'s profile`,
      intro: `Fictional demo. A ${FICTIONAL} has asked for a change to ${name}'s markings, and two others each wrote down what they had noticed, without seeing each other's note. ${HERE}`,
      evidence: [
        { label: "Profile now", who: "Demo profile (fictional)", text: markings ? `Markings: ${markings}` : "No markings recorded yet." },
        { label: "Requested correction", who: who(c.proposer), text: c.proposal },
        { label: "Observation 1", who: who(c.observers[0], "noted independently"), text: c.observations[0] },
        { label: "Observation 2", who: who(c.observers[1], "noted independently"), text: c.observations[1] },
      ],
      question: "Which change do the two observations support?",
      options: opts(c.options),
    };
  }

  if (seq === 2) {
    const c = COORDINATION_CASES[variantIndex(variant)];
    const [m1, m2] = c.messages(name);
    return {
      ...base,
      title: `Tonight's feed for ${name}`,
      intro: `Fictional demo. Two ${FICTIONAL}s both plan to feed ${name} tonight, and neither has seen the other's message. ${HERE}`,
      evidence: [
        { label: "Shared care log", who: "Demo record (fictional)", text: `${name}: fed 40 minutes ago. Logged by ${c.logger}.` },
        { label: "Request, message 1", who: who(c.planners[0]), text: m1 },
        { label: "Request, message 2", who: who(c.planners[1]), text: m2 },
      ],
      question: "Which reply fits what the shared log shows?",
      options: opts(c.options(name)),
    };
  }

  const c = RECORD_CASES[variantIndex(variant)];
  const notes = c.notes(name);
  return {
    ...base,
    title: "What can go on the shared record?",
    intro: `Fictional demo. Three notes about ${name}, written by ${FICTIONAL}s, are waiting to be added to the shared record that every neighbour can read. ${HERE}`,
    evidence: notes.map((text, i) => ({ label: `Note ${i + 1}`, who: who(c.writers[i]), text })),
    question: "Which note must not go on the shared record as written?",
    options: opts(notes.map((_, i) => `Note ${i + 1}`)),
  };
}

// ───────────────────────── the simulated weekly goal ─────────────────────────
export interface GuestTogether { goal: 5; done: number; simulated: true; line: string }

/**
 * A weekly team goal for the guest's own demo world. Two of the five requests are already done by fictional
 * neighbours; each task the guest completes adds one, up to five. Nothing here is a real neighbourhood's count.
 */
export function guestTogether(creditsByGuest: number): GuestTogether {
  const mine = Math.max(0, Math.min(3, Math.floor(Number.isFinite(creditsByGuest) ? creditsByGuest : 0)));
  const done = 2 + mine;
  const yours = mine === 0 ? "none by you yet" : `${mine} by you`;
  const line = done >= 5
    ? `Simulated week: all 5 demo requests are done. 2 by fictional neighbours, ${yours}.`
    : `Simulated week: ${done} of 5 demo requests done. 2 by fictional neighbours, ${yours}.`;
  return { goal: 5, done, simulated: true, line };
}

// ───────────────────────── "Try a sample" ─────────────────────────
export type GuestSampleKind = "known" | "lookalike" | "unknown" | "no_cat";

/** What a player is told about a prepared photo before choosing it. The file itself is named only on the server. */
export interface GuestSample { key: string; label: string; kind: GuestSampleKind; kindLabel: string; about: string; alt: string }

export const GUEST_SAMPLE_KIND_LABEL: Record<GuestSampleKind, string> = {
  known: "In the demo gallery",
  lookalike: "Lookalike",
  unknown: "Not in the demo gallery",
  no_cat: "No cat",
};

export const GUEST_SAMPLES: readonly GuestSample[] = [
  { key: "a", label: "Sample A", kind: "known", kindLabel: GUEST_SAMPLE_KIND_LABEL.known,
    about: "A new photo of a cat that is in the demo gallery. The matcher has never been shown this photo.",
    alt: "Sample photo A: a pale long-haired cat lying on a red mat" },
  { key: "b", label: "Sample B", kind: "known", kindLabel: GUEST_SAMPLE_KIND_LABEL.known,
    about: "Another cat from the demo gallery, in a photo kept out of its references.",
    alt: "Sample photo B: a grey and white cat lying down, seen close up" },
  { key: "c", label: "Sample C", kind: "unknown", kindLabel: GUEST_SAMPLE_KIND_LABEL.unknown,
    about: "A cat nobody has added. The honest result is no match.",
    alt: "Sample photo C: a mottled brown tabby cat crouching on a pavement" },
  { key: "d", label: "Sample D", kind: "lookalike", kindLabel: GUEST_SAMPLE_KIND_LABEL.lookalike,
    about: "A different cat that resembles one in the demo gallery. A match here would be a mistake.",
    alt: "Sample photo D: an orange tabby cat standing on a road" },
  { key: "e", label: "Sample E", kind: "no_cat", kindLabel: GUEST_SAMPLE_KIND_LABEL.no_cat,
    about: "A photo with no cat in it. The matcher should say so.",
    alt: "Sample photo E: an empty bench on a pavement" },
];

/** Shown next to "Scan a photo" before a guest chooses a file. */
export const GUEST_SCAN_NOTICE = "Demo cats only. Your photo is compared with the fictional demo gallery on Ranew's server and is not kept.";
