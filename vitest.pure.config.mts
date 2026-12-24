// Pure unit tests only: no database, no global setup. Use for code with no I/O, e.g.
//   npx vitest run -c vitest.pure.config.mts tests/unit/oci-preflight.test.ts
// The full suite (`npm test`) still runs every file under tests/unit and tests/db.
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: { include: ["tests/unit/**/*.test.ts"], testTimeout: 30_000 },
});
