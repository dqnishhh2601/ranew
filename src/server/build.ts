// Which code is running. The preview check reads this through /api/health so that "the latest build" is something
// measured, not assumed. Nothing here is secret: a short commit id, whether files differ from it, and the public switches.
import { execFileSync } from "node:child_process";
import { features } from "./features";

let cached: { commit: string; dirty: boolean | null } | null = null;

function git(args: string[]): string | null {
  try { return execFileSync("git", args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "ignore"], timeout: 4000 }).toString().trim(); } catch { return null; }
}

export function buildInfo() {
  if (!cached) {
    // A packaged release sets RANEW_BUILD; a checkout answers from git; otherwise say so rather than guess.
    const fromEnv = process.env.RANEW_BUILD?.trim();
    if (fromEnv) cached = { commit: fromEnv.slice(0, 40), dirty: null };
    else {
      const commit = git(["rev-parse", "--short", "HEAD"]);
      const status = commit ? git(["status", "--porcelain"]) : null;
      cached = { commit: commit ?? "unknown", dirty: status === null ? null : status.length > 0 };
    }
  }
  const f = features();
  return {
    commit: cached.commit,
    uncommittedChanges: cached.dirty,
    mode: process.env.NODE_ENV === "production" ? "production" : "development",
    game: f.fieldbook ? "on" : "off",
    guestDemo: f.guestDemo,
    recognition: f.recognition,
    writingHelp: f.writingHelp,
  };
}
