# Demo sequence (under three minutes)

Before you start: `npm run demo:reset`, then `npm run dev`. Open two browser windows side by side at phone width (one normal, one private/incognito). Left: sign in as **Aisha**. Right: sign in as **Ben**. Warm the models once beforehand (run one Identify and one voice note) so the first live call isn't a cold start.

| Time | Screen | Do | Say |
|---|---|---|---|
| 0:00 | Aisha — Today | Point at the headline and the three reasons. | "Six community cats, two neighbours who've never met. Three cats need attention — and the app says why: an open follow-up, not seen for four days, no feeding logged today." |
| 0:20 | Ben — Today | Tap **Log a feeding** on Mochi → **Yes, I saw Mochi** → **Save**. | "Three taps." |
| 0:30 | Aisha — Today | Don't touch it. The headline drops to 2 of 6 and "Ben fed Mochi" appears. | "Aisha's screen updates by itself. Nobody double-feeds, nobody wonders." |
| 0:45 | Ben — Add → Smart log | Tap the microphone, say *"Fed Kaya half a can, she's limping"*, stop. Then **Draft my log**. | "Speech is transcribed on our own server. It drafts — Fed, half a can, Kaya — and offers the limp as a separate follow-up. It never guessed whether he saw her; he has to say." |
| 1:10 | Ben | Type *"Didn't feed Oreo today"* → Draft. | "And it doesn't log things that didn't happen." |
| 1:20 | Aisha — Identify | Choose `assets/cats/known/kopi/kopi_04.jpg` → **Find possible matches**. | "A photo the system has never seen. It offers candidates from this neighbourhood's own photos — 'not an identification' — and 'none of these' is always there. Saving the photo is a separate question." |
| 1:50 | Aisha — Kopi's profile | Show the exact spot. Switch to Ben: locked. | "Exact spots are for verified caretakers only. Ben's a member, so he doesn't see it. Even a moderator doesn't unless they're verified too." |
| 2:05 | Ben — Report concern | Type a heated sentence → **Suggest neutral wording** → show both versions → send. | "A concern goes privately to moderators. The helper only removes judgement words — it can't add facts, and the original is kept." |
| 2:25 | Third window — Mei → Moderation | Open the report, **Start reviewing** with a reason. | "Moderators see it; every change needs a reason and is audited. Ranew never contacts authorities itself." |
| 2:40 | Aisha — Today | Show the summary card's source line. | "The summary is built from the same facts. If the language model is too slow, it says so and shows the standard order. Nothing here depends on trusting a model." |
| 2:50 | — | — | "Fictional data, no real users yet — our evidence folder says exactly what was tested and what wasn't." |

If the language model is slow on the day, the summary and bio screens will show their labelled fallbacks. That is expected behaviour, not a failure — say so.
