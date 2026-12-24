# Accessibility: what was checked, what was found, what was not checked

Target: WCAG 2.2 AA. This page separates **automated checks that ran**, **manual checks that were done** and
**checks that were not done**. Automated tools find only a subset of accessibility problems; passing them is
not a claim of conformance.

## Automated checks (run by `npm run test:e2e`, file `e2e/04-quality.spec.ts`)

| Check | Scope | Result in the final run |
|---|---|---|
| axe-core, rule tags `wcag2a wcag2aa wcag21a wcag21aa wcag22aa` | 19 screens: sign-in, sign-up, Today, Cats, cat profile, log care, smart log, Identify, Add, Photos, share photo, report, Me, my reports, verification, moderation, merge, bio, new cat (signed in as the moderator, so moderator-only controls are included) | see [test-results.md](test-results.md) |
| Touch target and form text size | Every visible button, nav link, select, input, textarea and summary on the same 17 signed-in screens: at least 47.5 px tall and 44 px wide (checkboxes and radios are measured by their label row), form text at least 16 px | see test-results.md |
| Reflow | The same screens at 320, 390, 430, 768 and 1280 px wide: the page must not scroll sideways and no element inside `main` may sit outside the viewport | see test-results.md |
| Keyboard | Chromium: the first Tab lands on a visible "Skip to content" link and Enter moves focus to the main region. WebKit: the link is first in the document, shows a focus ring when focused and Enter moves focus to main — but it is focused by the test directly, not by Tab (Safari skips links on Tab by default, and the test build ignored the modifier that includes them) | see test-results.md |
| Reduced motion | With `prefers-reduced-motion: reduce`, transitions and animations are effectively off (Chromium and WebKit) | see test-results.md |

### What the automated checks found during the build, and the fix

| Found | Fix |
|---|---|
| Status filter chips on Cats (and the report filters on Moderation) ran off the right edge in a sideways-scrolling row at 320–430 px, so the last filters were hidden with no visible cue | Both rows now wrap onto a second line |
| "Skip to content" did not move keyboard focus (the main region was not focusable) | `main` takes focus (`tabindex="-1"`), so the next Tab continues from the content |
| The check itself was photographing loading skeletons on a busy machine, which would have hidden real problems | The check now waits for the real screen before scanning or measuring |

## Design decisions that are verifiable in the code

- Status is never colour alone: every status chip has an icon and a text label ("OK", "Needs care", "Not seen").
- One `h1` per screen; lists are lists; the bottom bar is a labelled `nav` with `aria-current` on the active item.
- Form fields have visible labels; errors are tied to their field and announced (`role="alert"`); live updates such
  as "Recording… 5s" use `aria-live="polite"`.
- Focus is visible on every interactive element (a 3 px outline with offset, not removed anywhere).
- Text can be selected and zoomed: the viewport does not disable scaling.
- Drafts stay in memory when a session ends mid-form, so a slow typist is not punished for a timeout.

## Manual checks that were done

- Screens were looked at, as screenshots, at 320, 390, 430, 768 and 1280 px (see `screenshots/`), for clipped
  text, overlapping controls and the bottom bar covering content.
- Keyboard-only use was exercised by the browser tests only (skip link and focus), not by a full manual pass.

## Not checked — treat as open

- **No screen reader was used.** Nothing here was tested with NVDA, JAWS, VoiceOver or TalkBack. Names and roles
  were inspected through the accessibility tree that the test tool exposes, which is not the same thing.
- **No real phone.** Everything ran in desktop browser engines emulating phones (Chromium as a Pixel 7, WebKit as an
  iPhone 14). Real Safari on iOS, on-screen keyboards, and system font scaling were not tested.
- **No test with disabled people or with older caretakers**, who are a likely audience.
- Browser zoom at 200 % and 400 % was not tested separately; the 320 px layout check approximates 400 % zoom on a
  1280 px screen but is not the same.
- Colour contrast was checked by axe only (text against its computed background). Text over photos and the
  focus ring against every background were not measured by hand.
- Voice entry has a typed alternative on the same screen; photo entry (Identify) has no non-visual alternative
  beyond picking the cat from the list by name.
