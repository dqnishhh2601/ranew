# Unresolved risks and known gaps

Ordered by how much they matter to a real neighbourhood. Nothing here is hidden elsewhere in the documentation.

## Not done at all

| Gap | Consequence | Smallest next step |
|---|---|---|
| **No deployment.** No live URL exists. | Cannot be tried without running it locally. | Pick a host with PostgreSQL and a persistent disk; follow `docs/deployment.md`; build and test the Docker image, which has never been built. |
| **No email delivery.** Recovery links go to `.data/outbox.log`. | A real user who forgets their password cannot recover the account. | Plug a mail provider into the marked spot in `src/server/auth.ts`. |
| **Hackathon rules not read.** The rules site refused automated access (HTTP 403) and that was not bypassed. | Eligibility, deadline, required materials and judging criteria are unverified. | A person reads the rules page and checks `docs/submission/` against it. |
| **Nothing submitted, recorded or published.** | — | By the team, after reviewing everything. |
| **No test on a physical phone.** All mobile checks are browser emulation (Chromium Pixel 7 profile, WebKit iPhone 14 profile). | Camera capture, microphone prompts, the on-screen keyboard, safe-area insets and real touch behaviour are unverified on devices. | Run the demo sequence on one Android phone and one iPhone on the same network (`HOST=0.0.0.0`). |
| **No real users.** | Every usability and impact statement is a hypothesis. | The pilot in `docs/impact-plan.md`. |
| **Supabase Auth / Storage / pgvector not used.** Local equivalents instead. | A reviewer expecting the default stack will find a different one. | See the mapping in `docs/deployment.md`. |

## Works, with limits you should know

| Area | Limit |
|---|---|
| Identify | Exploratory evaluation on 79 photos (6 "known" cats). Thresholds were chosen on the same photos they are reported on. A cat from outside the neighbourhood still got a suggestion in 7 of 35 cases (6 of 25 lookalikes). The detector found no cat in 5 of 76 single-cat photos (the person can override). Under load one request exceeded its time limit and had to be retried. Not evaluated: night photos, phone-camera blur, kittens growing up, two similar cats in one neighbourhood, more than six cats. |
| Language model features (bio, captions, report wording, summary order) | The model is small (0.5 B parameters) and runs on CPU. Its text is shown only when every content word traces back to the supplied facts, so **the labelled plain version is what a user sees about half the time for bios and report wording, and most of the time for captions** (measured rates in `model-evaluation.md`). The check is lexical: it catches added words, not every change of meaning. Two allowances were tuned on the evaluation outputs themselves (field-name words in bios; three posture words in captions). |
| Voice notes | Tested with one synthetic voice in a quiet recording, where the model got the cat's name wrong. A correction snaps near-misses onto the neighbourhood's own cat names and tells the person; it was written after seeing that one failure and could, rarely, turn an ordinary word into a cat's name (it always says when it has). After a restart the first voice note can need a second try while the model loads. No real speakers, accents or street noise were tested. Whisper can produce text from noise; a silence check rejects only very quiet clips. English only. |
| Smart-log rules | Fixed rules, English only, written by the developer and evaluated on 40 phrases the developer wrote; the 30 later ones were then used to fix the rules, so they are no longer unseen. Still wrong on that set: 1 false action and 5 phrasings not understood (the draft comes back empty). One cat per sentence: "fed everyone" is not understood. A language-model second opinion was measured, made results worse and is switched off (`SMARTLOG_ASSIST=0`). |
| Shared-text guard | Pattern-based. It blocks obvious phone numbers, emails, links, coordinates, unit numbers and accusation words, and it will both miss creative phrasing and occasionally block innocent text (a cat named after a street, say). |
| Person detection in photos | A small detector. It misses small, partial or distant people. The owner's "I checked this photo" confirmation and one-flag-hides are the real safeguards. |
| Flag-to-hide | Any member can hide any photo with one flag until a moderator looks. Flags are attributed and audited, but there is no automatic limit on a person who abuses this beyond the rate limit. |
| A restored photo loses its matching reference | When a flagged photo is restored, its embedding is not recomputed, so it no longer counts as a reference for Identify until re-uploaded. |
| Live updates | Polling every 3 seconds. Measured within the 5-second requirement on one machine with a handful of sessions; not load-tested. |
| Moderator power | A moderator can read every report in their neighbourhood, including ones about people they know. There is no recusal mechanism. A sole moderator cannot be verified by anyone (no self-approval), so a new neighbourhood needs two moderators or an operator. |
| Account and data deletion | There is no self-service "delete my account" or data export. An operator can do both in SQL; nothing in the UI. |
| Rate limits | Per person, in the database. No IP-level limiting or bot protection in front of sign-up. |
| Session security | HttpOnly, SameSite=Lax cookie; same-origin check on every mutating route. No second factor. `COOKIE_SECURE` must be switched on behind HTTPS. |
| Accessibility | Automated axe scan and scripted checks only (see `accessibility.md`). No screen-reader session with a real user, no testing with voice control or switch access. |
| Unclean shutdown | Force-stopping the dev or test process on Windows kills the bundled PostgreSQL without a clean shutdown and can leave a worker process holding its port. The launcher now recognises that case, clears its own leftover processes and recovers on the next start (this happened for real during the build), but this is not how a production database should be run. |

## Smaller gaps in the product

- **One cat at a time.** A volunteer feeding six cats logs six times; there is no multi-cat entry.
- **No crop tool.** A photo with a door number in the corner must be retaken. Identify crops to the detected cat automatically, but the person cannot adjust it.
- **Tests that do not exist.** No automated test for: the offline banner and retry; back-button scroll restoration; the picker shown when a photo has several cats; `npm run demo:reset` and the moderator bootstrap script; the Docker image.
- **The browser suite retries like a person.** The voice and Identify tests tap "try again" (up to three times) when a model is still loading or the server is busy, and record how many attempts were needed. A pass therefore means "worked within three tries", not "worked first time".
- **No code licence chosen.** That is for the team.

## Things deliberately left out

- A map, GPS capture, or any use of device location.
- Automatic contact with authorities or welfare organisations.
- Public profiles, sharing links, or anything visible without signing in to a neighbourhood.
- Any analytics beyond named event counts.
- Push notifications.
