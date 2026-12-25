// Button entry versus smart entry on the same four tasks, in the real app.
//
// What this measures: how many taps and typed characters each route needs, starting from Home, until the server
// has saved the log — counted by the script as it performs them. It also notes how long the draft took to come
// back, which is machine time, not human time.
// What it does not measure: how long a person takes, whether they notice a wrong field, or which they prefer.
// No person was timed. The numbers are copied into docs/evidence/model-evaluation.md.
import type { Locator, Page } from "@playwright/test";
import { expect, homeReady, mainNav, selectCat, signIn, test } from "./helpers";

interface Tally { taps: number; chars: number; draftMs: number }

function counting(page: Page) {
  const t: Tally = { taps: 0, chars: 0, draftMs: 0 };
  return {
    t,
    tap: async (target: Locator) => { await target.click(); t.taps++; },
    /** focusing a field is one tap; each character is counted separately */
    type: async (target: Locator, text: string) => { await target.click(); t.taps++; await target.fill(text); t.chars += text.length; },
    /** a native picker: one tap to open, one to choose */
    choose: async (target: Locator, value: string) => { await target.selectOption(value); t.taps += 2; },
    home: async () => { await page.goto("/"); },
  };
}

const nav = (page: Page, href: string) => mainNav(page).locator(`a[href="${href}"]`);
const saved = async (page: Page) => { await expect(page).toHaveURL(/\/cats\/[0-9a-f-]{36}\?saved=/, { timeout: 30_000 }); };

interface Task {
  id: string;
  words: string;
  cat: string;
  buttons: (page: Page, c: ReturnType<typeof counting>) => Promise<void>;
  /** extra taps after the draft appears, before Save */
  afterDraft?: (page: Page, c: ReturnType<typeof counting>) => Promise<void>;
}

// Since the redesign the full log form is reached from the cat's own sheet on the map: choose the cat (its pin, or
// its area's cluster and then the cat), More, "Log water, grooming or a vet visit". The taps are counted as made.
const pickCat = async (page: Page, c: ReturnType<typeof counting>, cat: string) => {
  await homeReady(page);
  c.t.taps += await selectCat(page, cat);
  const sheet = page.getByTestId("cat-sheet");
  await c.tap(sheet.getByRole("button", { name: "More" }));
  await c.tap(sheet.getByRole("link", { name: "Log water, grooming or a vet visit" }));
  await expect(page).toHaveURL(/\/cats\/[0-9a-f-]{36}\/log/);
  await expect(page.getByTestId("save-log")).toBeVisible();
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const TASKS: Task[] = [
  {
    id: "feed", words: "Fed Kaya half a can", cat: "Kaya",
    buttons: async (page, c) => {
      await pickCat(page, c, "Kaya");
      await c.tap(button(page, "Fed"));
      await c.tap(button(page, "½ can"));
    },
  },
  {
    id: "food-left-not-seen", words: "Left food for Oreo but didn't see him", cat: "Oreo",
    buttons: async (page, c) => {
      await pickCat(page, c, "Oreo");
      await c.tap(button(page, "Fed"));
      await c.tap(button(page, "No, didn't see"));
    },
  },
  {
    id: "feed-with-concern", words: "Fed Mochi half a can, she's limping", cat: "Mochi",
    buttons: async (page, c) => {
      await pickCat(page, c, "Mochi");
      await c.tap(button(page, "Fed"));
      await c.tap(button(page, "½ can"));
      await c.tap(page.getByRole("checkbox", { name: "Ask a neighbour to follow up" }));
      await c.choose(page.locator("#fu-cat"), "moving_oddly");
      await c.type(page.locator("#fu-note"), "limping");
    },
    afterDraft: async (page, c) => { await c.tap(page.getByRole("checkbox", { name: "Ask a neighbour to follow up" })); },
  },
  {
    id: "two-actions", words: "Brushed Ginger and gave her water", cat: "Ginger",
    buttons: async (page, c) => {
      await pickCat(page, c, "Ginger");
      await c.tap(button(page, "Groomed"));
      await c.tap(button(page, "Brushed"));
      await c.tap(button(page, "Water"));
    },
  },
];

test("the same four tasks by buttons and by smart entry: taps and typed characters are counted", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, "Chitra");
  const rows: Record<string, unknown>[] = [];
  for (const task of TASKS) {
    // ── buttons ──
    const b = counting(page);
    await b.home();
    await task.buttons(page, b);
    await b.tap(page.getByTestId("save-log"));
    await saved(page);

    // ── smart entry, typed ──
    const s = counting(page);
    await s.home();
    // smart entry names the cat in words, so no cat is chosen first: Collection, the directory, "Log by voice or typing"
    await s.tap(nav(page, "/collection"));
    await s.tap(page.getByTestId("all-cats-link"));
    await s.tap(page.locator('main a[href="/log"]'));
    await s.type(page.locator("#smart-text"), task.words);
    const asked = Date.now();
    await s.tap(page.getByTestId("smart-draft"));
    await expect(page.getByTestId("smart-cat")).toHaveText(task.cat, { timeout: 60_000 });
    s.t.draftMs = Date.now() - asked;
    // when the words did not say whether the cat was seen, the person has to answer before Save is allowed
    let seenAsked = false;
    if (await page.getByTestId("save-log").isDisabled()) {
      seenAsked = true;
      await s.tap(page.getByRole("button", { name: `Yes, I saw ${task.cat}` }));
    }
    await task.afterDraft?.(page, s);
    await s.tap(page.getByTestId("save-log"));
    await saved(page);

    rows.push({ task: task.id, words: task.words, buttons: { taps: b.t.taps, chars: b.t.chars }, smartTyped: { taps: s.t.taps, chars: s.t.chars, draftMs: s.t.draftMs, askedWhetherSeen: seenAsked },
      // by voice the sentence is spoken instead of typed: Speak and Stop replace the tap into the box and the typing
      smartVoiceTaps: s.t.taps + 1 });
  }
  test.info().annotations.push({ type: "entry-comparison", description: JSON.stringify(rows) });
  expect(rows).toHaveLength(TASKS.length);
});
