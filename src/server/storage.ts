// Private object storage. Objects live outside public/ under opaque random keys and are only ever
// served by authenticated route handlers that re-check access in the database on every request.
// Swap this module for S3/Supabase Storage in a hosted deployment; the interface is four functions.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const KEY_RE = /^(p|t|m|e)\/[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/;

function root(): string {
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.STORAGE_DIR ?? ".data/storage");
}

function resolveKey(key: string): string {
  if (!KEY_RE.test(key)) throw new Error("Invalid storage key");
  return path.join(/* turbopackIgnore: true */ root(), ...key.split("/"));
}

export type ObjectKind = "p" | "t" | "m" | "e"; // photo, thumbnail, medium copy, evidence

export function newKey(kind: ObjectKind): string {
  const id = randomUUID();
  return `${kind}/${id.slice(0, 2)}/${id}.jpg`;
}

export async function putObject(key: string, data: Buffer): Promise<void> {
  const file = resolveKey(key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data, { mode: 0o600 });
}

export async function getObject(key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolveKey(key));
  } catch {
    return null;
  }
}

export async function deleteObject(key: string): Promise<void> {
  if (!KEY_RE.test(key)) return;
  await rm(resolveKey(key), { force: true });
}

/** All keys present on disk with their age — used by the orphan sweep. */
export async function listObjects(): Promise<{ key: string; ageMs: number }[]> {
  const out: { key: string; ageMs: number }[] = [];
  for (const kind of ["p", "t", "e"]) {
    let shards: string[] = [];
    try {
      shards = await readdir(path.join(root(), kind));
    } catch {
      continue;
    }
    for (const shard of shards) {
      for (const name of await readdir(path.join(root(), kind, shard))) {
        const s = await stat(path.join(root(), kind, shard, name));
        out.push({ key: `${kind}/${shard}/${name}`, ageMs: Date.now() - s.mtimeMs });
      }
    }
  }
  return out;
}
