// Turns a raw Playwright JSON report into a small evidence file: one row per test with its outcome, duration
// and the notes the test recorded (for example the exact transcript the speech model produced).
// The raw report is not kept as evidence because it embeds machine-specific absolute paths.
//
//   npx tsx scripts/e2e-summary.ts <raw-report.json> <out.json>
import { readFileSync, writeFileSync } from "node:fs";

interface Result { status: string; duration: number; retry: number }
interface Test { projectName: string; status: string; annotations?: { type: string; description?: string }[]; results: Result[] }
interface Spec { title: string; file: string; tests: Test[] }
interface Suite { title: string; file?: string; specs?: Spec[]; suites?: Suite[] }

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error("usage: tsx scripts/e2e-summary.ts <raw-report.json> <out.json>");
  process.exit(1);
}
const raw = JSON.parse(readFileSync(input, "utf8")) as { suites: Suite[]; stats: { startTime: string; duration: number; expected: number; unexpected: number; flaky: number; skipped: number } };

const rows: { file: string; title: string; project: string; outcome: string; attempts: number; seconds: number; notes: Record<string, string> }[] = [];
const walk = (s: Suite) => {
  for (const spec of s.specs ?? []) {
    for (const t of spec.tests) {
      const last = t.results[t.results.length - 1];
      const notes: Record<string, string> = {};
      for (const a of t.annotations ?? []) if (a.description !== undefined) notes[a.type] = a.description;
      rows.push({
        file: spec.file.replace(/\\/g, "/").split("/").pop() ?? spec.file,
        title: spec.title,
        project: t.projectName,
        outcome: t.status === "expected" ? "passed" : t.status === "flaky" ? "passed on retry" : t.status === "skipped" ? "skipped" : "failed",
        attempts: t.results.length,
        seconds: Math.round((last?.duration ?? 0) / 100) / 10,
        notes,
      });
    }
  }
  for (const child of s.suites ?? []) walk(child);
};
for (const s of raw.suites) walk(s);

const summary = {
  startedAt: raw.stats.startTime,
  minutes: Math.round(raw.stats.duration / 6000) / 10,
  passed: raw.stats.expected,
  failed: raw.stats.unexpected,
  passedOnRetry: raw.stats.flaky,
  skipped: raw.stats.skipped,
  tests: rows,
};
writeFileSync(output, JSON.stringify(summary, null, 2) + "\n");
console.log(`[e2e-summary] ${rows.length} tests → ${output}: ${summary.passed} passed, ${summary.failed} failed, ${summary.passedOnRetry} passed on retry, ${summary.skipped} skipped`);
