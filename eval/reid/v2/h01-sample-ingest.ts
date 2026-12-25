// Holdout step 1 — draw the FRESH holdout from identities that the first evaluation never sampled, downloaded or
// looked at (sample.json "reserve_identities"), then download only those files.
//   npx tsx eval/reid/v2/h01-sample-ingest.ts
// Roles are fixed here from the archive's file listing alone, before any photograph is opened:
//   • identity-label conflicts (folders sharing byte-identical files, from the CRC-32 listing) are excluded;
//   • every remaining reserve identity numbered 0286 or above is an enrolment candidate (the first evaluation found
//     that multi-session photo sets occur almost only in that owner-photographed range — the scarce resource);
//   • the rest are shuffled by seed: the first 36 become unknown-only cats (one seeded photograph each, never in
//     the gallery), the others are enrolment candidates too (most will turn out to be single-session distractors).
// Output: .data/reid/work/v2/holdout-sample.json and photographs under .data/reid/raw/catindividualimages/images/
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";
import { LISTING, RAW, SAMPLE, has, hash32, readJson, rng, sha256, shuffled, signedUrl, writeJson, type Listing, type Sample } from "../lib/common";
import { conflictIdentities } from "../lib/conflicts";
import { fetchEntry, type ZipEntry } from "../lib/remote-zip";
import { HOLDOUT_SAMPLE } from "./lib/paths";

const SAMPLING = {
  seed: 20261225,
  source: "reserve_identities of .data/reid/work/sample.json (never sampled by the first evaluation)",
  ownerRangeFrom: "0286",
  unknownOnly: 36,
  maxFilesPerCandidate: 24,
  filesPerUnknown: 1,
  eligible: "files directly inside an identity folder with extension .jpg/.jpeg/.png",
} as const;

const listing = readJson<Listing>(LISTING);
const first = readJson<Sample>(SAMPLE);
const usedBefore = new Set(first.identities.map((i) => i.id));
const byId = new Map<string, ZipEntry[]>();
for (const e of listing.entries) {
  const parts = e.name.split("/");
  if (parts.length !== 3 || !/\.(jpe?g|png)$/i.test(parts[2])) continue;
  byId.set(parts[1], [...(byId.get(parts[1]) ?? []), e]);
}
const conflicts = conflictIdentities(listing);
const reserve = [...first.reserve_identities].sort();
for (const id of reserve) if (usedBefore.has(id)) throw new Error(`${id} was already sampled`);
const usable = reserve.filter((id) => !conflicts.has(id));
const owner = usable.filter((id) => id >= SAMPLING.ownerRangeFrom);
const rest = shuffled(usable.filter((id) => id < SAMPLING.ownerRangeFrom), rng(SAMPLING.seed));
const unknown = rest.slice(0, SAMPLING.unknownOnly).sort();
const candidates = [...owner, ...rest.slice(SAMPLING.unknownOnly)].sort();

interface HFile { name: string; file: string; bytes: number; crc32: number; sha256?: string }
interface HIdentity { id: string; partition: "holdout"; role: "candidate" | "unknown"; available: number; files: HFile[] }
const identities: HIdentity[] = [];
const pick = (id: string, take: number): HFile[] => {
  const all = [...byId.get(id)!].sort((a, b) => a.name.localeCompare(b.name));
  return shuffled(all, rng(SAMPLING.seed ^ hash32(id))).slice(0, take).sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ name: e.name, file: e.name.split("/").pop()!, bytes: e.size, crc32: e.crc32 }));
};
for (const id of candidates) identities.push({ id, partition: "holdout", role: "candidate", available: byId.get(id)!.length, files: pick(id, SAMPLING.maxFilesPerCandidate) });
for (const id of unknown) identities.push({ id, partition: "holdout", role: "unknown", available: byId.get(id)!.length, files: pick(id, SAMPLING.filesPerUnknown) });

const totalBytes = identities.reduce((s, i) => s + i.files.reduce((t, f) => t + f.bytes, 0), 0);
const totalFiles = identities.reduce((s, i) => s + i.files.length, 0);
console.log(`[holdout] reserve ${reserve.length}, label conflicts excluded ${reserve.length - usable.length}, candidates ${candidates.length} (owner range ${owner.length}), unknown-only ${unknown.length}; ${totalFiles} files, ${(totalBytes / 2 ** 30).toFixed(2)} GiB`);
if (totalBytes > 2 * 2 ** 30) throw new Error("holdout download exceeds the 2 GiB cap");

const entryOf = new Map(listing.entries.map((e) => [e.name, e]));
const jobs = identities.flatMap((i) => i.files.map((f) => ({ i, f })));
let url = await signedUrl(), urlAt = Date.now(), done = 0, fetched = 0;
async function worker() {
  for (;;) {
    const job = jobs.pop();
    if (!job) return;
    const dest = path.join(RAW, "images", job.i.id, job.f.file);
    let buf: Buffer;
    if (has(dest)) buf = readFileSync(dest);
    else {
      if (Date.now() - urlAt > 4 * 60_000) { urlAt = Date.now(); url = await signedUrl(); }
      buf = await fetchEntry(url, entryOf.get(job.f.name)!);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, buf);
      fetched++;
    }
    if ((crc32(buf) >>> 0) !== job.f.crc32 || buf.length !== job.f.bytes) throw new Error(`checksum mismatch for ${job.f.name}`);
    job.f.sha256 = sha256(buf);
    if (++done % 100 === 0) console.log(`[holdout] ${done}/${totalFiles} verified (${fetched} fetched this run)`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
writeJson(HOLDOUT_SAMPLE, { sampling: SAMPLING, drawn_at: new Date().toISOString(), reserve_identities: reserve.length, excluded_label_conflicts: reserve.filter((id) => conflicts.has(id)), identities });
console.log(`[holdout] done: ${done} files verified against the archive CRC-32, ${fetched} fetched this run, ${(totalBytes / 2 ** 30).toFixed(2)} GiB`);
