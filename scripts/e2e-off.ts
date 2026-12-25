// npm run test:e2e:off — the browser checks that need a server started with a feature switched off. Two passes,
// each with its own production server on port 3101 and its own freshly seeded database (needs `npm run build`):
//
//   1. FIELDBOOK=0   the game is off for everyone. The entry, Home, core-care and community tests run again and
//                    must pass without it, and e2e/09 checks that no card, tray, invitation or request screen is left.
//   2. GUEST_SCAN=0  a guest cannot upload a photo, the screen says so, and the prepared samples still run (e2e/11).
//
// Chromium only. The ordinary suite never sees these switches, and the final preview must be started without them.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "./lib/env";

const cli = path.join(ROOT, "node_modules", "@playwright", "test", "cli.js");
const PASSES = [
  { name: "game off (FIELDBOOK=0)", env: { FIELDBOOK: "0" }, out: "e2e-off-results.json",
    files: ["e2e/00-entry-home.spec.ts", "e2e/01-core.spec.ts", "e2e/03-community.spec.ts", "e2e/09-game-off.spec.ts", "e2e/12-guest-reports.spec.ts"] },
  { name: "guest uploads off (GUEST_SCAN=0)", env: { GUEST_SCAN: "0" }, out: "e2e-scan-off-results.json", files: ["e2e/11-guest-scan-off.spec.ts"] },
];
let failed = 0;
for (const pass of PASSES) {
  console.log(`\n── ${pass.name}`);
  const r = spawnSync(process.execPath, [cli, "test", ...pass.files, "--project=chromium"], {
    cwd: ROOT, stdio: "inherit",
    env: { ...process.env, ...pass.env, E2E_PORT: "3101", E2E_REUSE: "0", E2E_RESULTS: path.join(".data", pass.out) },
  });
  if (r.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
