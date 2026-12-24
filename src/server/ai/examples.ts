// Prepared photos a guest can run Identify on. They are openly licensed test photos that were never used as
// reference photos (see assets/cats/roles.json and ATTRIBUTION.md), so the result is a genuine held-out match
// attempt computed when the guest taps, not a stored answer. Nothing here says what the "right" answer is.
// They were picked to show the three things that happen: a new photo of a known cat that is not close enough to
// be offered as a match, one that is, and a cat nobody has added.
import { readFile } from "node:fs/promises";
import path from "node:path";

export const IDENTIFY_EXAMPLES = [
  { key: "a", file: "known/mochi/mochi_02.jpg", label: "Example A", alt: "A cat sitting outdoors, prepared example photo A" },
  { key: "b", file: "known/pepper/pepper_06.jpg", label: "Example B", alt: "A cat outdoors, prepared example photo B" },
  { key: "c", file: "unknown/unknown_03.jpg", label: "Example C", alt: "A cat outdoors, prepared example photo C" },
] as const;

export type ExampleKey = (typeof IDENTIFY_EXAMPLES)[number]["key"];

export async function readExample(key: string): Promise<Buffer | null> {
  const ex = IDENTIFY_EXAMPLES.find((e) => e.key === key);
  if (!ex) return null;
  return readFile(path.join(/* turbopackIgnore: true */ process.cwd(), "assets", "cats", ...ex.file.split("/"))).catch(() => null);
}
