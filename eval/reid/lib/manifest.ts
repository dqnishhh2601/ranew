// Split manifest written by 04-split.ts and read by every later step.
import path from "node:path";
import { HERE } from "./common";

export type Partition = "dev" | "final";
export type ItemRole = "reference" | "query" | "unknown_query";
export interface ManifestItem {
  /** Dataset-relative name, "<identity>/<file>". */
  key: string;
  identity: string;
  sha256: string;
  role: ItemRole;
  /** Capture-session number within the identity (1-based). */
  session: number;
  /** References only: position in the fixed order in which references are admitted under a cap (0 = first). */
  order?: number;
}
export interface ManifestIdentity {
  id: string;
  /** enrolled = references and independent queries; distractor = references only (single session); unknown = one query, never in the gallery. */
  kind: "enrolled" | "distractor" | "unknown";
  sessions: number;
  sessionSource: "manual review" | "automatic (single burst)" | "single photograph";
  references: number;
  queries: number;
}
export interface Manifest {
  partition: Partition;
  dataset: string;
  rules: Record<string, unknown>;
  identities: ManifestIdentity[];
  items: ManifestItem[];
}
export const manifestPath = (p: Partition) => path.join(HERE, "manifests", `manifest.${p}.json`);
export const partitionArg = (): Partition => {
  const i = process.argv.indexOf("--partition");
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (v !== "dev" && v !== "final") throw new Error("pass --partition dev or --partition final");
  return v;
};
export const FROZEN = path.join(HERE, "frozen.json");
