// Step 4 — capture sessions, then the split into references and queries, per partition.
//   npx tsx eval/reid/04-split.ts
// The source photographs carry no capture metadata (no EXIF, renamed files, one archive timestamp), so sessions
// come from (a) an automatic single-burst test on model-independent descriptors and (b) a manual review of every
// identity that fails that test, recorded in sessions.manual.json. Nothing here uses a learned model, and it runs
// before any photograph is resized, cropped or embedded.
// Output: eval/reid/manifests/manifest.{dev,final}.json, .data/reid/work/split-report.json
import path from "node:path";
import { DATASET, HERE, LISTING, SAMPLE, WORK, hash32, readJson, rng, sha256, shuffled, writeJson, type Listing, type Sample } from "./lib/common";
import { AUDIT, type AuditFile, type AuditImage } from "./lib/audit";
import { conflictReport } from "./lib/conflicts";
import { manifestPath, type Manifest, type ManifestIdentity, type ManifestItem, type Partition } from "./lib/manifest";

const RULES = {
  seed: 20261224,
  /** Largest number of references kept per identity; smaller caps are evaluated by taking the first k of this ordered pool. */
  referencePool: 8,
  /** One query photograph per query session, at most this many sessions per identity. */
  maxQuerySessionsPerIdentity: 4,
  /** floor(sessions / 2), at least one, of an enrolled identity's sessions become reference sessions (chosen by seeded shuffle). */
  referenceSessionShare: 0.5,
  autoSingleBurst: { minPairwiseColourAgreement: 0.8, pixelSizeClasses: 1 },
  session: "one visible setting on one occasion; photographs that share a background, surface or piece of furniture are ONE session even if lighting or pose suggest another day; when unsure, merged",
} as const;

interface ManualSessions { rule: string; reviewed: Record<string, "single" | string[][]>; borderline_reviewed?: Record<string, string> }
const manual = readJson<ManualSessions>(path.join(HERE, "sessions.manual.json"));
const sample = readJson<Sample>(SAMPLE);
const audit = readJson<AuditFile>(AUDIT);
const conflicts = conflictReport(readJson<Listing>(LISTING));
const conflictIds = new Set(conflicts.groups.flatMap((g) => g.identities));

const keyOf = (im: { id: string; file: string }) => `${im.id}/${im.file}`;
const shortOf = (file: string) => /_(\d+)\.[^.]+$/.exec(file)![1];
const bc = (a: AuditImage, b: AuditImage) => a.hist.reduce((s, x, i) => s + x * b.hist[i], 0);

// exact copies inside the sample: keep the first by name, drop the rest
const dropped = new Map<string, string>();
for (const group of audit.exact) for (const k of [...group].sort().slice(1)) dropped.set(k, `exact copy of ${[...group].sort()[0]}`);

const imagesById = new Map<string, AuditImage[]>();
for (const im of audit.images) {
  if (dropped.has(keyOf(im))) continue;
  imagesById.set(im.id, [...(imagesById.get(im.id) ?? []), im]);
}
const nearWithin = audit.pairs.filter((p) => p.sameIdentity && p.kind === "near");

const needsReview: string[] = [];
const report: Record<string, unknown> = { rules: RULES, dataset: DATASET.key, conflicts, exact_copies_dropped: Object.fromEntries(dropped) };
const perPartition: Record<Partition, { manifest: Manifest; checks: unknown[] }> = {} as never;

