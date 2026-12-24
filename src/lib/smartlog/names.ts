// Voice transcripts only. A general speech model has never heard this neighbourhood's cat names, so it writes
// something that sounds alike ("Fedmachi" for "Fed Mochi"). This snaps a near-miss onto a name the neighbourhood
// actually uses — and reports every change, so the person is shown "we heard X, read as Y" before drafting.
// It never invents a name, never touches typed text, and does nothing when two names fit equally well.

const VERBS = ["fed", "feed", "saw", "seen", "spotted", "brushed", "groomed", "gave", "left", "found", "watered"];

/** Levenshtein distance, cut off early once it exceeds `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

// One letter swapped for another, same length, same first letter. Added or dropped letters are not accepted:
// "gingery" and "peppers" are ordinary words, not mis-heard names.
const near = (heard: string, name: string) =>
  heard.length >= 4 && heard.length === name.length && heard[0] === name[0] && distance(heard, name, 1) === 1;

export interface NameChange { heard: string; read: string }

export function snapNames(text: string, names: string[]): { text: string; changes: NameChange[] } {
  // short names are too easy to hit by accident ("Mo" would swallow "mop")
  const usable = [...new Set(names.map((n) => n.trim()).filter((n) => /^\p{L}{4,}$/u.test(n)))];
  const exact = new Set(names.map((n) => n.trim().toLowerCase()));
  const changes: NameChange[] = [];
  const out = text.replace(/\p{L}+/gu, (word) => {
    const w = word.toLowerCase();
    if (exact.has(w)) return word;
    const fits = new Map<string, string>(); // name → replacement
    for (const name of usable) {
      const n = name.toLowerCase();
      if (near(w, n)) fits.set(name, name);
      for (const verb of VERBS) {
        if (!w.startsWith(verb) || w.length < verb.length + 3) continue;
        const rest = w.slice(verb.length);
        if (rest === n || near(rest, n)) fits.set(name, `${word[0] === word[0].toUpperCase() ? verb[0].toUpperCase() + verb.slice(1) : verb} ${name}`);
      }
    }
    if (fits.size !== 1) return word; // nothing fits, or more than one cat does: leave it for the person
    const read = [...fits.values()][0];
    changes.push({ heard: word, read });
    return read;
  });
  return { text: out, changes };
}
