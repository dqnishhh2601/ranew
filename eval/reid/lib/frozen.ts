// The frozen configuration (eval/reid/frozen.json) and the guard that keeps the final set closed until it exists.
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT, has, readJson, sha256 } from "./common";
import { FROZEN } from "./manifest";
import type { Variant } from "./metrics";
import { loadTransform, type Post, type Transform } from "./transform";

/** One complete, scoreable configuration: what is embedded, how the gallery is built and how suggestions are decided. */
export interface FrozenConfig {
  model: {
    encoder: string; repo: string; dtype: string; file: string; file_sha256: string; feature: string; pooling: string;
    post_processing: { post: Post; description: string; file: string | null; file_sha256: string | null; dims_out: number };
    version_tag: string;
  };
  preprocessing: { sanitise: string; view: "crop" | "full"; crop: string; encoder_input: string };
  gallery: { references_per_identity_cap: number; admission_order: string; aggregation: string; similarity: string };
  ranking: { floor: number; strong: number; margin: number; maxCandidates: number; rule: string };
}
export interface Frozen extends FrozenConfig {
  frozen_at: string;
  status: string;
  detector: { repo: string; file: string; file_sha256: string };
  quality_gates: { known_top3_after_abstention_min: number; unknown_false_suggestion_rate_max: number; accepted_top1_precision_min: number; known_coverage_min: number; definitions: Record<string, string> };
  selection: Record<string, unknown>;
  /** A second configuration frozen at the same moment and scored in the same single final run. The gate verdict is the primary's. */
  secondary: (FrozenConfig & { label: string; why: string }) | null;
  final_manifest: { path: string; sha256: string };
  dev_manifest: { path: string; sha256: string };
}

export const fileSha = (file: string) => sha256(readFileSync(file));

/** Throws unless frozen.json exists and names exactly this final manifest. */
export function assertFrozenFor(finalManifest: string): Frozen {
  if (!has(FROZEN)) throw new Error("The final set is closed: eval/reid/frozen.json does not exist yet. Run 09-freeze.ts first.");
  const frozen = readJson<Frozen>(FROZEN);
  const actual = fileSha(finalManifest);
  if (frozen.final_manifest.sha256 !== actual) throw new Error(`The final manifest (sha256 ${actual}) is not the one frozen (${frozen.final_manifest.sha256}).`);
  return frozen;
}

export const variantOf = (c: FrozenConfig): Variant => ({ encoder: c.model.encoder, view: c.preprocessing.view, feature: c.model.feature, post: c.model.post_processing.post });
/** The frozen transform of a configuration, checked against its recorded sha256. Null when the raw vector is used. */
export function frozenTransform(c: FrozenConfig): Transform | null {
  const pp = c.model.post_processing;
  if (pp.post === "none" || !pp.file) return null;
  const file = path.join(ROOT, pp.file);
  if (fileSha(file) !== pp.file_sha256) throw new Error(`${pp.file} is not the transform that was frozen`);
  return loadTransform(file);
}
