// Holdout step 3 — capture sessions → roles → the LOCKED holdout manifest.
//   npx tsx eval/reid/v2/h03-split.ts
// Same role rules, seed and leak checks as eval/reid/04-split.ts (enrolled: queries only from sessions that give no
// reference; unknown identities never in the gallery; a near-duplicate pair may not cross the split). Refuses to
// overwrite an existing manifest: the manifest is written once, hashed and time-stamped in holdout-lock.json, and
// no model may be run on a holdout photograph until frozen-v2.json exists and names this hash (lib/lock.ts).
import path from "node:path";
import { DATASET, hash32, has, readJson, rng, sha256, shuffled, writeJson } from "../lib/common";
import type { AuditFile, AuditImage } from "../lib/audit";
import type { Manifest, ManifestIdentity, ManifestItem } from "../lib/manifest";
import { HOLDOUT_AUDIT, HOLDOUT_LOCK, HOLDOUT_MANIFEST, HOLDOUT_SAMPLE, HOLDOUT_SESSIONS, V2EVID } from "./lib/paths";

const RULES = {
  seed: 20261224,
  referencePool: 8,
  maxQuerySessionsPerIdentity: 4,
  referenceSessionShare: 0.5,
  autoSingleBurst: { minPairwiseColourAgreement: 0.8, pixelSizeClasses: 1 },
  session: "one visible setting on one occasion; photographs that share a background, surface or piece of furniture are ONE session even if lighting or pose suggest another day; when unsure, merged",
} as const;

if (has(HOLDOUT_MANIFEST) || has(HOLDOUT_LOCK)) throw new Error("The holdout manifest already exists and is locked. It is never rewritten.");

interface ManualSessions { rule: string; excluded: Record<string, string>; reviewed: Record<string, "single" | string[][]> }
interface HSample { identities: { id: string; role: "candidate" | "unknown" }[] }
const manual = readJson<ManualSessions>(HOLDOUT_SESSIONS);
const sample = readJson<HSample>(HOLDOUT_SAMPLE);
const audit = readJson<AuditFile & { crossPairs: { holdout: string; development: string; kind: string }[] }>(HOLDOUT_AUDIT);

const keyOf = (im: { id: string; file: string }) => `${im.id}/${im.file}`;
const shortOf = (file: string) => /_(\d+)\.[^.]+$/.exec(file)![1];
const bc = (a: AuditImage, b: AuditImage) => a.hist.reduce((s, x, i) => s + x * b.hist[i], 0);

const dropped = new Map<string, string>();
for (const group of audit.exact) for (const k of [...group].sort().slice(1)) dropped.set(k, `exact copy of ${[...group].sort()[0]}`);
const imagesById = new Map<string, AuditImage[]>();
for (const im of audit.images) { if (dropped.has(keyOf(im))) continue; imagesById.set(im.id, [...(imagesById.get(im.id) ?? []), im]); }
const nearWithin = audit.pairs.filter((p) => p.sameIdentity && p.kind === "near");

