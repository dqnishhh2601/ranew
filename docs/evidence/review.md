# Review of the running app

The app was run as a production build with the real local models and used in four roles. This is a
developer's review **in role**, not user research: no caretaker, volunteer, moderator or judge has seen
Ranew. The method was (a) browser sessions signed in as the demo people, reading each screen as that person
would meet it, (b) the browser test suite, which drives the same screens with two or three sessions at once,
and (c) screenshots at five widths.

## Who was played, and what each needed

| Role | Signed in as | What they were trying to do |
|---|---|---|
| First-time caretaker | Ben (new, not verified), by hand — and a brand-new account made through sign-up and an invite code, by the browser test | Understand what needs doing today and log one feeding without being taught |
| Experienced volunteer | Aisha (verified), through the two-session browser tests and their traces | Log quickly, find a cat fast, see exact spots, not duplicate a neighbour's work |
| Moderator | Mei (moderator, verified), by hand; Devi (moderator, not verified), by the browser tests | Work the private queue, decide on verification and held photos, merge a duplicate |
| Sceptical judge | — (reading every AI label and claim) | Find anything the app says that is not true, and any place AI acts without a person |

## The five biggest problems found, and what was done

Each of these was found by using the running app in a browser — by hand in role, or by the browser tests
driving the same screens — not by reading code.

### 1. On a phone, some filters were off the edge of the screen

*Role: moderator and experienced volunteer.* At 320–430 px wide the status filters on Cats and the report
filters in the moderator queue sat in a single row that ran past the right edge. Nothing showed that the row
could be dragged sideways, so a moderator on a phone would not find "Referred" and a volunteer would not find
the last status filter. The queue also gave a timestamp but not how long a report had been waiting.

**Fix:** both rows wrap onto a second line, so every filter is visible without scrolling; each open report
shows its age ("4 h ago") next to the time it was sent. **Retest:** browser tests "layout holds at 320 / 390 /
430px wide" (which is what caught it: an element outside the viewport), and "moderators: unverified sees the
report…" which uses the filters.

### 2. The first voice note and the first photo match after start-up looked broken

*Role: first-time caretaker.* After a restart, the first voice note sat on "Transcribing…" and then produced
nothing, and the first Identify said matching was unavailable. The models were still loading (tens of seconds
on this machine) and the request timed out before they were ready. A new person's first try is exactly the one
that hits this.

**Fix:** the two image models load when the worker starts; the speech model starts loading the moment
recording begins (while the person is still talking); and when a model is still not ready the app now says
"still starting up — try once more in a moment, or type instead" rather than a vague failure. **Retest:**
browser tests "voice: a spoken note is transcribed…" and "identify: a held-out photo of Kopi…", which now
record how many attempts the real model needed. **What remains:** on a cold server the first voice note can
still need a second try; see `model-evaluation.md` for the measured cold and warm times.

### 3. Typing in the search box and then tapping a filter lost one or the other

*Role: experienced volunteer.* On Cats, typing a name and tapping "Not seen" straight away sometimes applied
the filter and dropped the search, or bounced back to the unfiltered list a moment later. Two updates were
racing, each built from an out-of-date copy of the other's value.

**Fix:** search and filter now share one record of what the person asked for, and a filter tap cancels any
pending search update and sends both together. **Retest:** browser test "search and filters narrow the cat
grid", extended to type and tap without pausing and to check the address bar.

### 4. Screens that are meant to stay current showed stale or blank things

*Role: experienced volunteer and moderator.* Three cases of the same kind:
a neighbour's like did not change the count on another open phone; a cat whose portrait had been flagged and
hidden showed an empty box on Today and Cats, as if it had no photo; and the Today card repeated its own
headline as "the model's" first line.

**Fix:** photo cards follow the server's numbers when the feed refreshes; a cat with a hidden or removed
portrait falls back to its newest photo that is still shared (and never to a hidden one); the summary shows a
model line only when the model actually wrote one. **Retest:** browser test "photos: share with a reviewed
caption, like, and remove your own" (two sessions), database assertion "while it is held, the cat's profile
picture is never the hidden photo", unit tests on the summary's `leadSource`.

