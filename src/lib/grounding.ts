// Lexical grounding: a generated sentence may only use content words that appear in the approved facts
// (plus a small list of glue words). It is deliberately strict — a true but unsupported claim is still rejected,
// because nobody reviewed it. Humans can then edit freely; this only constrains what the model may propose.
const GLUE = new Set(`a an the and or but with of in on at to for from by as is are was be been has have had it its this that these those who which
there here very quite also often usually sometimes always still just so than then when while if not no yes one two three our your their they them
neighbour neighbours neighbourhood community cat cats kitty local resident regular familiar face friend look looks looking known knows know loves love loved
likes like liked enjoys enjoy enjoyed find found see seen spot spotted meet say says said call called named name little big small bit lot much many more most
you we us will can may might around about near out up down over into every day days today time times new old good well best favourite favorite`.split(/\s+/));

export function stem(word: string): string {
  let w = word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  else if (w.length > 4 && w.endsWith("ly")) w = w.slice(0, -2);
  if (w.length > 4 && /(.)\1$/.test(w)) w = w.slice(0, -1); // napping → napp → nap
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

export function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}'’-]+/u).flatMap((w) => w.split(/['’-]/)).filter((w) => w.length > 0);
}

export function stems(text: string): Set<string> {
  return new Set(words(text).map(stem).filter(Boolean));
}

export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

export interface GroundingResult { ok: boolean; unsupported: string[] }

/** Every content word of `text` must be glue, or share a stem with the allowed vocabulary. */
export function grounded(text: string, allowed: Set<string>, extraGlue?: Set<string>): GroundingResult {
  const unsupported: string[] = [];
  for (const w of words(text)) {
    if (/^\d+$/.test(w)) {
      if (!allowed.has(w)) unsupported.push(w);
      continue;
    }
    if (w.length <= 1 || GLUE.has(w) || extraGlue?.has(w)) continue;
    const s = stem(w);
    if (GLUE.has(s) || allowed.has(s)) continue;
    unsupported.push(w);
  }
  return { ok: unsupported.length === 0, unsupported: [...new Set(unsupported)] };
}