const identities: ManifestIdentity[] = [];
const items: ManifestItem[] = [];
const excluded: { id: string; reason: string }[] = [];
const needsReview: string[] = [];
for (const ident of [...sample.identities].sort((a, b) => a.id.localeCompare(b.id))) {
  if (manual.excluded[ident.id]) { excluded.push({ id: ident.id, reason: manual.excluded[ident.id] }); continue; }
  const imgs = (imagesById.get(ident.id) ?? []).sort((a, b) => a.file.localeCompare(b.file));
  if (!imgs.length) { excluded.push({ id: ident.id, reason: "no usable photograph" }); continue; }
  const rand = rng(RULES.seed ^ hash32(`${ident.id}:split`));
  if (ident.role === "unknown") {
    identities.push({ id: ident.id, kind: "unknown", sessions: 1, sessionSource: "single photograph", references: 0, queries: imgs.length });
    for (const im of imgs) items.push({ key: keyOf(im), identity: ident.id, sha256: im.sha256, role: "unknown_query", session: 1 });
    continue;
  }
  let sessions: AuditImage[][];
  let source: ManifestIdentity["sessionSource"];
  const entry = manual.reviewed[ident.id];
  if (entry === "single") { sessions = [imgs]; source = "manual review"; }
  else if (entry) {
    const byShort = new Map(imgs.map((im) => [shortOf(im.file), im]));
    const seen = new Set<string>();
    sessions = entry.map((s) => s.filter((x) => byShort.has(x)).map((x) => { if (seen.has(x)) throw new Error(`${ident.id}: ${x} listed twice`); seen.add(x); return byShort.get(x)!; })).filter((s) => s.length);
    const missing = [...byShort.keys()].filter((x) => !seen.has(x));
    if (missing.length) throw new Error(`${ident.id}: photographs without a session: ${missing.join(", ")}`);
    const unknownShort = entry.flat().filter((x) => !byShort.has(x) && !dropped.has(`${ident.id}/${ident.id}_${x}.jpg`) && !dropped.has(`${ident.id}/${ident.id}_${x}.JPG`));
    if (unknownShort.length) throw new Error(`${ident.id}: sessions name photographs that do not exist: ${unknownShort.join(", ")}`);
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
  for (const p of nearWithin) if (sessionOf.has(p.a) && sessionOf.has(p.b) && sessionOf.get(p.a) !== sessionOf.get(p.b)) throw new Error(`${ident.id}: near-duplicate pair ${p.a} / ${p.b} was put in different sessions`);

  const order = shuffled(sessions.map((_, i) => i), rand);
  const nRef = sessions.length === 1 ? 1 : Math.max(1, Math.floor(sessions.length * RULES.referenceSessionShare));
  const refSessions = order.slice(0, nRef).map((i) => ({ n: i + 1, imgs: shuffled(sessions[i], rand) }));
  const querySessions = order.slice(nRef, nRef + RULES.maxQuerySessionsPerIdentity).map((i) => ({ n: i + 1, imgs: shuffled(sessions[i], rand) }));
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
if (needsReview.length) { console.error(`[holdout-split] no session annotation for: ${needsReview.join(" ")}`); process.exit(1); }

// leak checks inside the holdout
const role = new Map(items.map((i) => [i.key, i]));
const crossing: { a: string; b: string; phash: number; dhash: number; relation: string }[] = [];
for (const p of audit.pairs) {
  const A = role.get(p.a), B = role.get(p.b);
  if (!A || !B) continue;
  if (A.role === "reference" && B.role === "reference") continue;
  if (A.identity === B.identity && A.session === B.session) continue;
  const relation = A.identity === B.identity ? "same identity, different sessions" : "different identities";
  if (p.kind === "near") throw new Error(`near-duplicate pair crosses the split: ${p.a} / ${p.b} (${relation})`);
  crossing.push({ a: p.a, b: p.b, phash: p.phash, dhash: p.dhash, relation });
}
// and against the development pool: no manifest photograph may be a near copy of a development photograph
const nearDev = audit.crossPairs.filter((p) => p.kind === "near" && role.has(p.holdout));
if (nearDev.length) throw new Error(`holdout photographs that are near copies of development photographs: ${JSON.stringify(nearDev)}`);

const manifest: Manifest = { partition: "holdout" as never, dataset: `${DATASET.key} (${DATASET.page})`, rules: RULES, identities, items };
writeJson(HOLDOUT_MANIFEST, manifest);
const text = JSON.stringify(manifest, null, 1) + "\n";
const enrolled = identities.filter((i) => i.kind === "enrolled");
const count = (k: ManifestIdentity["kind"]) => identities.filter((i) => i.kind === k).length;
const summary = {
  identities: { enrolled: enrolled.length, enrolled_with_2_or_more_queries: enrolled.filter((i) => i.queries >= 2).length, distractor: count("distractor"), unknown: count("unknown"), gallery: enrolled.length + count("distractor") },
  photographs: { references: items.filter((i) => i.role === "reference").length, known_queries: items.filter((i) => i.role === "query").length, unknown_queries: items.filter((i) => i.role === "unknown_query").length },
  session_source: Object.fromEntries(["manual review", "automatic (single burst)"].map((s) => [s, identities.filter((i) => i.kind !== "unknown" && i.sessionSource === s).length])),
  targets: { enrolled_with_2_or_more_queries: { target: 20, obtained: enrolled.filter((i) => i.queries >= 2).length }, unknown_identities: { target: 30, obtained: count("unknown") } },
  excluded, exact_copies_dropped: Object.fromEntries(dropped),
  borderline_pairs_crossing_the_split: crossing.length,
  enrolled_identities: enrolled.map((i) => ({ id: i.id, sessions: i.sessions, references: i.references, queries: i.queries })),
};
const lock = {
  locked_at: new Date().toISOString(),
  manifest: "eval/reid/v2/manifests/manifest.holdout.json",
  manifest_sha256: sha256(text),
  sessions_file_sha256: sha256(JSON.stringify(readJson(HOLDOUT_SESSIONS))),
  statement: "Written once, before any model (detector, encoder, face cascade, local descriptor) was run on any holdout photograph. Until eval/reid/v2/frozen-v2.json exists and names this sha256, every v2 script that reads holdout photographs refuses to run (eval/reid/v2/lib/lock.ts).",
  summary,
};
writeJson(HOLDOUT_LOCK, lock);
writeJson(path.join(V2EVID, "holdout-manifest-summary.json"), lock);
console.log(JSON.stringify({ ...summary, enrolled_identities: undefined, manifest_sha256: lock.manifest_sha256, locked_at: lock.locked_at }, null, 1));