for (const partition of ["dev", "final"] as Partition[]) {
  const identities: ManifestIdentity[] = [];
  const items: ManifestItem[] = [];
  const excluded: { id: string; reason: string }[] = [];
  for (const ident of sample.identities.filter((i) => i.partition === partition).sort((a, b) => a.id.localeCompare(b.id))) {
    if (conflictIds.has(ident.id)) { excluded.push({ id: ident.id, reason: "identity-label conflict: shares byte-identical photographs with another identity folder" }); continue; }
    const imgs = (imagesById.get(ident.id) ?? []).sort((a, b) => a.file.localeCompare(b.file));
    if (!imgs.length) { excluded.push({ id: ident.id, reason: "no usable photograph" }); continue; }
    const rand = rng(RULES.seed ^ hash32(`${ident.id}:split`));

    if (ident.role === "unknown") {
      identities.push({ id: ident.id, kind: "unknown", sessions: 1, sessionSource: "single photograph", references: 0, queries: imgs.length });
      for (const im of imgs) items.push({ key: keyOf(im), identity: ident.id, sha256: im.sha256, role: "unknown_query", session: 1 });
      continue;
    }

    // ── sessions ──
    let sessions: AuditImage[][];
    let source: ManifestIdentity["sessionSource"];
    const entry = manual.reviewed[ident.id];
    if (entry === "single") { sessions = [imgs]; source = "manual review"; }
    else if (entry) {
      const byShort = new Map(imgs.map((im) => [shortOf(im.file), im]));
      const seen = new Set<string>();
      sessions = entry.map((s) => s.filter((x) => byShort.has(x)).map((x) => { if (seen.has(x)) throw new Error(`${ident.id}: ${x} listed twice`); seen.add(x); return byShort.get(x)!; })).filter((s) => s.length);
      const missing = [...byShort.keys()].filter((x) => !seen.has(x));
      if (missing.length) throw new Error(`${ident.id}: photographs without a session in sessions.manual.json: ${missing.join(", ")}`);
      source = "manual review";
    } else {
      let minBc = 1;
      for (let a = 0; a < imgs.length; a++) for (let b = a + 1; b < imgs.length; b++) minBc = Math.min(minBc, bc(imgs[a], imgs[b]));
      const sizes = new Set(imgs.map((im) => [im.width, im.height].sort((x, y) => x - y).join("x")));
      if (minBc < RULES.autoSingleBurst.minPairwiseColourAgreement || sizes.size > RULES.autoSingleBurst.pixelSizeClasses) { needsReview.push(ident.id); continue; }
      sessions = [imgs]; source = "automatic (single burst)";
    }
    const sessionOf = new Map<string, number>();
    sessions.forEach((s, i) => s.forEach((im) => sessionOf.set(keyOf(im), i + 1)));
    for (const p of nearWithin) {
      if (sessionOf.has(p.a) && sessionOf.has(p.b) && sessionOf.get(p.a) !== sessionOf.get(p.b)) throw new Error(`${ident.id}: near-duplicate pair ${p.a} / ${p.b} was put in different sessions`);
    }

    // ── roles ──
    const order = shuffled(sessions.map((_, i) => i), rand);
    const nRef = sessions.length === 1 ? 1 : Math.max(1, Math.floor(sessions.length * RULES.referenceSessionShare));
    const refSessions = order.slice(0, nRef).map((i) => ({ n: i + 1, imgs: shuffled(sessions[i], rand) }));
    const querySessions = order.slice(nRef, nRef + RULES.maxQuerySessionsPerIdentity).map((i) => ({ n: i + 1, imgs: shuffled(sessions[i], rand) }));
    // references: round-robin over the reference sessions so a small cap still spans as many sessions as possible
    const refs: { im: AuditImage; session: number }[] = [];
    for (let round = 0; refs.length < RULES.referencePool; round++) {
      const before = refs.length;
      for (const s of refSessions) if (s.imgs[round] && refs.length < RULES.referencePool) refs.push({ im: s.imgs[round], session: s.n });
      if (refs.length === before) break;
    }
    refs.forEach((r, i) => items.push({ key: keyOf(r.im), identity: ident.id, sha256: r.im.sha256, role: "reference", session: r.session, order: i }));
    for (const s of querySessions) items.push({ key: keyOf(s.imgs[0]), identity: ident.id, sha256: s.imgs[0].sha256, role: "query", session: s.n });
    identities.push({ id: ident.id, kind: querySessions.length ? "enrolled" : "distractor", sessions: sessions.length, sessionSource: source, references: refs.length, queries: querySessions.length });
  }

  // ── leak checks: no query may be a copy or near copy of anything in the gallery, or of another query ──
  const role = new Map(items.map((i) => [i.key, i]));
  const checks: { a: string; b: string; phash: number; dhash: number; kind: string; relation: string; resolution: string }[] = [];
  for (const p of audit.pairs) {
    const A = role.get(p.a), B = role.get(p.b);
    if (!A || !B) continue;
    const involvesQuery = A.role !== "reference" || B.role !== "reference";
    if (!involvesQuery) continue;
    if (A.identity === B.identity && A.session === B.session) continue;
    const relation = A.identity === B.identity ? "same identity, different sessions" : "different identities";
    const resolution = manual.borderline_reviewed?.[`${p.a}|${p.b}`] ?? manual.borderline_reviewed?.[`${p.b}|${p.a}`] ?? "not viewed (farther apart than the viewed pairs)";
    if (p.kind === "near") throw new Error(`${partition}: near-duplicate pair crosses the split: ${p.a} / ${p.b} (${relation})`);
    checks.push({ a: p.a, b: p.b, phash: p.phash, dhash: p.dhash, kind: p.kind, relation, resolution });
  }
  const manifest: Manifest = { partition, dataset: `${DATASET.key} (${DATASET.page})`, rules: RULES, identities, items };
  perPartition[partition] = { manifest, checks };
  const count = (k: ManifestIdentity["kind"]) => identities.filter((i) => i.kind === k).length;
  const enrolled = identities.filter((i) => i.kind === "enrolled");
  report[partition] = {
    identities: { enrolled: count("enrolled"), enrolled_with_2_or_more_queries: enrolled.filter((i) => i.queries >= 2).length, distractor: count("distractor"), unknown: count("unknown"), gallery: count("enrolled") + count("distractor") },
    photographs: { references: items.filter((i) => i.role === "reference").length, known_queries: items.filter((i) => i.role === "query").length, unknown_queries: items.filter((i) => i.role === "unknown_query").length },
    session_source: Object.fromEntries(["manual review", "automatic (single burst)"].map((s) => [s, identities.filter((i) => i.kind !== "unknown" && i.sessionSource === s).length])),
    excluded,
    borderline_pairs_crossing_the_split: checks,
  };
}

if (needsReview.length) {
  console.error(`[split] ${needsReview.length} identities fail the automatic single-burst test and have no entry in sessions.manual.json:\n${needsReview.join(" ")}`);
  process.exit(1);
}
for (const partition of ["dev", "final"] as Partition[]) {
  const { manifest, checks } = perPartition[partition];
  writeJson(manifestPath(partition), manifest);
  const r = report[partition] as { identities: Record<string, number>; photographs: Record<string, number> };
  console.log(`[split] ${partition}: ${JSON.stringify(r.identities)} ${JSON.stringify(r.photographs)}; borderline pairs crossing the split: ${checks.length}, viewed: ${checks.filter((c) => String((c as { resolution: string }).resolution).startsWith("viewed")).length}`);
  (report[partition] as Record<string, unknown>).manifest_sha256 = sha256(JSON.stringify(manifest, null, 1) + "\n");
}
writeJson(path.join(WORK, "split-report.json"), report);
