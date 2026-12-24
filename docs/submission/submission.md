# Submission text (draft — not submitted anywhere)

Nothing here has been posted. No hackathon entry, public repository, video or deployment has been created. The hackathon's rules pages could not be read during the build, so check every field against them.

## Project title

**Ranew** — neighbours caring for community cats, together

## Track

AI for Social Good

## Short pitch

Ranew is a shared field guide for a neighbourhood's community cats. Log a feed in a few taps and every neighbour's Today screen updates; say "Fed Mochi half a can, she's limping" and get an editable draft with the limp offered as a follow-up; photograph a cat and get *possible* matches, never a verdict. Exact locations stay with verified caretakers and concerns go privately to moderators. The AI (photo matching, speech-to-text, a small language model for wording) runs as open models on Ranew's own server, proposes rather than decides, has a labelled fallback — and was removed from the one place where measuring showed it made things worse.

## Problem

Free-roaming community cats are looked after by a few residents who rarely see each other. Coordination lives in memory and chat scroll, so nobody can tell at a glance whether a cat has been fed today, when she was last seen, or whether someone is already checking on a limp. Serious worries end up in a group chat — public, emotional and easy to get wrong — and exact feeding spots, shared too widely, can put cats at risk. *(These are the team's working assumptions. They have not been validated with caretakers.)*

## Audience

- **Caretakers and feeders** in one housing estate or street: the everyday care loop.
- **New neighbours** who want to help without being handed sensitive details on day one.
- **Volunteer moderators** (for example from a community cat welfare group) who verify caretakers and handle private concerns.

## Technical approach

- Next.js 16 (App Router, server components and server actions), strict TypeScript, Tailwind CSS 4.
- PostgreSQL with row-level security as the security boundary: the web process connects as a least-privilege role; identity, neighbourhood and timestamps are stamped by triggers; privileged changes are SQL functions with their own checks and audit rows. Exact locations, report locations, embeddings and moderator notes live in separate restricted tables.
- Private file storage behind authenticated routes; every upload is decoded, validated, re-encoded and stripped of EXIF/GPS/XMP.
- A local inference worker (CPU, ONNX via transformers.js) reachable only from the server.
- Tests at three levels: unit, database (real PostgreSQL, ordinary user credentials, five roles), and browser (Playwright on Chromium and WebKit against a production build with the real models), plus axe accessibility scans.
- Differences from the suggested Supabase stack, and why, are in the README.

## Actual AI contribution

What each model really does in the build, and what was measured. Small sets, one laptop, exploratory — the full
tables and caveats are in `docs/evidence/model-evaluation.md`.

| Feature | Model (open weights, run on Ranew's own server) | What it does | Measured | Not allowed to |
|---|---|---|---|---|
| Identify | YOLOS-tiny detector → DINOv2-small embeddings | Finds the cat in the photo, compares it with the neighbourhood's confirmed photos, returns up to three possible matches | Right cat first for 19 of 19 unseen photos of six demo cats (colour baseline: 6). A cat from outside the neighbourhood still got a suggestion in 7 of 35 cases. Median 6.4 s per photo | Decide which cat it is; save or link anything |
| Voice notes | Whisper base.en | Turns speech into text in an editable box | One synthetic recording: 2 of 8 words wrong ("Fed Mochi" heard as "Fedmachi"). The app now snaps near-misses onto the neighbourhood's cat names and says what it changed | Save a log |
| Bio, report wording, photo captions | Qwen2.5-0.5B-Instruct | Rephrases facts already in the record | See `model-evaluation.md`: the person sees the model's text roughly half the time for bios and report wording, less for captions; otherwise a labelled plain version | Add any word not supported by those facts — such drafts are discarded |
| Daily summary | Qwen2.5-0.5B-Instruct | May reorder the status engine's own list | Not separately measured; which path ran is recorded in the browser test | Introduce a cat, reason or number the engine did not produce |

**Where AI was tried and removed.** Smart log ("Fed Mochi half a can, she's limping" → a draft) runs on fixed
rules: 25 of 30 later-written phrases exactly right, 1 false action. A language-model "second opinion" was built
and measured on 40 phrases: it added 2 action offers and 19 "possible concern" offers, **none correct**, and took
a median 9 seconds. It is switched off. The smart-log draft is therefore **not** an AI result; only the voice
transcription in that flow is.

The status engine (who needs attention and why) is fixed rules, not AI, by design.

No model was trained or fine-tuned. No request leaves the server Ranew runs on. No model can write to the database.

## Impact evidence

**There is none yet, and none is claimed.** Ranew has no users. What exists:

- *Measured:* test results and model evaluations on fictional data and licensed photographs (`docs/evidence/`).
- *Simulated:* the demo neighbourhood, its people, cats, logs and reports.
- *Hypotheses:* that a shared record reduces missed and duplicated care, and that private reporting reduces public accusation. The plan to test them, with denominators and observation windows, is in `docs/impact-plan.md`.

## Existing work versus work done during the event

| | Before the event | During the event |
|---|---|---|
| Code, schema, tests, documentation | Nothing | Everything in this repository (see `git log`) |
| Design | Nothing | Visual system and all screens |
| Data | Nothing | Fictional seed data; annotated smart-log phrases; evaluation manifest |
| Models | Pre-trained open models published by others | Downloaded unmodified and integrated |
| Photos | Published by others on Wikimedia Commons under free licences | Selected, resized, attributed |
| Libraries | Open-source packages by others | Used as dependencies |

*AI assistance in making it:* the code, tests and documents were written with an AI coding assistant (Claude) working from the team's written brief.

## Team

| Name | Role | Contact |
|---|---|---|
| *[team member]* | *[role]* | *[to be added by the team]* |
| *[team member]* | *[role]* | *[to be added by the team]* |

## Links

| | |
|---|---|
| Repository | *[not created — the team publishes it after review]* |
| Video | *[not recorded — see `video-checklist.md`]* |
| Live demo | *None. The app runs locally; see the README.* |

## Built with

Next.js, React, TypeScript, Tailwind CSS, PostgreSQL, sharp, transformers.js / ONNX Runtime, DINOv2, YOLOS, Whisper, Qwen2.5, Vitest, Playwright, axe-core.

## Before submitting — for a person to do

- [ ] Read the rules: eligibility, team size, deadline, required links, video length, licence requirements, AI-assistance disclosure.
- [ ] Fill in the team table and choose a code licence.
- [ ] Create the repository yourselves and review what is pushed (`.env.local`, `.env.admin.local`, `.data/` and `.models/` are git-ignored; run `npm run scan:bundle` after a build).
- [ ] Record the video with `video-checklist.md`, the spoken script in `video-script.md` and the click-by-click sequence in `docs/demo-sequence.md`.
- [ ] If you deploy, open the URL yourselves before claiming it.

## Claims to avoid

| Do not say | Why |
|---|---|
| "It identifies cats." | It suggests candidates; lookalikes fool it. |
| "X% accurate" without the set size and caveats | A few dozen photos, thresholds tuned on the same set. |
| "Used by / tested with caretakers", any testimonial, any impact number | None exists. |
| "Live at …" | Not deployed. |
| "Works on iPhone and Android" | Emulated only: Chromium and WebKit with phone-sized viewports. |
| "Built on Supabase" | It is not. |
