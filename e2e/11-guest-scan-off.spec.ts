// Guest uploads switched off (GUEST_SCAN=0). The switch is read when the server starts, so this file only runs against
// a server started with it: `npm run test:e2e:off`. The same rule is tested below the screen in tests/db/guest-scan.test.ts.
import { expect, homeReady, test, waitForApp } from "./helpers";

test("guest scan with GUEST_SCAN=0: uploading is refused and said to be off, and the prepared samples still run", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const page = waitForApp(await context.newPage());
  await page.goto("/sign-in");
  await page.getByTestId("play-as-guest").click();
  await page.waitForURL((u) => u.pathname === "/");
  await homeReady(page);
  await page.goto("/scan");
  await expect(page.getByTestId("scan-upload-off")).toContainText("Scanning your own photo isn't available");
  await expect(page.getByTestId("scan-camera")).toHaveCount(0);
  await expect(page.getByTestId("identify-examples")).toBeVisible(); // prepared samples still run
  await expect(page.getByTestId("scan-manual")).toBeVisible();       // and so does finding the cat yourself
  const r = await page.request.post("/api/identify", { headers: { origin: new URL(page.url()).origin }, multipart: { photo: { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) } } });
  expect(r.status()).toBe(403);
  expect((await r.json()).reason).toBe("guest_scan_off");
  await context.close();
});
