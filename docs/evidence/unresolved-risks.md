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
| Identify | Exploratory evaluation on 79 photos of 6 "known" cats. Thresholds were chosen on the same photos they are reported on. Lookalike cats are suggested as candidates in about a quarter of cases, and in one run a lookalike scored higher than a genuine photo of the right cat. The detector misses the cat in about 1 photo in 15 (the person can override). Not evaluated: night photos, phone-camera motion blur, kittens growing up, large galleries. |
| Language model features (summary order, bio, captions, report wording, smart-log second opinion) | The model is small (0.5 B parameters) and runs on CPU. On the development laptop it often exceeds its time budget or produces text that the grounding check rejects, so **the labelled fallback is what a user will see much of the time**. Measured rates are in `model-evaluation.md`. A faster machine or a larger model would change this; neither was tested. |
| Voice notes | Tested with one synthetic voice in a quiet recording. Whisper can produce text from silence or noise; a silence check rejects very quiet clips but not noise. English only. |
| Smart-log rules | English only, written by the developer, evaluated on phrases the developer wrote. 40 phrases is a small sample. Unusual phrasing will fall through to "nothing understood", which is safe but unhelpful. |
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
| Unclean shutdown | Stopping the dev process on Windows kills the bundled PostgreSQL without a clean shutdown. It recovers automatically on the next start (tested repeatedly, unintentionally), but this is not how a production database should be run. |

## Things deliberately left out

- A map, GPS capture, or any use of device location.
- Automatic contact with authorities or welfare organisations.
- Public profiles, sharing links, or anything visible without signing in to a neighbourhood.
- Any analytics beyond named event counts.
- Push notifications.
