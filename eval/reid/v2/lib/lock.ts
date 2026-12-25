// The guard that keeps the fresh holdout closed. Every v2 script that would run a model on, embed, score or
// summarise holdout photographs calls assertHoldoutOpen() first. It passes only when frozen-v2.json exists and names
// the sha256 of the locked holdout manifest.
import { readFileSync } from "node:fs";
import { has, readJson, sha256 } from "../../lib/common";
import { FROZEN_V2, HOLDOUT_LOCK, HOLDOUT_MANIFEST } from "./paths";

export interface FrozenV2Head { frozen_at: string; holdout_manifest_sha256: string }
export function assertHoldoutOpen(): FrozenV2Head {
  if (!has(FROZEN_V2)) throw new Error("The holdout is closed: eval/reid/v2/frozen-v2.json does not exist yet. Freeze the finalist first (f01-freeze.ts).");
  const frozen = readJson<FrozenV2Head>(FROZEN_V2);
  const lock = readJson<{ manifest_sha256: string }>(HOLDOUT_LOCK);
  const actual = sha256(readFileSync(HOLDOUT_MANIFEST));
  if (actual !== lock.manifest_sha256) throw new Error("The holdout manifest is not the one that was locked.");
  if (frozen.holdout_manifest_sha256 !== actual) throw new Error("frozen-v2.json names a different holdout manifest.");
  return frozen;
}
export type Pool = "dev" | "final" | "holdout";
export const poolArg = (): Pool => {
  const i = process.argv.indexOf("--partition");
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (v !== "dev" && v !== "final" && v !== "holdout") throw new Error("pass --partition dev | final | holdout  (dev and final are the two halves of the development pool)");
  if (v === "holdout") assertHoldoutOpen();
  return v;
};
