// Wording rules from the release brief that are easy to break by accident: the old fictional neighbourhood name,
// the removed Home boilerplate, decorative sparkle icons, and claims the app must never make about a cat.
// It reads the shipped source (pages, components, server text, seeds, browser tests), not the documentation,
// where the old wording is quoted on purpose, and not the historical migrations, which must stay as they ran.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { howRanewHelps } from "@/server/features";

const ROOT = path.resolve(__dirname, "..", "..");
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) files(rel, out);
    else if (/\.(tsx?|css|json|sql)$/.test(name)) out.push(rel);
  }
  return out;
}
const shipped = [...files("src"), ...files("scripts"), ...files("e2e"), ...files("worker"), "db/migrations/0006_yishun_map_guest.sql", "db/migrations/0007_fieldbook.sql", "db/migrations/0008_guest_identify_examples.sql"];
const hits = (pattern: RegExp, allow: (file: string, line: string) => boolean = () => false) =>
  shipped.flatMap((f) => readFileSync(path.join(ROOT, f), "utf8").split("\n").flatMap((line, i) => (pattern.test(line) && !allow(f, line) ? [`${f}:${i + 1}`] : [])));

describe("wording the release rules out", () => {
  it("the fictional neighbourhood is Yishun everywhere it is shown or seeded", () => {
    // the one allowed mention is the idempotent rename of existing demo rows
    expect(hits(/Willow Court/i, (f) => f === "db/migrations/0006_yishun_map_guest.sql")).toEqual([]);
  });

  it("the removed Home explanations are gone", () => {
    expect(hits(/Order suggested by the language model|A cat can appear under more than one reason/i)).toEqual([]);
  });

  it("nothing says a cat is starving, missing, lost, sick or a stray because of what was or was not logged", () => {
    const claim = /\b(cats?|kittens?|name\}|she|he) (is|are|may be|might be|could be|looks?|went) (starving|missing|lost|sick|ill|abandoned|hungry|a stray|strays)\b/i;
    // sentences that say the opposite ("does not mean a cat went hungry") are the point of the rule
    expect(hits(claim, (_f, line) => /does not mean|doesn.t mean|never say|not say|nothing here says/i.test(line))).toEqual([]);
  });

  it("no decorative sparkle icon is imported anywhere", () => {
    expect(hits(/\bSparkles?\b/, (f) => !f.endsWith(".tsx"))).toEqual([]);
  });

  it("no points, streaks, leaderboards or rarity in the interface", () => {
    const words = /\b(leaderboard|streak|rarity|XP\b|level up|collect them all|points earned)\b/i;
    // the Fieldbook explains itself by saying it has none of these
    expect(hits(words, (_f, line) => /\b(no|No|never|without|not)\b/.test(line) || /\/\/|\*/.test(line.trim().slice(0, 3)))).toEqual([]);
  });
});

describe("How Ranew helps is derived from what is switched on", () => {
  const all = { recognition: true, voice: true, writingHelp: true, fieldbook: true, guestDemo: true };
  const off = { recognition: false, voice: false, writingHelp: false, fieldbook: false, guestDemo: false };
  const titles = (f: typeof all) => howRanewHelps(f).map((i) => i.title);

  it("mentions photo matching, voice, writing help and the Fieldbook only when each is enabled", () => {
    expect(titles(all)).toEqual(expect.arrayContaining(["Which cat is this?", "Log by voice", "Writing help", "A Fieldbook of cats you've met"]));
    const none = titles(off);
    for (const t of ["Which cat is this?", "Log by voice", "Writing help", "A Fieldbook of cats you've met"]) expect(none).not.toContain(t);
  });

  it("always says who can read a report and that the checks are fixed rules, never sold as AI", () => {
    for (const f of [all, off]) {
      const text = howRanewHelps(f).map((i) => `${i.title} ${i.text}`).join(" ");
      expect(text).toMatch(/only to this neighbourhood's moderators/);
      expect(text).toMatch(/fixed rules/);
      expect(text).not.toMatch(/\bAI\b|artificial intelligence|machine learning/i);
    }
  });
});
