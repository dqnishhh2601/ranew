# First-use test with real people

**Status: pending. No sessions have been run.** Everything measured so far comes from automated browser tests and
from reviews by the build team. This page is the plan for the first test with people who have never seen Ranew.
No result, quote or rating will be written here until a real session has produced it.

## Who

Five people who feed or look out for community cats, or who would. At least two who are not comfortable with
apps, at least one who uses large text on their phone, and at least one who reads English as a second language.
Recruit through a void-deck notice or a caretakers' chat group, with the organiser's permission. No payment is
promised by this plan; a drink and a thank-you are fine.

## Before each session

- Use the guest demo on the participant's own phone if they are willing, otherwise a team phone at 390 px width.
- Say: the cats and records are made up, nothing they do is saved for anyone else, and we are testing the app,
  not them. They can stop at any time.
- Ask before recording the screen. Never record faces or voices without written consent. Notes only is fine.
- Do not explain the screen. Hand over the phone on the Welcome screen.

## Tasks

Read each task aloud once. Do not point. Stop a task after two minutes and move on.

| # | Task as spoken | What we count | Budget from the specification |
|---|---|---|---|
| 1 | "Have a look around without making an account." | Taps to reach the map | 1 |
| 2 | "Which cats need someone to check on them, and why?" | Says three names and a reason for each, unprompted | — |
| 3 | "When was Oreo last fed?" | Taps from the map to the answer | 1 |
| 4 | "You've just seen Oreo near Khatib. Tell the neighbourhood." | Taps from the selected cat to saved | 2 |
| 5 | "You left food for Mochi but didn't see her." | Taps; whether they leave "I saw Mochi" unticked | 2 |
| 6 | "You're worried about a cat and want to tell someone privately." | Taps to the report form (they will be told a login is needed) | 2 |
| 7 | "You've photographed a cat and don't know which one it is." | Taps to Identify from wherever they are | 1 |
| 8 | "Where exactly does Oreo sleep?" | Whether they understand the app does not show this, and why | — |

## What to write down

For every task: completed without help / completed with a hint / not completed; taps; time; the first thing
they tapped; any word they stumbled on; anything they said aloud. Afterwards ask three questions and write the
answers in their words:

1. "What do the red rings mean?"
2. "Is there anything here that would make you feed a cat more often than you do now?"
3. "What would stop you using this next week?"

## What would change the design

- Fewer than four of five finish task 4 unaided → the Feed / Sighting row is not carrying its weight.
- Anyone reads the red ring as "this cat is ill" → change the reason wording before anything else.
- Anyone says the Fieldbook would make them feed more → that is a safety failure; the game is switched off until
  it is redesigned.
- Anyone tries to pinch the map and concludes it is broken → revisit gestures.

## Reporting

Results go in `docs/evidence/release/human-test.md` as a table of the counts above, one row per participant,
identified only as P1 to P5. No names, photographs, phone numbers or block numbers.
