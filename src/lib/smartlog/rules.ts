// Deterministic smart-log parser. It only reports what the words support:
//   · a negated action ("I didn't feed Mochi") is never an event
//   · a planned or possible action ("might feed her later") is never an event
//   · a time is only produced when one was stated — it is never invented
//   · health words become a "possible concern" to review, never a diagnosis
// The local language model (see hybrid.ts) may add suggestions, but it cannot override these guards.
import type { EventType, FollowUpCategory, Unit } from "../types";

export interface CatRef { id: string; name: string; aliases: string[] }

export interface ParsedAction {
  type: EventType;
  detail: string | null;
  amount: number | null;
  unit: Unit | null;
  /** stated = a verb in the text supports it. inferred = a suggestion the person must opt into. */
  support: "stated" | "inferred";
  evidence: string;
}

export interface RejectedAction { type: EventType; why: "negated" | "not_yet" | "question" | "hearsay"; evidence: string }

export interface ParsedTime {
  kind: "now" | "stated" | "vague";
  /** datetime-local value in the neighbourhood zone; only for kind = stated */
  localTime: string | null;
  phrase: string | null;
}

export interface ParsedLog {
  cats: { id: string; name: string; matched: string; fuzzy: boolean }[];
  /** set only when exactly one cat is mentioned */
  catId: string | null;
  actions: ParsedAction[];
  rejected: RejectedAction[];
  time: ParsedTime;
  /** true/false only when the words say so; null = not stated, the person must choose */
  directlySeen: boolean | null;
  /** the person's own words about the cat's condition */
  observation: string | null;
  concern: { category: FollowUpCategory; phrase: string; hedged: boolean } | null;
  uncertainties: string[];
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\b(did|do|does|could|would|should|has|have|had|was|were|is|are)n['’]?t\b/g, "$1 not"],
  [/\bwon['’]?t\b/g, "will not"], [/\bcan['’]?t\b/g, "can not"], [/\bcannot\b/g, "can not"],
  [/\b(she|he|it|that|there)['’]s\b/g, "$1 is"], [/\b(i)['’]m\b/g, "i am"], [/\b(i|we|they|you)['’]ll\b/g, "$1 will"],
  [/\b(i|we|they|you)['’]ve\b/g, "$1 have"], [/\b(i|we|they|she|he)['’]d\b/g, "$1 would"],
];

export function normalise(text: string): string {
  let t = text.toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  for (const [re, to] of CONTRACTIONS) t = t.replace(re, to);
  return t;
}

/** Split into clauses on sentence punctuation and on contrastive / sequencing joiners. */
function clauses(norm: string): string[] {
  return norm
    .split(/[.;!?\n]+|,\s*(?=(?:but|and|then|so|she|he|they|it|i|also|no)\b)|\s+(?:but|then|however|though|although)\s+|\s+and then\s+|,\s*(?=\w+ing\b)/)
    .map((c) => c?.trim())
    .filter((c): c is string => !!c);
}

const CUES: { type: EventType; re: RegExp; detail?: (m: string) => string | null }[] = [
  { type: "fed", re: /\b(fed|feed|feeding|feeds|(?:gave|left|put (?:out|down)|topped up|filled) (?:[\w'/½¼¾.]+ ){0,6}?(?:food|kibbles?|treats?|breakfast|dinner|lunch|supper|biscuits|tuna|chicken|cans?|tins?|pouch(?:es)?|sachets?|scoops?))\b/ },
  { type: "water", re: /\b(gave (?:\w+ ){0,4}?water|refilled (?:\w+ ){0,3}?(?:water|bowl)|topped up (?:\w+ ){0,3}?water|changed (?:\w+ ){0,3}?water|fresh water|watered|water)\b/ },
  {
    type: "groomed", re: /\b(groom(?:ed|ing)?|brush(?:ed|ing)?|comb(?:ed|ing)?|haircut|trimm?(?:ed|ing)? (?:[\w']+ ){0,3}?(?:fur|coat|mats?|hair)|shav(?:ed|ing)|(?:clipped|trimmed|cut) (?:[\w']+ ){0,2}?nails|nail trim)\b/,
    detail: (m) => (/haircut|shav|fur|coat|mat|hair/.test(m) ? "haircut" : /nail/.test(m) ? "nails" : /brush|comb/.test(m) ? "brushed" : null),
  },
  { type: "seen", re: /\b(saw|seen|spotted|sighted|(?:she|he|it|they) (?:was|were|is) (?:at|by|near|on|under|sitting|sleeping|waiting|lying|hanging|there)|came (?:by|over|out|up)|showed up|turned up|was waiting|is waiting)\b/ },
  {
    type: "vet", re: /\b(vet|vets|veterinar\w+|clinic|check-?up|vaccin\w+|steril\w+|neuter\w+|spay\w*|spayed)\b/,
    detail: (m) => (/steril|neuter|spay/.test(m) ? "sterilisation" : /check/.test(m) ? "checkup" : null),
  },
];

const NEGATORS = /\b(not|never|no|nobody|noone|none|without|unable to|forgot to|failed to|skipped)\b/;
/** The cat was seen eating, or "had dinner": evidence of a meal, but not a statement that the writer fed it. */
const WEAK_FED = /\b(ate|eaten|eating|eats|scoff\w*|gobbl\w*|munch\w*|wolfed|nibbl\w*|had (?:her|his|their|a|some|the) (?:dinner|breakfast|lunch|supper|food|meal)|for (?:breakfast|dinner|lunch|supper))\b/;
const NOT_YET = /\b(will|going to|gonna|might|may|maybe|perhaps|plan to|planning to|plans to|should|need to|needs to|have to|has to|want to|wants to|tomorrow|later|next time|tonight|if|about to|intend to|hope to|try to|trying to|supposed to|remember to|remind)\b/;
const QUESTION_START = /^(did|does|do|has|have|can|could|should|would|who|when|is|are|was|were|will|anyone|anybody|someone)\b/;
const HEARSAY = /\b(\w+ (?:said|says|told me|mentioned|thinks|reckons)|i heard|apparently|someone told)\b/;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, quarter: 0.25, "1/2": 0.5, "½": 0.5, "1/4": 0.25, "¼": 0.25, "3/4": 0.75, "¾": 0.75,
};
const UNIT_WORDS: Record<string, Unit> = {
  can: "can", cans: "can", tin: "can", tins: "can", pouch: "pouch", pouches: "pouch", packet: "pouch", packets: "pouch", sachet: "pouch", sachets: "pouch",
  cup: "cup", cups: "cup", scoop: "scoop", scoops: "scoop", bowl: "bowl", bowls: "bowl", g: "g", gram: "g", grams: "g", ml: "ml",
};
const UNIT_RE = Object.keys(UNIT_WORDS).join("|");
const AMOUNT_RES: [RegExp, (m: RegExpExecArray) => number | null][] = [
  [new RegExp(`\\b(one|two|three|a|an|\\d+) and a half (?:of a |of an |of )?(${UNIT_RE})\\b`), (m) => (NUMBER_WORDS[m[1]] ?? Number(m[1])) + 0.5],
  [new RegExp(`\\b(half|quarter|1/2|½|1/4|¼|3/4|¾) (?:a |an |of a |of an |of the |the )?(${UNIT_RE})\\b`), (m) => NUMBER_WORDS[m[1]]],
  [new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s?(${UNIT_RE})\\b`), (m) => Number(m[1])],
  [new RegExp(`\\b(a|an|one|two|three|four|five|six) (?:whole |full |small |big |large )?(${UNIT_RE})\\b`), (m) => NUMBER_WORDS[m[1]]],
];

export function parseAmount(clause: string): { amount: number; unit: Unit; phrase: string } | null {
  for (const [re, value] of AMOUNT_RES) {
    const m = re.exec(clause);
    if (!m) continue;
    const amount = value(m);
    const unit = UNIT_WORDS[m[2]];
    if (amount && amount > 0 && amount <= 5000 && unit) return { amount, unit, phrase: m[0] };
  }
  return null;
}

const CONCERNS: { category: FollowUpCategory; re: RegExp }[] = [
  { category: "moving_oddly", re: /\b(limp(?:ing|s|ed)?|hobbl\w+|dragging|stiff|wobbl\w+|can not walk|struggling to walk|favou?ring (?:a|one|her|his|the) (?:leg|paw))\b/ },
  { category: "not_eating", re: /\b(not eating|did not eat|would not eat|will not eat|off (?:her|his|their|the) food|refus\w+ (?:to eat|food)|no appetite|barely ate|hardly ate|left (?:most of )?(?:the|her|his) food)\b/ },
  { category: "eyes_or_skin", re: /\b(runny (?:eye|eyes|nose)|watery eyes?|squint\w*|discharge|scratch(?:ing|es)?|scab\w*|bald (?:patch|spot)|fur (?:loss|missing)|matted|fleas?|ticks?|wound\w*|cut on|sore\w*|swollen|swelling|bleed\w*|blood|rash|red eyes?|eye (?:looks|is) \w+)\b/ },
  { category: "observation", re: /\b(sneez\w+|cough\w+|vomit\w*|threw up|diarrh\w+|thin|thinner|skinny|lost weight|letharg\w+|weak|unwell|sick|ill|injur\w+|hurt|in pain|crying|drool\w+|breathing (?:hard|heavily|fast|oddly)|wheez\w+|pregnant|hiding|unusually quiet|not (?:herself|himself)|trembl\w+|shaking)\b/ },
];
const CONCERN_NEGATED = /\b(no longer|not|stopped|is gone|has gone|went away|better now|healed|recovered|no more|no sign of)\b/;
const HEDGE = /\b(seems?|looks? like|might|may|maybe|i think|possibly|perhaps|not sure|a bit|a little|slightly|kind of|sort of|appears?)\b/;

const SEEN_NEG = /\b(did not see|not see|could not find|no sign of|was not there|were not there|is not there|not around|nowhere|did not show|not show up|have not seen|has not been seen|without seeing|missing)\b/;
const SEEN_POS = /\b(saw|seen|spotted|she (?:was|is)|he (?:was|is)|came (?:by|over|out|up)|showed up|turned up|looks?|looked|petted|pet (?:her|him)|stroked|purr\w*|meow\w*|rubbed|followed me|ran (?:up|over|off|away))\b/;

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

const COMMON_WORDS = new Set(["more", "most", "much", "many", "copy", "open", "paper", "pepper spray", "finger", "kaya toast", "bench", "oreo cookie", "copies", "morning", "moving", "money", "okay", "today", "took", "today's"]);

/** Find cats mentioned by name or alias; tolerant of one-letter speech-to-text slips on longer names. */
export function findCats(norm: string, cats: CatRef[]): ParsedLog["cats"] {
  const words = norm.replace(/[^\p{L}\p{N}' -]/gu, " ").split(/\s+/).filter(Boolean);
  const found = new Map<string, ParsedLog["cats"][number]>();
  for (const cat of cats) {
    const names = [cat.name, ...cat.aliases].map((n) => n.toLowerCase()).filter(Boolean);
    for (const name of names) {
      const parts = name.split(/\s+/);
      for (let i = 0; i + parts.length <= words.length; i++) {
        const window = words.slice(i, i + parts.length).join(" ").replace(/'s$/, "");
        if (window === name) {
          found.set(cat.id, { id: cat.id, name: cat.name, matched: window, fuzzy: false });
        } else if (!found.has(cat.id) && parts.length === 1 && name.length >= 4 && !COMMON_WORDS.has(window) && window[0] === name[0]) {
          const limit = name.length >= 7 ? 2 : 1;
          if (Math.abs(window.length - name.length) <= limit && editDistance(window, name) <= limit) {
            found.set(cat.id, { id: cat.id, name: cat.name, matched: window, fuzzy: true });
          }
        }
      }
    }
  }
  return [...found.values()];
}

export interface NowParts { y: number; m: number; d: number; h: number; min: number }
const z = (n: number) => String(n).padStart(2, "0");
function shift(now: NowParts, minutes: number): string {
  // wall-clock arithmetic on the neighbourhood's local time (demo zone has no DST; documented limitation)
  const t = new Date(Date.UTC(now.y, now.m - 1, now.d, now.h, now.min) - minutes * 60_000);
  return `${t.getUTCFullYear()}-${z(t.getUTCMonth() + 1)}-${z(t.getUTCDate())}T${z(t.getUTCHours())}:${z(t.getUTCMinutes())}`;
}
const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30, "forty-five": 45, half: 0.5, couple: 2, few: 3 };

export function parseTime(norm: string, now: NowParts): { time: ParsedTime; notes: string[] } {
  const notes: string[] = [];
  let m: RegExpExecArray | null;
  if ((m = /\b(just now|right now|just|a moment ago|moments ago)\b/.exec(norm)) && m[1] !== "just") return { time: { kind: "now", localTime: null, phrase: m[0] }, notes };
  if ((m = /\b(half an hour|half hour) ago\b/.exec(norm))) return { time: { kind: "stated", localTime: shift(now, 30), phrase: m[0] }, notes };
  if ((m = /\b(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty|forty-five|couple of|a couple of|a few|few)\s+(min|mins|minute|minutes|hr|hrs|hour|hours)\s+ago\b/.exec(norm))) {
    const raw = m[1].replace(/^a /, "").replace(/ of$/, "");
    const n = WORD_NUM[raw] ?? Number(raw);
    const mins = n * (m[2].startsWith("h") ? 60 : 1);
    if (Number.isFinite(mins) && mins > 0 && mins <= 30 * 24 * 60) {
      if (/couple|few/.test(m[1])) notes.push(`“${m[0]}” is approximate — check the time.`);
      return { time: { kind: "stated", localTime: shift(now, mins), phrase: m[0] }, notes };
    }
  }
  const dayBack = /\byesterday\b/.test(norm) ? 1 : /\blast night\b/.test(norm) ? 1 : 0;
  if ((m = /\b(?:at|around|about|by)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/.exec(norm)) || (m = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/.exec(norm))) {
    let h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    const ap = m[3]?.replace(/\./g, "");
    if (h <= 23 && min <= 59) {
      if (ap === "pm" && h < 12) h += 12;
      if (ap === "am" && h === 12) h = 0;
      if (!ap && h <= 12) {
        const hint = /\b(morning)\b/.test(norm) ? "am" : /\b(afternoon|evening|tonight|night)\b/.test(norm) ? "pm" : null;
        if (hint === "pm" && h < 12) h += 12;
        if (!hint) notes.push(`“${m[0].trim()}” doesn't say am or pm — check the time.`);
      }
      let back = dayBack;
      if (!back && (h > now.h || (h === now.h && min > now.min))) {
        // a clock time later than now cannot be today: without am/pm try the other half of the day, else yesterday
        if (!ap && h < 12 && h + 12 <= now.h) h += 12;
        else if (!ap && h >= 12 && h - 12 <= now.h) h -= 12;
        else {
          back = 1;
          notes.push(`“${m[0].trim()}” would be in the future today, so it was read as yesterday — check the time.`);
        }
      }
      const base = new Date(Date.UTC(now.y, now.m - 1, now.d - back, h, min));
      const local = `${base.getUTCFullYear()}-${z(base.getUTCMonth() + 1)}-${z(base.getUTCDate())}T${z(h)}:${z(min)}`;
      return { time: { kind: "stated", localTime: local, phrase: m[0].trim() + (dayBack ? " (yesterday)" : "") }, notes };
    }
  }
  if ((m = /\b(this morning|this afternoon|this evening|last night|yesterday|earlier today|earlier|a while ago|before work|after work|at lunch|lunchtime|tonight)\b/.exec(norm))) {
    notes.push(`You said “${m[0]}”. Ranew won't guess a clock time — set it below.`);
    return { time: { kind: "vague", localTime: null, phrase: m[0] }, notes };
  }
  return { time: { kind: "now", localTime: null, phrase: null }, notes };
}

function tidyObservation(clause: string): string {
  return clause
    .replace(/^(and|but|also|so|then)\s+/, "")
    .replace(/^(?:i (?:think|noticed|saw)(?: that)? )?(?:she|he|it|they|the cat|\p{L}+) (?:is|was|are|were|has been|seems to be|looks to be) /u, "")
    .replace(/^(?:she|he|it|they) /, "")
    .trim();
}

export function parseSmartLog(text: string, cats: CatRef[], now: NowParts): ParsedLog {
  const norm = normalise(text.slice(0, 600));
  const out: ParsedLog = { cats: findCats(norm, cats), catId: null, actions: [], rejected: [], time: { kind: "now", localTime: null, phrase: null }, directlySeen: null, observation: null, concern: null, uncertainties: [] };
  if (out.cats.length === 1) out.catId = out.cats[0].id;
  if (out.cats.length > 1) out.uncertainties.push(`More than one cat is mentioned (${out.cats.map((c) => c.name).join(", ")}). Choose which one this log is for.`);
  if (out.cats.length === 0) out.uncertainties.push("No cat from this neighbourhood was recognised by name. Choose one.");
  for (const c of out.cats) if (c.fuzzy) out.uncertainties.push(`“${c.matched}” was read as ${c.name} — check it's the right cat.`);

  const isQuestion = /\?\s*$/.test(text.trim());
  const seenAsAction = new Set<EventType>();
  let explicitSeen: boolean | null = null;

  for (const clause of clauses(norm)) {
    const question = isQuestion || QUESTION_START.test(clause);
    const hearsay = HEARSAY.test(clause);
    // a clause can negate sighting while affirming something else ("left food but did not see her")
    if (SEEN_NEG.test(clause)) explicitSeen = false;

    for (const cue of CUES) {
      const m = cue.re.exec(clause);
      if (!m) continue;
      if (cue.type === "water" && /\bwatery\b/.test(clause) && !/\b(gave|refilled|topped|changed|fresh)\b/.test(clause)) continue;
      if (cue.type === "fed" && /\b(not eating|did not eat|would not eat|will not eat|barely ate|hardly ate)\b/.test(clause) && !/\b(fed|feed|gave|left|put)\b/.test(clause)) continue;
      const before = clause.slice(0, m.index);
      // a negator reaches the cue across up to 8 words, but not across a comma — unless the comma is part of an "a, b or c" list
      const lastComma = before.lastIndexOf(",");
      const scope = lastComma >= 0 && !/\b(or|nor)\b/.test(clause.slice(lastComma)) ? before.slice(lastComma + 1) : before;
      const negated = NEGATORS.test(scope.split(/\s+/).slice(-9).join(" ")) || (cue.type === "seen" && SEEN_NEG.test(clause));
      const notYet = NOT_YET.test(before) || /\b(tomorrow|later|next time|tonight)\b/.test(clause.slice(m.index));
      const why: RejectedAction["why"] | null = negated ? "negated" : question ? "question" : notYet ? "not_yet" : hearsay ? "hearsay" : null;
      if (why) {
        if (!out.rejected.some((r) => r.type === cue.type)) out.rejected.push({ type: cue.type, why, evidence: clause });
        continue;
      }
      if (seenAsAction.has(cue.type)) continue;
      seenAsAction.add(cue.type);
      const amt = cue.type === "fed" ? parseAmount(clause) : null;
      out.actions.push({ type: cue.type, detail: cue.detail?.(clause) ?? null, amount: amt?.amount ?? null, unit: amt?.unit ?? null, support: "stated", evidence: clause });
    }
    if (explicitSeen === null && SEEN_POS.test(clause) && !NOT_YET.test(clause) && !question && !hearsay && !SEEN_NEG.test(clause)) explicitSeen = true;

    if (!out.concern) {
      for (const c of CONCERNS) {
        const m = c.re.exec(clause);
        if (!m) continue;
        const around = clause.slice(Math.max(0, m.index - 28), m.index + m[0].length + 22);
        if (CONCERN_NEGATED.test(around) && c.category !== "not_eating") break; // "no longer limping" is good news, not a concern
        if (question || hearsay) {
          out.uncertainties.push(`“${clause}” reads as a question or second-hand — not recorded as your observation.`);
          break;
        }
        const phrase = tidyObservation(clause);
        out.observation = phrase;
        out.concern = { category: c.category, phrase, hedged: HEDGE.test(clause) };
        if (explicitSeen === null) explicitSeen = true; // describing the cat's condition implies seeing it
        break;
      }
    }
  }

  // the cat was seen eating, or an amount with a food unit but no feeding verb:
  // offer Fed as an unselected suggestion, never as a fact
  if (!out.actions.some((a) => a.type === "fed") && !out.rejected.some((r) => r.type === "fed")) {
    const amt = parseAmount(norm);
    const weak = WEAK_FED.exec(norm);
    if (weak && !isQuestion && !NOT_YET.test(norm.slice(0, weak.index)) && !NEGATORS.test(norm.slice(0, weak.index).split(/\s+/).slice(-9).join(" ")) && !HEARSAY.test(norm)) {
      out.actions.push({ type: "fed", detail: null, amount: amt?.amount ?? null, unit: amt?.unit ?? null, support: "inferred", evidence: weak[0] });
      out.uncertainties.push(`“${weak[0]}” sounds like a meal, but you didn't say you fed the cat — tick Fed if you did.`);
      if (explicitSeen === null && /\b(ate|eating|scoff\w*|gobbl\w*|munch\w*|wolfed|nibbl\w*)\b/.test(weak[0])) explicitSeen = true;
    } else if (amt && !NOT_YET.test(norm) && !isQuestion) {
      out.actions.push({ type: "fed", detail: null, amount: amt.amount, unit: amt.unit, support: "inferred", evidence: amt.phrase });
      out.uncertainties.push(`“${amt.phrase}” suggests a feeding, but no feeding was stated — tick Fed if that's right.`);
    }
  }
  // attach a stray amount to a stated feed in another clause
  const fed = out.actions.find((a) => a.type === "fed" && a.amount == null && a.support === "stated");
  if (fed) {
    const amt = parseAmount(norm);
    if (amt) {
      fed.amount = amt.amount;
      fed.unit = amt.unit;
    }
  }

  if (out.actions.some((a) => a.type === "seen" && a.support === "stated")) explicitSeen = true;
  out.directlySeen = explicitSeen;
  if (out.directlySeen === null && out.actions.length) out.uncertainties.push("It isn't clear whether you saw the cat yourself — choose below.");

  const t = parseTime(norm, now);
  out.time = t.time;
  out.uncertainties.push(...t.notes);
  for (const r of out.rejected) {
    const label = { fed: "feeding", water: "water", groomed: "grooming", seen: "sighting", vet: "vet visit" }[r.type];
    if (r.type === "seen" && r.why === "negated") continue; // captured as "didn't see"
    out.uncertainties.push(
      r.why === "negated" ? `No ${label} recorded — you said it didn't happen.`
        : r.why === "not_yet" ? `No ${label} recorded — it sounds planned or possible, not done.`
          : r.why === "question" ? `No ${label} recorded — that reads as a question.`
            : `No ${label} recorded — it sounds like someone else's account.`,
    );
  }
  if (out.concern?.hedged) out.uncertainties.push("You sounded unsure about what you saw — the follow-up keeps your wording.");
  if (!out.actions.length && !out.concern && !out.rejected.length) out.uncertainties.push("No care action was recognised. Use the buttons below.");
  return out;
}
