import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.E2E_PORT ?? "3100";
const voice = "tests/fixtures/voice-fed-mochi.wav";

// Browser tests run against a production build with an isolated, freshly seeded database (scripts/e2e-server.ts).
// The suite is stateful and ordered, so it runs serially. WebKit runs the state-tolerant subset tagged @webkit,
// after the Chromium project (so `npx playwright test` runs both, in that order, against one seeded database).
export default defineConfig({
  testDir: "e2e",
  // the switched-off checks only make sense against a server started with that switch off (`npm run test:e2e:off`)
  testIgnore: [...(process.env.FIELDBOOK === "0" ? [] : ["**/09-game-off.spec.ts"]), ...(process.env.GUEST_SCAN === "0" ? [] : ["**/11-guest-scan-off.spec.ts"])],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  maxFailures: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // the raw report embeds machine paths, so it stays in .data; `npm run e2e:summary` writes the evidence file
  reporter: [["list"], ["json", { outputFile: process.env.E2E_RESULTS ?? ".data/e2e-results.json" }]],
  outputDir: ".data/e2e-output",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure", screenshot: "only-on-failure", locale: "en-SG", timezoneId: "Asia/Singapore" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Pixel 7"],
        launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${process.cwd()}/${voice}%noloop`] },
      },
    },
    { name: "webkit", use: { ...devices["iPhone 14"] }, grep: /@webkit/, dependencies: ["chromium"] },
  ],
  webServer: {
    command: "npx tsx scripts/e2e-server.ts",
    url: `http://127.0.0.1:${PORT}/api/health`,
    timeout: 900_000,
    reuseExistingServer: process.env.E2E_REUSE === "1",
    stdout: "pipe",
    stderr: "pipe",
  },
});
