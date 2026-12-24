// Identity-label conflicts in the source archive.
// The archive lists a CRC-32 and byte size for every file, so byte-identical photographs can be found across ALL
// 509 identity folders without downloading them. Two folders that share a photograph cannot both be trusted as
// different cats (duplicated folder, or one cat filed under two numbers), so every identity in such a group is
// excluded from every role: it is never enrolled, never used as a distractor and never used as an unknown cat.
import type { Listing } from "./common";

const IMAGE = /\.(jpe?g|png|heic)$/i;

export interface ConflictReport { groups: { identities: string[]; sharedFiles: number }[]; withinIdentityCopyGroups: number }

export function conflictReport(listing: Listing): ConflictReport {
  const bySig = new Map<string, string[]>();
  for (const e of listing.entries) {
    if (!IMAGE.test(e.name) || e.size === 0) continue;
    const sig = `${e.crc32}:${e.size}`;
    bySig.set(sig, [...(bySig.get(sig) ?? []), e.name.split("/")[1]]);
  }
  const parent = new Map<string, string>();
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const pairShared = new Map<string, number>();
  let within = 0;
  for (const ids of bySig.values()) {
    if (ids.length < 2) continue;
    const uniq = [...new Set(ids)].sort();
    if (uniq.length === 1) { within++; continue; }
    for (const id of uniq.slice(1)) parent.set(find(id), find(uniq[0]));
    for (const id of uniq) pairShared.set(id, (pairShared.get(id) ?? 0) + 1);
  }
  const groups = new Map<string, string[]>();
  for (const id of pairShared.keys()) groups.set(find(id), [...(groups.get(find(id)) ?? []), id]);
  return {
    groups: [...groups.values()].map((g) => ({ identities: g.sort(), sharedFiles: Math.max(...g.map((id) => pairShared.get(id)!)) })).sort((a, b) => a.identities[0].localeCompare(b.identities[0])),
    withinIdentityCopyGroups: within,
  };
}

export const conflictIdentities = (listing: Listing): Set<string> => new Set(conflictReport(listing).groups.flatMap((g) => g.identities));
