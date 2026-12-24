// Step 1 — read the archive's file listing (ZIP central directory) without downloading the archive.
//   npx tsx eval/reid/01-listing.ts [--force]
// Output: .data/reid/raw/catindividualimages/listing.json  (names, sizes, CRC-32 and archive timestamps only)
import { DATASET, LISTING, has, readJson, signedUrl, writeJson, type Listing } from "./lib/common";
import { readCentralDirectory } from "./lib/remote-zip";

if (has(LISTING) && !process.argv.includes("--force")) {
  const l = readJson<Listing>(LISTING);
  console.log(`[listing] already present: ${l.entries.length} entries, ${(l.archive_bytes / 2 ** 30).toFixed(2)} GiB archive`);
} else {
  const { archiveBytes, entries } = await readCentralDirectory(await signedUrl());
  writeJson(LISTING, { source: DATASET.page, kaggle_ref: DATASET.kaggleRef, fetched_at: new Date().toISOString(), archive_bytes: archiveBytes, entries } satisfies Listing, 0);
  console.log(`[listing] ${entries.length} entries, ${(archiveBytes / 2 ** 30).toFixed(2)} GiB archive`);
}
