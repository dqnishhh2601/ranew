# Model evaluation

Everything on this page was **measured on one development laptop (CPU only, under memory pressure)** with
**small sets made by the developer**. It is exploratory: it shows that the pipelines work, where they fail,
and why each decision was taken. It is not evidence of accuracy in a real neighbourhood. Nothing here was
measured with real caretakers, real phones or real street photos taken for this purpose.

| Kind of statement | Where it appears |
|---|---|
| **Measured** (a script ran and wrote a file) | Every table below; the file is named next to it |
| **Simulated data** | All cats, people and logs in the app; the photo set (public-licence photos assigned to fictional cats); the voice recording (text-to-speech) |
| **Hypothesis** | Anything about what would happen with real users — see [`../impact-plan.md`](../impact-plan.md) |

## Models

| Use | Model | Runs | Licence |
|---|---|---|---|
| Find the cat in a photo; spot people | YOLOS-tiny (`Xenova/yolos-tiny`, fp32) | Ranew's inference worker, CPU | Apache-2.0 |
| Photo similarity | DINOv2-small (`Xenova/dinov2-small`, fp32, CLS embedding of the cat crop) — version tag `dinov2-small.fp32.cls.catcrop-v3` | same | Apache-2.0 |
| Voice to text | Whisper base.en (8-bit) | same | MIT |
| Text drafting | Qwen2.5-0.5B-Instruct (4-bit) | same | Apache-2.0 |

No request leaves the server Ranew runs on. No model can write to the database.

---

## 1. Identify (photo matching)

> **Superseded for the Yishun release.** The figures in this section were measured on the demo's six fictional
> cats with the earlier floor of 0.62. A proper test on cats the model had never seen found that floor offered a
> match for 86 of 93 unknown cats. The app now ships different thresholds and calls photo matching experimental.
> Current results: [`reid/report.md`](reid/report.md) and
> [`release/ai-and-moderation.md`](release/ai-and-moderation.md). What follows is kept as a record only.

`npm run eval:identify` → [`identify-eval.json`](identify-eval.json)

**Set.** 79 photos: 6 "known" cats with 41 photos between them (22 seeded as references, **19 held out** and
never seeded — split by capture session so near-duplicates never sit on both sides), 25 photos of lookalike
cats that are *not* in the neighbourhood, 10 of unrelated cats, and 3 awkward inputs (no cat; three cats; a
motion-blurred cat).

**Baseline.** A colour histogram of the whole photo, same ranking code.

| Method | Held-out split (19 queries, 22 references) | Roles swapped (22 queries, 19 references) |
|---|---|---|
| Colour-histogram baseline | top-1 **6/19**, top-3 15/19 | top-1 8/22, top-3 14/22 |
| DINOv2 on the whole photo | top-1 19/19, top-3 19/19 | top-1 18/22, top-3 20/22 |
| **DINOv2 on the detected cat (what the app uses)** | top-1 **19/19**, top-3 19/19 | top-1 22/22, top-3 22/22 |

**As the app is configured** (show a cat only above similarity 0.62; "closer match" wording above 0.72 with a
0.05 lead; at most three):

| Query type | n | Result |
|---|---|---|
| Held-out photo of a known cat | 19 | right cat shown first **19**; wrong cat first 0; nothing shown 0. Only 11 of the 19 reached the "closer match" wording — the other 8 were shown as plain "possible" |
| Cat that is **not** in the neighbourhood | 35 | a neighbourhood cat was still suggested for **7** (6 of 25 lookalikes, 1 of 10 unrelated); one of those got the "closer match" wording |
| No cat in the photo | 1 | detector found none → "no cat found", with an override |
| Three cats in one photo | 1 | detector found three → the person picks which |

**Detector, on the 76 photos that do contain one cat:** found no cat in **5**; reported more than one cat in 1;
flagged a person in 2 (not checked by eye whether a person is actually present).

**Latency** (per photo, CPU): similarity only — median 2.0 s; detect + crop + embed — median **6.4 s**, 90th
percentile 10.6 s, worst 16.9 s. In the browser test the whole Identify request on a held-out photo of Kopi
took 29.8 s from choosing the photo to seeing "Kopi" as a possible match (one attempt; the machine was short of memory).

**What this does and does not show.**

- The thresholds (0.62 / 0.72) were chosen by looking at this same set — the sweep is in the JSON. They are not
  validated on anything else. At the first threshold tried (0.50), 24 of the 35 outside cats were suggested.
- 19/19 on six visually distinct cats is not hard. Two tabbies from the same litter were not tested.
- One in five cats from outside still gets a suggestion. That is why the screen says "possible", always offers
  "None of these", and links nothing until a person taps.
