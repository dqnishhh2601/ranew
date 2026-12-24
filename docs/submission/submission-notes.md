# Submission notes (draft — nothing has been submitted)

Nothing in this folder has been posted anywhere. No Devpost entry, repository, video or deployment was created on anyone's behalf. Check every statement here against the hackathon's own rules before using it: those pages could not be read during the build.

## Suggested short description

> Ranew helps neighbours look after community cats together. Log a feed in a few taps and everyone's Today screen updates; say "Fed Mochi half a can, she's limping" and get an editable draft with the limp offered as a follow-up; photograph a cat and get *possible* matches, never a verdict. Exact locations are limited to verified caretakers and concerns go privately to moderators. Every AI feature runs on local open models, proposes rather than decides, and has a labelled fallback.

## What existed before the event vs. what was built during it

| | Before the event | During the event |
|---|---|---|
| Code, schema, tests, docs | Nothing | Everything in this repository (see `git log`) |
| Design | Nothing | Visual system, all screens |
| Data | Nothing | Fictional seed data; annotated smart-log phrases; evaluation manifest |
| Models | Pre-trained open models published by others | Downloaded unmodified; no training or fine-tuning was done |
| Photos | Published by others on Wikimedia Commons under free licences | Selected, resized, attributed |
| Libraries | Open-source packages by others | Used as dependencies |

## Built with

Next.js 16, React 19, TypeScript, Tailwind CSS 4, PostgreSQL 18 (row-level security), sharp, transformers.js with ONNX Runtime (DINOv2-small, YOLOS-tiny, Whisper base.en, Qwen2.5-0.5B-Instruct), Vitest, Playwright, axe-core.

## How AI was used

*In the product:* four local models, described in the README and measured in `docs/evidence/model-evaluation.md`.

*In making it:* the code, tests, documentation and these notes were written with an AI coding assistant (Claude) working from the team's written brief. If the rules ask for disclosure of AI assistance, this is the disclosure.

## Claims you can make, and claims you cannot

| You can say | Evidence |
|---|---|
| It works end to end on a laptop with real local models. | `docs/evidence/test-results.md` |
| Permissions are enforced in the database and tested with five different roles. | `tests/db/`, `docs/evidence/access-matrix.md` |
| Uploaded photos have GPS and other metadata removed. | `tests/unit/images.test.ts` |
| No neighbour data is sent to an outside AI service. | Architecture: the worker is local; there is no AI API key anywhere. |
| On our small test set the photo matcher ranked the right cat first far more often than a colour baseline. | `docs/evidence/model-evaluation.md` — quote the numbers *with* the caveats. |

| Do not say | Why |
|---|---|
| "It identifies cats." | It suggests candidates. Lookalikes fool it. |
| "X% accurate." (without the set size and caveats) | 79 photos, thresholds tuned on the same set. |
| "Used by / tested with caretakers", any testimonial, any impact number | None exists. |
| "Live at …" | Not deployed. |
| "Works on iPhone and Android" | Emulated only. Say "tested in Chromium and WebKit with phone-sized viewports". |
| "Built on Supabase" | It isn't. See the README section on differences. |

## Before submitting — for a person to do

- [ ] Read the rules: eligibility, team size, deadline, required links, video length, licence requirements.
- [ ] Decide on a code licence and add it.
- [ ] Create the repository yourselves and review what is being pushed (`.env.local`, `.env.admin.local`, `.data/` and `.models/` are git-ignored; run `npm run scan:bundle`).
- [ ] Record the video using `docs/submission/video-checklist.md`.
- [ ] If you deploy, open the URL yourselves before claiming it, and set `DEMO_MODE` deliberately.
