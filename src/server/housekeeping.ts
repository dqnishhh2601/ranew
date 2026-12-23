// Periodic cleanup: expired temporary uploads, removed photos, abandoned evidence drafts and any storage
// object the database no longer knows about. Runs at most once every few minutes, piggy-backing on requests.
import { withAuth } from "./db";
import { deleteObject, listObjects } from "./storage";

let last = 0;
let running = false;

export async function sweep(): Promise<{ purged: number; orphans: number }> {
  const purged = await withAuth((tx) => tx.rows<{ object_key: string }>("select object_key from auth.purge_expired()"));
  for (const r of purged) await deleteObject(r.object_key);
  const known = new Set((await withAuth((tx) => tx.rows<{ object_key: string }>("select object_key from auth.known_object_keys()"))).map((r) => r.object_key));
  let orphans = 0;
  // only objects older than 15 minutes: a fresh upload may not have its row committed yet
  for (const o of await listObjects()) {
    if (!known.has(o.key) && o.ageMs > 15 * 60_000) {
      await deleteObject(o.key);
      orphans++;
    }
  }
  return { purged: purged.length, orphans };
}

export function maybeSweep(everyMs = 5 * 60_000): void {
  if (running || Date.now() - last < everyMs) return;
  running = true;
  last = Date.now();
  void sweep().catch(() => {}).finally(() => { running = false; });
}
