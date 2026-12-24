# Build record: what existed, what was built, and why

## Existing work at the start

Nothing. The build started on 23 December 2026 (Singapore time) in an empty folder: no repository, no code, no designs, no data, no accounts. The only input was the written build brief. Everything in this repository was created during the event; the git history (`git log`) is the record.

Third-party work used, none of it modified in the repository unless stated:

- Open-source packages listed in `package.json` (Next.js, React, Tailwind CSS, pg, sharp, zod, @huggingface/transformers, embedded-postgres, lucide-react, Vitest, Playwright, axe-core).
- Four pre-trained open models, downloaded unmodified (see `docs/evidence/asset-attribution.md`).
- 79 photographs from Wikimedia Commons under CC0 / public domain / CC BY / CC BY-SA, resized only (`assets/cats/ATTRIBUTION.md`).

## Environment found

Windows 11 laptop, 12 logical cores, 16 GB RAM (about 0.5 GB free during most of the build — this dominates every latency figure in the evidence). Node 24, npm 11, Python 3.14, git. **Not available:** Docker, the Supabase CLI, `psql`, a GPU runtime, any AI provider API key, a mail provider.

## Decisions and the reasons for them

| Decision | Why | Cost |
|---|---|---|
| PostgreSQL run locally by `embedded-postgres`, with real roles and row-level security, instead of Supabase | No Docker or Supabase CLI. The brief allows equivalents. Policies are written against `app.uid()` so they port to Supabase Auth by changing one function. | No hosted project; Auth and Storage are local implementations (below). |
| Own auth: scrypt password hashes, random session tokens stored hashed, HttpOnly SameSite cookie | Needed something real to hang row-level security on without an external service. | No email verification, no OAuth; recovery mail goes to a local outbox file. |
| Identity passed to the database per transaction (`set_config('app.session_token', …, true)`) and resolved there | The web process never holds a privileged connection, so a missed check in a page cannot leak another neighbourhood's rows. | One extra lookup per transaction. |
| Private disk storage behind authenticated routes, opaque keys | Equivalent of a private bucket with no public URLs. | Single-machine only until `storage.ts` is swapped. |
| Embeddings as `real[]` with an exact dot-product scan in SQL | `pgvector` binaries were not available for the embedded server. A neighbourhood has tens to hundreds of reference photos; exact search is fast enough and has no recall loss. | Will not scale to very large galleries without `pgvector`. |
| All AI on a local worker process (CPU, ONNX via transformers.js) | No API key, and the brief forbids sending confidential records to external models without informed permission. Local inference removes the question for every feature. | Slow on this laptop: seconds for images and speech, tens of seconds for the language model. |
| DINOv2-small image encoder on a detector crop | Tested against a colour-histogram baseline and against the whole frame; the crop was best (see the evaluation). | Detection adds seconds per photo and sometimes misses the cat (override provided). |
| Smart log: deterministic rules first, language model as a second opinion that can only *add unticked suggestions* | The rules are instant, testable and handle negation; a 0.5B model is too slow and too unreliable to be the parser. The cross-check means a model error cannot become a log. | The rules are English-only and were written by the developer. |
| Summary: model returns an *order of keys*, text comes from the status engine | Makes it structurally impossible for the model to introduce a cat, a reason or a number. | The model adds little beyond ordering; that is the point. |
| Lexical grounding check for bio, caption, summary lead and report helper | Cheap, explainable, and fails closed: any word not supported by the supplied facts rejects the draft. | Catches added words, not every change of meaning. Rejects many valid drafts from the small model (rates in the evaluation). |
| Polling `/api/revision` every 3 s instead of websockets | Works through any proxy, trivially correct with row-level security, meets the 5-second requirement. | A request per open screen every 3 s. |
| One flag hides a photo until a moderator reviews it | Errs on the side of the person or place in the photo. | Can be abused to hide photos; flags are attributed and audited for moderators. |
| Precise report location hidden even from the reporter unless verified | The brief requires report access **and** verification. Applied literally. | A reporter cannot re-read the exact place they typed; the receipt page explains nothing is lost. |

## Things changed after measuring

1. **Detector thresholds and size.** First evaluation: the detector reported "more than one cat" on 19 of 76 single-cat photos and took a median 18 s. Added overlap suppression and a smaller input size (320 px short side): one false "multiple", median 6.4 s. Details and all three runs are in `model-evaluation.md`.
2. **Match threshold.** At the first floor (0.50) the app suggested a neighbourhood cat for 24 of 35 photos of cats that were *not* in the neighbourhood. Raised to 0.62.
3. **Smart-log rules.** First held-out run: 4 false actions in 30 phrases ("Nobody has fed Ginger…" logged a feed). Fixed negation scope and "ate" handling. The first-run file is kept as the honest baseline, and the post-fix numbers are labelled as no longer held-out.
4. **A permission fault found by the Gate 3 tests.** Submitting a report failed for every user because the metrics table forced row-level security on its own owner. Found by the first run of `tests/db/stage3.test.ts`, fixed in the migration.
5. **Start-up robustness.** The local PostgreSQL launcher gave up after 30 s; after an unclean stop, crash recovery under memory pressure took longer. It now waits up to two minutes.
6. **The language model was taken out of smart log.** Its "second opinion" was measured on 40 phrases: 2 extra action offers and 19 "possible concern" offers, none correct, at a median 9 s each. Switched off by default; the comparison stays in the evaluation. Smart-log drafts are rules only, and the screen says so.
7. **Voice: cat names.** The speech model wrote "Fedmachi" for "Fed Mochi" every time. Voice transcripts are now compared with the neighbourhood's own cat names; a near-miss is replaced and the change is shown to the person.
8. **Bios: over-strict rejections.** First measurement: the model's text survived the grounding check for 1 of 6 cats. Three rejections were the word "coat" or a pronoun, not an invented trait. Field-name words are now allowed, and "she"/"he" are replaced by the cat's name (or allowed when the neighbours' own notes use them) before the check. Re-measured; figures in `model-evaluation.md`.
9. **Captions.** First measurement: 0 of 6 survived. Most rejections were justified (invented sofas and activities). Three neutral posture words were allowed; this was tuned on those same outputs and is marked as such.
10. **Cold start.** After a restart the first voice note and the first Identify failed while models loaded. Image models now load when the worker starts, the speech model starts loading when recording begins, Identify's time limit went from 20 s to 40 s, and "still starting up — try once more" replaces a generic failure.
11. **Things the browser tests and the in-role review found** (search/filter race, stale like counts, blank portrait after a photo was hidden, filters off-screen on phones, skip link not moving focus, "on-device" wording that was untrue, no explanation of AI use, a seeded report with inconsistent times): listed with fixes in `review.md`.
12. **The database launcher could hang forever.** When the test runner force-stopped its server on Windows, a leftover worker process kept the port open without answering, and the next start waited on it with no timeout. The launcher now recognises a dead main process, stops only that process's children, and uses a connection timeout.

## What could not be done here

- Read the hackathon's rules pages: the site returned HTTP 403 (bot protection) and that was not worked around. Rules, deadlines and judging criteria are therefore **unverified** — check them before submitting.
- Deploy anywhere, send email, test on a physical phone, or build the Docker image.
- Test with real caretakers.
