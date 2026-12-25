// Paths for the second evaluation round (eval/reid/v2). Everything per-photograph stays under .data/reid (git-ignored).
import path from "node:path";
import { DATA, ROOT, WORK } from "../../lib/common";

export const V2 = path.join(ROOT, "eval", "reid", "v2");
export const V2WORK = path.join(WORK, "v2");
export const V2EVID = path.join(ROOT, "docs", "evidence", "reid-v2");
export const HOLDOUT_SAMPLE = path.join(V2WORK, "holdout-sample.json");
export const HOLDOUT_AUDIT = path.join(V2WORK, "holdout-audit.json");
export const HOLDOUT_MANIFEST = path.join(V2, "manifests", "manifest.holdout.json");
export const HOLDOUT_LOCK = path.join(V2, "holdout-lock.json");
export const HOLDOUT_SESSIONS = path.join(V2, "sessions.holdout.json");
export const FROZEN_V2 = path.join(V2, "frozen-v2.json");
export const SHEETS = path.join(DATA, "sheets-holdout");
