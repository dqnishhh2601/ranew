// Step 2 — choose identities and files with a fixed seed, then download only those files.
//   npx tsx eval/reid/02-ingest.ts
// The identity sample and each identity's partition (development / final) and provisional role
// (enrolled candidate / unknown) are fixed here from the file listing alone, before any image is opened.
// Output: .data/reid/work/sample.json and the photographs under .data/reid/raw/catindividualimages/images/
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";
import { LISTING, RAW, SAMPLE, has, hash32, readJson, rng, sha256, shuffled, signedUrl, writeJson, type Listing, type Sample, type SampleIdentity } from "./lib/common";
import { conflictIdentities } from "./lib/conflicts";
import { fetchEntry, type ZipEntry } from "./lib/remote-zip";

const SAMPLING = {
  seed: 20261224,
  /** Identities per partition that may be enrolled (they need photographs from two or more sessions). */
  enrolledCandidatesPerPartition: 70,
  /** Identities per partition that are only ever used as unknown cats. */
  unknownPerPartition: 100,
  /** Photographs fetched per enrolled candidate (seeded random subset when the folder holds more). */
  maxFilesPerCandidate: 16,
  /** Photographs fetched per unknown-only identity. */
  filesPerUnknown: 1,
  round2: { minIdentity: "0286", perPartition: 20 },
  eligible: "files directly inside an identity folder with extension .jpg/.jpeg/.png (HEIC, video, text and the nested duplicate folder are excluded)",
} as const;

const listing = readJson<Listing>(LISTING);
const byId = new Map<string, ZipEntry[]>();
for (const e of listing.entries) {
  const parts = e.name.split("/");
  if (parts.length !== 3 || !/\.(jpe?g|png)$/i.test(parts[2])) continue;
  byId.set(parts[1], [...(byId.get(parts[1]) ?? []), e]);
}
const ids = shuffled([...byId.keys()].sort(), rng(SAMPLING.seed));
const { enrolledCandidatesPerPartition: C, unknownPerPartition: U } = SAMPLING;
const plan: [SampleIdentity["partition"], SampleIdentity["role"], number][] = [["dev", "candidate", C], ["final", "candidate", C], ["dev", "unknown", U], ["final", "unknown", U]];
const identities: SampleIdentity[] = [];
let at = 0;
for (const [partition, role, n] of plan) {
  for (const id of ids.slice(at, at + n)) {
    const all = [...byId.get(id)!].sort((a, b) => a.name.localeCompare(b.name));
    const take = role === "candidate" ? SAMPLING.maxFilesPerCandidate : SAMPLING.filesPerUnknown;
    const chosen = shuffled(all, rng(SAMPLING.seed ^ hash32(id))).slice(0, take).sort((a, b) => a.name.localeCompare(b.name));
    identities.push({ id, partition, role, available: all.length, files: chosen.map((e) => ({ name: e.name, file: e.name.split("/").pop()!, bytes: e.size, crc32: e.crc32 })) });
  }
  at += n;
}

// Round 2 (added after the session review of round 1, before any model was run): most round-1 candidates turned
// out to be single-visit shelter bursts, which cannot supply an independent query. Multi-setting photo sets occur
// almost only among the owner-photographed identities numbered 0286 and above, so the extension draws further
// candidates from that range of the untouched reserve, in the same seeded order, skipping label-conflict identities.
const conflicts = conflictIdentities(listing);
const pool2 = ids.slice(at).filter((id) => !conflicts.has(id) && id >= SAMPLING.round2.minIdentity);
const round2: [SampleIdentity["partition"], string[]][] = [["dev", pool2.slice(0, SAMPLING.round2.perPartition)], ["final", pool2.slice(SAMPLING.round2.perPartition, 2 * SAMPLING.round2.perPartition)]];
for (const [partition, list] of round2) {
  for (const id of list) {
    const all = [...byId.get(id)!].sort((a, b) => a.name.localeCompare(b.name));
    const chosen = shuffled(all, rng(SAMPLING.seed ^ hash32(id))).slice(0, SAMPLING.maxFilesPerCandidate).sort((a, b) => a.name.localeCompare(b.name));
    identities.push({ id, partition, role: "candidate", round: 2, available: all.length, files: chosen.map((e) => ({ name: e.name, file: e.name.split("/").pop()!, bytes: e.size, crc32: e.crc32 })) });
  }
}
const used = new Set(identities.map((i) => i.id));
const sample: Sample = { sampling: SAMPLING, identities_in_archive: byId.size, reserve_identities: ids.filter((id) => !used.has(id)).sort(), identities };
const totalBytes = identities.reduce((s, i) => s + i.files.reduce((t, f) => t + f.bytes, 0), 0);
const totalFiles = identities.reduce((s, i) => s + i.files.length, 0);
console.log(`[ingest] ${identities.length} identities, ${totalFiles} files, ${(totalBytes / 2 ** 30).toFixed(2)} GiB to hold locally; ${sample.reserve_identities.length} identities left untouched as a reserve`);
if (totalBytes > 2 * 2 ** 30) throw new Error("sample exceeds the 2 GiB local cap");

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
    if (++done % 100 === 0) console.log(`[ingest] ${done}/${totalFiles} verified (${fetched} fetched this run)`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
writeJson(SAMPLE, sample);
console.log(`[ingest] done: ${done} files verified against the archive CRC-32, ${fetched} fetched this run`);
