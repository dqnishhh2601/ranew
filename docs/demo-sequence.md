# Demo sequence (2 min 50 s)

Fictional data only. Rehearse from a clean reset every time: the seed is relative to "now", and several steps change state.

## Set-up (before the clock starts)

1. `npm run demo:reset`, then `npm run dev`. Wait for "worker listening".
2. Three browser windows at about 390 px wide, each with its own session (one normal, one private, one other browser or profile):
   **A** = Aisha (verified caretaker), **B** = Ben (new neighbour), **M** = Mei (moderator). Sign each in with its demo button.
3. Warm the models once so nothing on camera is a cold start: in a spare tab run one Identify and one voice note, then `npm run demo:reset` again and reload the three windows.
4. Have `assets/cats/known/mochi/mochi_07.jpg` ready to pick (a photo of Mochi that is **not** in the seeded gallery — the gallery uses mochi_01, 04, 05 and 06... check `assets/cats/roles.json` if the seed changes).
5. Allow the microphone for the site in window B ahead of time.

## Script

| Time | Window | Do | Say |
|---|---|---|---|
| **0:00–0:20** | A, then B | Show Aisha's Today: "3 of 6 cats could use a neighbour's attention" with the reasons. Flick to Ben's: the same queue. | "Two neighbours who have never met look after six community cats. Has Mochi eaten today? Has anyone seen Oreo? Until now that lived in someone's memory. Ranew puts it in one place: no feeding logged today, not seen for four days, a follow-up waiting." |
| **0:20–0:55** | A | Add → **Which cat is this?** → choose the Mochi photo → **Find possible matches**. Point at "Suggestions from photo similarity — not an identification" and "None of these". Tap **This is Mochi** to confirm. Decline saving the photo. | "Aisha isn't sure which cat she's looking at. This photo has never been seen by the system. It suggests candidates from this neighbourhood's own photos — it never decides. She confirms by eye. Nothing is saved or linked until she says so, and the photo is checked and compared on our own server." |
| **0:55–1:35** | B | Add → **Say or type what you did** → tap the microphone, say **"Fed Mochi half a can, she's limping"**, stop. The words appear and can be edited. **Draft my log**. Show: Fed · ½ can · Mochi · saw Mochi, and the dashed "Possible follow-up: limping" offer. Tick **Ask a neighbour to follow up**. **Save**. | "Ben just says it. Speech is transcribed locally. The draft is his to correct: one feeding, half a can — and the limp is offered as a separate follow-up, not silently logged and not a diagnosis. If he'd said 'didn't feed Mochi', nothing would be recorded." |
| **1:35–2:05** | A | Don't touch Aisha's Today until it changes by itself: Mochi's feeding appears, and a follow-up "moving oddly" is waiting. Tap **I'll check**. Point at Oreo: still "Not seen". | "Aisha's screen updates within seconds. She takes the follow-up, so nobody duplicates it and nobody assumes someone else will. Oreo is still not seen — feeding Mochi doesn't hide that." |
| **2:05–2:30** | B, then M | Ben: Me → **Report a concern** → type one heated sentence → **Suggest neutral wording** → show both versions → **Send**. Mei: Moderation → open it → **Start reviewing** with a reason. | "Something more serious goes privately to moderators — never to the feed. The helper only removes judgement words; the original is kept. Mei's every action needs a reason and is audited. Ranew does not contact authorities; people do." |
| **2:30–2:50** | Any | Show the evaluation table from `docs/evidence/model-evaluation.md` (one line). | "One measured result: on 41 held-out photos of our six demo cats, the right cat was the top suggestion every time, against 14 for a colour baseline — but that's a small set, and lookalike cats still get suggested about a quarter of the time, which is exactly why a person confirms. Exact locations stay with verified caretakers. No real users yet. The benefit we're aiming for is simple: fewer cats missed, fewer worries lost in a chat group." |

## If something goes differently on the day

- **The language model is slow** (summary line, bio, wording helper): the app shows its labelled fallback ("standard order", "plain version"). Say so; it is designed behaviour.
- **The microphone is blocked:** type the sentence instead. Same draft.
- **Identify shows "closer match" for more than one cat or none:** that is the uncertainty wording; confirm by eye as scripted.
- **Never** describe a fallback as the AI result, and never state an accuracy figure without the set size.