- Not tested: night, rain, phone-camera blur at distance, kittens growing up, a cat photographed only from
  behind, more than six cats in the neighbourhood.

**Changes made because of the measurements:** overlap suppression and a smaller detector input (false
"several cats" 19 → 1 of 76; median time 18 s → 6.4 s); threshold 0.50 → 0.62; image models preloaded at
start and a 40 s limit after a browser run timed out under load.

---

## 2. Smart log (sentence → draft)

`npm run eval:smartlog` → [`smartlog-eval.json`](smartlog-eval.json) (and
[`smartlog-eval-rules-only.json`](smartlog-eval-rules-only.json);
[`smartlog-eval-rules-first-run.json`](smartlog-eval-rules-first-run.json) is the untouched first run)

**Set.** 40 phrases written and annotated by the developer: 10 used while writing the rules, 30 written
afterwards. **The 30 are no longer unseen:** the first run on them found 4 phrases with a false action (for
example "Nobody has fed Ginger…" logged a feeding); the rules were fixed against those, so the numbers below
are after tuning on that set. The first-run file is kept as the honest baseline.

The column that matters most is **false actions** — something recorded that the writer did not say they did.

| System | Set | Actions exactly right | False actions | Missed actions | Cat | Concern noticed correctly |
|---|---|---|---|---|---|---|
| Rules, **first run** (before tuning) | 30 later phrases | 21/30 | **4** (4 phrases) | 6 | 30/30 | 30/30 |
| **Rules (what the app uses)** | 10 early | 10/10 | 0 | 0 | 10/10 | 10/10 |
| | 30 later | **25/30** | **1** | 5 | 30/30 | 30/30 |
| Language model alone | 10 early | 4/10 | 5 | 2 | 9/10 | 2/10 |
| | 30 later | 7/30 | **21** | 14 | 28/30 | 3/30 |
| Rules + every model suggestion accepted | 10 early | 10/10 | 0 | 0 | 10/10 | 6/10 |
| | 30 later | 23/30 | 3 | 5 | 30/30 | 15/30 |

The one remaining false action from the rules: "Oreo came by for breakfast, one pouch" was drafted as a
sighting rather than a feeding. The five misses are phrasings the rules do not know ("Kopi ate a whole can",
"Mochi scoffed a tin of tuna", "Mochy had her dinner"); the draft comes back empty and the person uses the
buttons. Amount was right for 26/30, "did you see the cat" for 28/30, time for 29/30.

### The language model made smart log worse, so it is switched off there

The design was: rules make the draft; the language model gives a "second opinion" that can only add *unticked
offers*, and only where the writer's own words support them. Measured on all 40 phrases:

| What the model added | Count | Correct |
|---|---|---|
| Extra action offers | 2 | **0** ("fed" for "Topped up Oreo's water bowl"; "seen" for "If I see Oreo tonight I'll leave some food") |
| "Possible concern" offers the rules had not raised | 19 | **0** (for example "limping" for "Mochi is no longer limping, fed her"; "at 7:30 am"; "pouches") |
| Missed actions recovered | 0 of 5 | — |

It also took a median 9.1 s per phrase (90th percentile 21.6 s). So in the app the second opinion is **off by
default** (`SMARTLOG_ASSIST=0`), and the screen says the draft comes from fixed rules. The code path and its
tests remain so the comparison can be re-run with a better model. **Smart log's draft is therefore not an AI
result**; the AI in that flow is the voice transcription below.

---

## 3. Voice notes

`npm run eval:voice` → [`voice-eval.json`](voice-eval.json); browser path in
[`e2e-summary.json`](e2e-summary.json), test "voice: a spoken note is transcribed…"

**Set.** One recording: a text-to-speech voice saying "Fed Mochi half a can. She is limping." (6.5 s, quiet).

| Path | Transcript | Word errors | Time |
|---|---|---|---|
| File straight to the model, 4 runs | "Fedmachi half a can. She is limping." (all four) | 2 of 8 words | 6.8 s including model load, then 4.4–5.8 s |
| Through the browser's recorder to the app (final run) | heard "Fedmachi half again. She is limping." → shown as "Fed Mochi half again. She is limping." with the notice | 4 of 8 as heard; 2 of 8 after the name correction | 18 s for the whole test, one attempt |

Through the browser the amount was also mis-heard ("half a can" → "half again"), which the file run did not
show: same recording, different audio path, different errors. The draft made from that transcript had the right
cat (Mochi) but the person would have to put the amount in by hand.