### 5. The app described its AI inaccurately, and nowhere explained it

*Role: sceptical judge.* Four labels said text was written or suggested by an "on-device" model. That is
false: the models run on Ranew's server, not on the phone. And a new member had no single place to learn what
the AI does, what it keeps and how it fails.

**Fix:** the labels now say "the model on Ranew's server"; Me has a short "How Ranew uses AI" section (it only
suggests; it runs on Ranew's own server and nothing goes to another company; voice is never stored and match
photos are deleted unless shared; it can be wrong; statuses are fixed rules, not AI). **Retest:** the wording
was read on the running screens after the change; the accessibility scan covers the Me screen.

## Found earlier by the database tests, not by this review

One fault was bigger than any of the five above, but it was caught before any screen existed, by the first
run of the Stage 3 database tests: **sending a private report failed for every member**, because the usage
counter table forced row-level security on its own owner and rejected the counter write inside the same
transaction. It failed closed (nothing leaked, nothing half-saved) and was fixed in the migration. It is
listed here so the five above are not mistaken for the whole story.

## Smaller things found and fixed in the same pass

| Found (role) | Fix |
|---|---|
| "Skip to content" did not move keyboard focus (keyboard user) | The main region takes focus |
| Smart log left "Did you see the cat?" unanswered even when the words made it obvious ("she's limping") (volunteer) | Pre-filled when the words say so, still shown for review; left open — and Save disabled — when they don't |
| A second feeding soon after a neighbour's was warned about but never counted, so the impact plan could not measure it (judge) | Two counters: warning shown, fed anyway |
| Sharing a photo always went to the feed; the brief asks for an explicit gallery-or-feed choice (volunteer) | Choice added before sharing |
| The moderator queue had no filters (moderator) | Filters by urgency and status |
| A seeded report said "Sent 8:31 am" but its history said it was submitted hours later (moderator) | Seed lines the history entry up with the report |
| Moderators' usage counters used raw identifiers such as "smartlog parsed" (moderator) | Plain labels |
| The report form's "When?" did not say it was optional or which time zone applied (first-time caretaker) | Hint added |
| A reporter who is not verified saw no explanation for a hidden exact place on their own receipt (first-time caretaker) | Explanation added |

## Found by measuring, after the role review

Three things came out of the evaluations rather than from using the app; the numbers are in
[`model-evaluation.md`](model-evaluation.md).

| Finding | What was done |
|---|---|
| The language model's "second opinion" on smart-log drafts added 21 suggestions on 40 phrases and none was right | Switched off by default; the screen now says the draft is made by fixed rules |
| The speech model wrote the cat's name wrong every time | Voice transcripts are matched against the neighbourhood's cat names; a correction is shown to the person |
| Bio drafts were being discarded for the word "coat" or a pronoun | The check allows field-name words and pronouns are replaced by the cat's name; real additions are still rejected |

## Found and not fixed

These are real and still true. They are repeated in [`unresolved-risks.md`](unresolved-risks.md).

- **Voice mis-hears, and the fix is narrow.** The speech model wrote "Fedmachi" for "Fed Mochi" from the
  synthetic test voice. Near-misses of the neighbourhood's own cat names are now corrected and shown to the
  person, but any other mis-heard word (an amount, a symptom) is still only caught if the person reads the
  transcript. Nobody has tried it with a real voice.
- **Photo matching suggests lookalikes.** Cats outside the neighbourhood's records, and similar-looking cats,
  are sometimes offered as possible matches. The wording says "possible", "None of these" is always there and
  nothing links without a tap, but the suggestion is still shown.
- **One cat at a time.** A volunteer who feeds six cats on one round logs six times; "fed everyone" is not
  understood by smart log and there is no multi-cat entry.
- **No crop tool.** A photo with a door number in the corner has to be retaken, not cropped.
- **The language model adds little.** Measured, its text survives the checks about half the time for bios and
  report wording and less for captions; the rest of the time the person sees a labelled plain version. In smart
  log it was wrong every time it added anything and has been switched off, so that draft is rule-made.
- **Nothing was tried on a real phone or with real people.**
