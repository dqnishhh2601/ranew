# Demo sequence (2 min 50 s)

Fictional data only. Rehearse from a clean reset every time: the seed is relative to "now", and several steps change state.

## Set-up (before the clock starts)

1. `npm run demo:reset`, then `npm run dev`. Wait for "worker listening".
2. Three browser windows at about 390 px wide, each with its own session (one normal, one private, one other browser or profile):
   **A** = Aisha (verified caretaker), **B** = Ben (new neighbour), **M** = Mei (moderator). Sign each in with its demo button.
3. Warm the models once so nothing on camera is a cold start: in a spare tab run one Identify and one voice note, then `npm run demo:reset` again and reload the three windows.
4. Have `assets/cats/known/mochi/mochi_08.jpg` ready to pick. It is one of Mochi's four held-out photos (`mochi_02`, `04`, `06`, `08` in `assets/cats/roles.json`): it is never seeded as a reference, so the app has not seen it.
5. Allow the microphone for the site in window B ahead of time.

## Script

| Time | Window | Do | Say |
|---|---|---|---|
| **0:00–0:20** | A, then B | Show Aisha's Today: "3 of 6 cats could use a neighbour's attention" with the reasons. Flick to Ben's: the same queue. | "Two neighbours who have never met look after six community cats. Has Mochi eaten today? Has anyone seen Oreo? Until now that lived in someone's memory. Ranew puts it in one place: no feeding logged today, not seen for four days, a follow-up waiting." |
| **0:20–0:55** | A | Add → **Identify a cat from a photo** → **Choose a photo** → pick the Mochi photo → **Find possible matches**. Point at "Suggestions from photo similarity — not an identification" and "None of these". Tap **Yes, this is Mochi**. On the next screen, leave "Save this photo" off and finish. | "Aisha isn't sure which cat she's looking at. This photo has never been seen by the system. It suggests possible matches from this neighbourhood's own photos — it never decides. She confirms by eye. Nothing is saved or linked until she says so, and the photo is compared on our own server, not sent to anyone else." |
| **0:55–1:35** | B | Add → **Smart log** → tap **Speak**, say **"Fed Mochi half a can, she's limping"**, tap **Stop**. The words appear in the box and can be edited. If the app says it read a mis-heard word as a cat's name ("We read … as Fed Mochi"), point at it; correct anything else by hand. **Draft my log**. Show the draft: Mochi · Fed · ½ can · "Yes, I saw Mochi" already chosen, and the offer underneath: *You mentioned "limping". Tick this if you'd like a neighbour to take a look.* Tick **Ask a neighbour to follow up**. **Save**. | "Ben just says it. A speech model on our own server writes it down — and where it mis-hears a cat's name, the app says what it changed. Fixed rules, not a language model, turn the sentence into a draft he can correct: one feeding, half a can. The limp is offered as a separate follow-up — not silently logged, not a diagnosis. If he'd said 'didn't feed Mochi', nothing would be recorded." |
| **1:35–2:05** | A | Don't touch Aisha's Today until it changes by itself: Mochi's feeding appears, and a follow-up ("Moving differently — limping") is waiting on Mochi's card. Tap **I'll check**. Point at Oreo: still "Not seen". | "Aisha's screen updates within seconds. She takes the follow-up, so nobody duplicates it and nobody assumes someone else will. Oreo is still not seen — feeding Mochi doesn't hide that." |
| **2:05–2:30** | B, then M | Ben: Me → **Report a concern** → type one heated sentence → **Suggest neutral wording** → show both versions, pick one → **Send private report**. Mei: Moderation → open it → **Start reviewing** with a reason. | "Something more serious goes privately to moderators — never to the feed. The helper only removes judgement words; the original is kept. Mei's every action needs a reason and is audited. Ranew does not contact authorities; people do." |
| **2:30–2:50** | Any | Show the Identify table from `docs/evidence/model-evaluation.md`, with an on-screen caption: "No real users yet · fictional demo data". | "One measured result: on 19 unseen photos of our six demo cats, the right cat came first every time; a colour comparison managed 6. The limitation: a small set, and one outside cat in five still got a suggestion — so a person always confirms. The aim: fewer cats missed, fewer worries lost in a group chat." |

## If something goes differently on the day

- **The language model is slow** (summary line, bio, wording helper): the app shows its labelled fallback ("standard order", "plain version"). Say so; it is designed behaviour.
- **The microphone is blocked, or the first voice note says the speech model is still starting:** try once more, or type the sentence instead. Same draft.
- **The transcript is wrong:** that is normal. Correct it in the box on camera — it makes the point that a person checks before anything is drafted.
- **Identify shows "closer match" for more than one cat or none:** that is the uncertainty wording; confirm by eye as scripted.
- **Never** describe a fallback as the AI result, and never state an accuracy figure without the set size.