The model has never heard the name "Mochi" and writes something that sounds like it. That breaks the sentence
for the rules (no cat, no "fed"). **Change made because of this:** voice transcripts — not typed text — are
compared with the neighbourhood's own cat names; a near-miss (one letter out, or glued to a verb such as "fed")
is replaced, and the screen says so: *We read "Fedmachi" as "Fed Mochi" because it sounded like one of your
cats' names — change it back if that's wrong.* If two names fit, nothing is changed. Unit tests cover the fixture's
transcript, a one-letter slip, ordinary words that must not change, and the ambiguous case.

**What this does not show.** One synthetic voice and one sentence say nothing about real speakers, accents,
street noise, wind, other cat names or longer notes. The name correction was written after seeing this one
failure and is tested on invented cases only. English only. A silence check rejects very quiet clips before
they reach the model; it does not reject noise.

---

## 4. Text drafting (bio, report wording, captions, daily summary)

`npm run eval:aitext` → [`aitext-eval.json`](aitext-eval.json)

Each feature runs the model, then a **grounding check**: every content word in the model's text must trace back
to the facts or words it was given, otherwise the text is discarded and a plain version assembled from the
facts is shown, labelled as such. The question measured here is therefore: *how often does the person actually
see the model's text?* Six inputs per feature, each run at the app's time limit and at a generous one, to
separate "too slow" from "rejected".

**Run 2 — the measurement to quote** ([`aitext-eval.json`](aitext-eval.json)). "Model's text shown" means it
passed the check; otherwise the labelled plain version was shown.

| Feature | Time limit | Model's text shown | Timed out | Rejected by the check | Median time | Slowest |
|---|---|---|---|---|---|---|
| Bio | 30 s (app) | **3 of 6** | 0 | 3 | 11.5 s | 17.0 s |
| | 120 s | 3 of 6 | 0 | 3 | 13.2 s | 24.8 s |
| Report wording | 30 s (app) | **3 of 6** | 0 | 3 | 12.5 s | 16.8 s |
| | 120 s | 3 of 6 | 0 | 3 | 39.1 s | 56.0 s |
| Photo caption | 15 s (app) | **2 of 6** | 0 | 4 | 3.8 s | 4.8 s |
| | 60 s | 2 of 6 | 0 | 4 | 23.6 s | 25.5 s |

The longer-limit rows are slower for report wording and captions; the two halves ran one after the other on a
shared machine and the cause was not investigated. The counts did not change.

**The three runs, because the numbers moved for stated reasons:**

| Run | What had changed | Bio | Report wording | Caption | Timeouts |
|---|---|---|---|---|---|
| 1 | First measurement | 1 of 6 | 3 of 6 | 0 of 6 | 0 |
| 2 | Bio check allows field-name words; pronouns replaced by the cat's name; captions allow three posture words | 3 of 6 | 3 of 6 | 2 of 6 | 0 |
| 3 (stopped part-way) | Bio check also allows pronouns the neighbours' own notes already use. **The machine was short of memory** (other programs were using about 15 of 16 GB) | 0 of 6 — all six timed out at 30 s | 0 of 6 — five timed out, one rejected | 2 of 6, taking 8–13 s instead of 3–5 s | 11 of 18 |

Run 1's figures are from that run's printed table; its JSON was overwritten by run 2. Run 3 was stopped after
the app-limit half and is kept as a log
([`aitext-eval-low-memory-partial.log`](aitext-eval-low-memory-partial.log)). It does not measure the last
change — that change is covered by a unit test only — but it does show something a deployer needs to know:
**when the server is short of memory, the text features fall back every time.** They do so with a label and
within their time limit, which is the designed behaviour.

**Reading it.**

- In runs 1 and 2 nothing timed out; every fallback was the check rejecting the text. A longer time limit changed
  nothing, so the app's limits are not what holds the rate down.
- **Bio.** Run 1 used the model's text for 1 of 6 cats. Three rejections were over-strict rather than inventions:
  the word "coat" itself, and "she" (the model ignores the instruction to avoid it). Two narrow changes
  followed — field-name words are allowed, and gendered pronouns are replaced mechanically by the cat's name
  before the check runs — giving 3 of 6 in run 2. The remaining rejections in run 2: "served"/"feed" and "rest"
  (real additions), and "she" for a cat whose notes say "keeps her distance" (since allowed; not re-measured).
- **Report wording.** 3 of 6. The rejected ones changed or added a detail; the person then gets a version with
  only judgement words removed.
