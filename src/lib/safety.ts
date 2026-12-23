// Client-and-server mirror of app.unsafe_text_reason() in db/migrations/0002_security.sql.
// The database trigger is the enforcement point (it also covers direct writes); this copy only gives
// faster, friendlier feedback. tests/unit/safety.test.ts and tests/db/safety.test.ts run the same cases on both.
export type UnsafeReason = "coordinates" | "link" | "contact" | "address" | "accusation";

const RULES: [UnsafeReason, RegExp][] = [
  ["coordinates", /-?\d{1,3}\.\d{3,}\s*[,;/ ]\s*-?\d{1,3}\.\d{3,}/],
  ["link", /(https?:\/\/|www\.|maps\.app|goo\.gl|\.com\/)/i],
  ["contact", /[^\s@]+@[^\s@]+\.[a-z]{2,}/i],
  ["contact", /\+?\d([ -]?\d){7,}/],
  ["contact", /(^|[^a-z0-9])@[a-z0-9_]{3,}/i],
  ["contact", /\b(whatsapp|telegram|call me|text me|dm me|contact me|my number)\b/i],
  ["address", /\b(blk|block|blok)\.?\s*\d+/i],
  ["address", /#\s?\d{1,3}\s?-\s?\d{1,4}/],
  ["address", /(^|[^\d.])\d{6}([^\d]|$)/],
  ["address", /\b\d{1,4}[a-z]?\s+([a-z]+\s){1,3}(street|road|rd|avenue|ave|lane|drive|crescent|cres)\b/i],
  ["address", /\b(jalan|jln|lorong|lor)\s+[a-z0-9]+/i],
  ["address", /\b(unit|apt|apartment|flat|level|floor|storey)\s*#?\d+/i],
  ["accusation", /\b(abus\w*|poison\w*|kick(s|ed|ing)?|beat(s|en|ing)?|tortur\w*|cruel\w*|kill(s|ed|ing)?|culprit\w*|suspect\w*|perpetrator\w*|attack(s|ed|ing)?|harm(s|ed|ing)?|hit(s|ting)?|threw|thrown|stole|stolen|dump(s|ed|ing)?)\b/i],
];

export function unsafeTextReason(text: string | null | undefined): UnsafeReason | null {
  if (!text) return null;
  for (const [reason, re] of RULES) if (re.test(text)) return reason;
  return null;
}

export const UNSAFE_HELP: Record<UnsafeReason, string> = {
  coordinates: "This looks like map coordinates. Shared notes can't include exact locations — pick a zone instead.",
  link: "Links aren't allowed in shared text (they can reveal a location).",
  contact: "This looks like contact details. Please leave phone numbers, emails and handles out of shared text.",
  address: "This looks like an address or unit number. Use the broad zone instead of an exact place.",
  accusation: "This reads like a concern about someone's actions. Shared notes can't carry accusations — use a private report instead.",
};
