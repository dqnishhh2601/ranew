// Prepared photos anyone signed in (guests included) can run Identify on: "Try a sample".
// Every one goes through the same real inference path as a member's upload, computed when it is tapped. There
// is no stored answer anywhere: if the matcher is unavailable the route says so.
//
// Five samples, each with an honest label of what kind of photo it is (the labels a player sees are in
// src/lib/guestGame.ts; only this file knows the files):
//   a, b  held-out photos of cats that ARE in the demo gallery. They are listed under "query" in
//         assets/cats/roles.json, so they were never seeded as reference photos.
//   c     a cat nobody has added (assets/cats/unknown).
//   d     a lookalike: a different orange tabby from the one in the demo gallery (assets/cats/lookalike is
//         never seeded). A match for this photo would be a mistake, and the label says so.
//   e     a photo with no cat in it (assets/cats/negative).
// All are openly licensed (assets/cats/ATTRIBUTION.md) and show no people, signs or tags.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { GUEST_SAMPLES, type GuestSample } from "@/lib/guestGame";

const FILES: Record<string, string> = {
  a: "known/mochi/mochi_02.jpg",
  b: "known/pepper/pepper_06.jpg",
  c: "unknown/unknown_03.jpg",
  d: "lookalike/ginger_L1_03.jpg",
  e: "negative/neg_01.jpg",
};

export interface IdentifyExample extends GuestSample { file: string }

export const IDENTIFY_EXAMPLES: readonly IdentifyExample[] = GUEST_SAMPLES.map((s) => ({ ...s, file: FILES[s.key] }));

export type ExampleKey = (typeof IDENTIFY_EXAMPLES)[number]["key"];

/** The label a player was shown for a sample, without the file. */
export function exampleInfo(key: string): GuestSample | null {
  return GUEST_SAMPLES.find((s) => s.key === key) ?? null;
}

export async function readExample(key: string): Promise<Buffer | null> {
  const ex = IDENTIFY_EXAMPLES.find((e) => e.key === key);
  if (!ex?.file) return null;
  return readFile(path.join(/* turbopackIgnore: true */ process.cwd(), "assets", "cats", ...ex.file.split("/"))).catch(() => null);
}