- **Captions.** The first run used the model's text for 0 of 6. The model invents what the cat is doing and
  where ("lounges on the cozy sofa", "her fur a tapestry of colors"); the check is right to refuse most of that.
  Three neutral posture words (lounging, resting, sitting) were then allowed, since the person choosing the
  caption can see the photo. This was tuned on these same six outputs.
- **Daily summary.** Not in this script. The model may only reorder the engine's own list of cats and reasons;
  its answer is bound to cat ids and reason codes. Which path ran in the browser test is recorded below.

**Bottom line for a user:** on this hardware a plain, labelled version is what people will see about half the
time for bios and report wording, and most of the time for captions. The features are built so that this is
safe and visible, not so that it is rare.

---

## 5. Button entry and smart entry on the same tasks

Browser test "the same four tasks by buttons and by smart entry" (`e2e/05-compare.spec.ts`) →
[`e2e-summary.json`](e2e-summary.json)

The script performs each task both ways in the real app, starting from Home, and counts its own taps and typed
characters until the server has saved the log. **No person was timed.** This compares effort in interactions,
not speed, accuracy or preference.

| Task | Sentence used for smart entry | Buttons: taps / characters typed | Smart entry, typed: taps / characters | Smart entry, by voice: taps (counted, not performed) | Rule draft time |
|---|---|---|---|---|---|
| Feed one cat | "Fed Kaya half a can" | 6 / 0 | 6 / 19 † | 7 | 136 ms |
| Leave food, cat not seen | "Left food for Oreo but didn't see him" | 6 / 0 | 5 / 37 | 6 | 119 ms |
| Feed, and flag a limp for follow-up | "Fed Mochi half a can, she's limping" | 10 / 7 | 6 / 35 | 7 | 139 ms |
| Two actions (groomed + water) | "Brushed Ginger and gave her water" | 7 / 0 | 6 / 33 † | 7 | 288 ms |
| **All four** | | **29 / 7** | **23 / 124** | **27** | |

† The sentence did not say whether the cat was seen, so the draft asked and the script answered with one more tap
(included). The 7 characters under buttons are the word "limping" typed into the follow-up note. Every count
starts at Home and ends when the server has saved the log. The voice column is the typed flow's taps with the
typing replaced by Speak and Stop; it was computed, and it assumes the transcript needs no correction — which
section 3 shows is not a safe assumption.

**Reading it.** Across the four tasks, buttons took 29 taps and 7 typed characters; typed smart entry took
23 taps and 124 characters. Smart entry clearly saves taps only on the combined task (feed + concern: 6 against 10);
on the others the difference is one tap or none, and there is a sentence to type. So for a single feeding, buttons are
less effort and cannot mis-read anything. Smart entry earns its place when one sentence carries an action, an
amount and a concern — and by voice, where there is nothing to type. Whether any of this is faster or less
error-prone for real people is a hypothesis for the pilot.

---

## 6. What the browser tests observed with the real models

From the final run ([`e2e-summary.json`](e2e-summary.json)): 48 of 48 passed, one run, on a machine short of memory.

| Feature | What happened in the final run | Earlier full run, same day |
|---|---|---|
| Identify, held-out photo of Kopi | "Kopi" offered as a possible match; first attempt | Same |
| Identify, photo with no cat | "No cat found"; first attempt | Same (in one earlier run under load it needed a retry) |
| Voice note | Transcribed on the first attempt; name corrected with a notice; amount mis-heard (see §3) | "Fedmachi half a can. She is limping." — no correction existed yet |
| Daily summary | **Model's order used**, labelled as such | Fallback: standard order |
| Character bio (Pepper) | **Model's text used**: "Pepper is a grey cat with white paws. Pepper likes quiet corners and comes out at dusk." | Fallback: draft discarded for the word "she" |
| Photo caption ideas (Kaya) | **Fallback**: two standard-wording suggestions | Same |
| Report wording | **Model's text used**: "At about 8pm I saw someone throw a stone at the grey cat near the benches." | Same |

Each of these tests passes whether the model's text or the labelled fallback appears, because both are designed
behaviour; the test records which one it saw, and this table is that record. **A passing test is not a claim
that the model's output was used.** The two columns differ for the summary and the bio: the same feature on the
same day gave the model's text in one run and the fallback in the other.

---

## 7. Limits that apply to all of the above

- One machine, one operating system, CPU inference. Times will differ elsewhere.
- Small sets, written or assembled by the person who wrote the code; several thresholds and rules were tuned on
  the same items they are reported on. Each place this happened is marked above.
- No fairness or robustness analysis (coat colours, lighting, camera quality, accents).
- The grounding check is lexical: it catches added words, not every change of meaning.
