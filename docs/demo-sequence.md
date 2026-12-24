# Demo sequence (2 min 30 s)

Fictional data only: six made-up cats in a made-up record, drawn over the real street layout of Yishun. Nothing
here is a claim about a real animal. Rehearse from a clean reset every time, because the seed is relative to
"now" and several steps change state.

## Set-up (before the clock starts)

1. `npm run demo:reset`, then `npm run dev`. Wait for "worker listening".
2. Set `DEMO_PERSONA_LOGIN=1` in `.env.local` for the rehearsal. It makes `/demo-accounts` exist (nothing links
   to it, and it does not exist otherwise) so the three fictional people can be signed in without typing.
3. Four browser windows about 390 px wide, each its own session: **G** = guest (on the Welcome screen),
   **A** = Aisha (verified caretaker), **B** = Ben (new neighbour), **M** = Mei (moderator).
4. Warm the image model so nothing on camera is a cold start: in window A run one Identify, then
   `npm run demo:reset` and reload every window.
5. Have `assets/cats/known/mochi/mochi_08.jpg` ready to pick in window A. It is one of the photos listed under
   `query` in `assets/cats/roles.json`: never seeded as a reference, so the app has not seen it.
6. What the seed contains: **Mochi** has no feed logged today; **Oreo** was last seen four days ago although
   food was left today; **Kopi** has an open shared follow-up. Aisha already has two confirmed pieces of help
   with **Kaya** on two earlier days, and there is one open request about Kaya. Nobody has a first-sighting stamp.

## Script (150 seconds)

| Time | Window | Do | Say |
|---|---|---|---|
| **0:00–0:15** (15 s) | G | Welcome screen. Tap **Continue as guest**. The map opens. | "Neighbours who have never met look after the same community cats. Who has eaten? Who hasn't been seen? Today that lives in chat groups and memory. One tap, no account, and here is the shared picture." |
| **0:15–0:35** (20 s) | G | Point at "Last seen · Approximate areas" and the red rings. Tap **Oreo**: "Last seen 4 days ago", "Last fed today". Tap **Sighting** → **Save sighting**; the count drops 3 → 2. | "Each cat sits in the broad area where it was last seen, never an exact spot, and the map never asks where you are. Oreo's bowl was filled today, but nobody has seen Oreo in four days: food left is not a sighting. Two taps to log one. As a guest it's a practice log only I can see." |
| **0:35–1:05** (30 s) | A | **Identify**. Point at the search box first, then the **Experimental** label. Choose the held-out Mochi photo (`assets/cats/known/mochi/mochi_08.jpg`) → **Find possible matches**. The answer is **No clear match**, with Mochi first under "Similar-looking cats, not a match". Tap **It's Mochi** → **Don't save** → **Continue**. | "Finding a cat by name is the reliable way. Photo matching is experimental and we say so: we tested it on 166 photos of cats it had never seen and it missed our own targets. This photo was never a reference. The model won't call it a match, but it does put the right cat first to compare, and a person decides. Nothing is saved until she confirms." |
| **1:05–1:25** (20 s) | B | Ben: tap **Ginger** on the map → **Sighting** → **Save sighting**. A small stamp appears: "You met Ginger!" Tap **View card**. | "Ben has just seen Ginger for the first time and said so. His Fieldbook gets a private card. It is a keepsake: no points, no streak, no ranking, and feeding earns nothing, so there is nothing to gain by overfeeding." |
| **1:25–1:55** (30 s) | A, then M, then A | Aisha: Me → **Requests** → open the Kaya request → **I'll do this** → type the answer → **Send for review**. Mei: Moderation → **Review answers** → **Approve**. Aisha: Me → **Fieldbook** → Kaya's card is now "Neighbourhood friend". | "A card grows only this way: a moderator asked for a small job, a different person did it, and a moderator who isn't that person confirmed it. This is Aisha's third confirmed day helping with Kaya, and she has never needed to go near the cat. Nobody can approve their own work." |
| **1:55–2:10** (15 s) | A | Open a cat's profile: exact spot visible to Aisha. Same profile in window B: locked. Me → **How Ranew helps**. | "Exact spots are for verified caretakers only and never reach the map. Reports go privately to moderators. Photos are re-encoded with location data removed." |
| **2:10–2:30** (20 s) | Any | Show the results table in `docs/evidence/reid/` and the status table in `docs/release-checklist.md`, with an on-screen caption: "No real users yet · fictional demo data · not deployed". | Read the measured recognition figures **with their denominators**, and the memory figure from the load test. "It is sized for a free two-core server. What passed, what is experimental and what has not been verified is all written down." |

What the other outcomes look like (not on camera, all in the browser tests): a held-out photo of Pepper
(`pepper_06.jpg`) is close enough to be offered as a **Possible match**; a cat nobody has added gets **No clear
match** and a similar-looking list in which every cat is a different cat. Failure cases from the evaluation are in
`docs/evidence/reid/limitations.md`.

A microphone-free fallback: nothing in this script uses the microphone.

## If something goes differently on the day

- **Identify says the matching model is not available:** the worker is still starting. Wait and tap again. Never
  describe that message as a result.
- **Identify answers differently from the script** (offers a match, or lists another cat first): say what it
  shows. The measured error rates are in the evidence folder and that is the honest picture.
- **Map drawing does not appear:** the page says so and offers the list; cats and areas still work.
- **Never** state an accuracy figure without the size of the set it was measured on, and never say "live" or
  "deployed" unless the checklist row for hosting says Passed.
