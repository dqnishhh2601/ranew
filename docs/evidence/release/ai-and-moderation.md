# What is a learned model, what is a rule, and what a person decides

Written 24 December 2026 for the Yishun release. Everything here describes the default profile
(`AI_WRITING=0`, `RANEW_MODELS="embed detect asr"`).

| Feature | What does the work | Who decides | Where it runs |
|---|---|---|---|
| Identify (photo → possible matches), **experimental** | **Learned models**: an object detector finds the cat, an image encoder turns the crop into a vector, and the vector is compared with up to three reference vectors per cat in the neighbourhood | The person picks a match, says none of these, or adds a new cat. Nothing is linked or logged until then. Finding a cat by name is the primary route | Ranew's own worker process |
| "Is there a person in this photo?" before sharing | **Learned model** (the same detector) | A flagged photo is not shared; the owner can still keep it private | Ranew's own worker |
| Voice note → text | **Learned model** (speech-to-text) | The person edits the text before anything is drafted from it | Ranew's own worker |
| Smart log ("Fed Mochi half a can, she's limping") | **Rules** (fixed patterns for actions, amounts, negation, plans) | The person confirms each action; a concern is offered separately | App server |
| Needs help, the order of cats, the map position | **Rules** (open follow-up, 72 hours unseen, no feed by midday; latest direct sighting) | A person acts on the prompt | Database + app server |
| Text screening before anything is shared | **Rules**: patterns for coordinates, links, phone numbers/emails/handles, unit addresses and accusation words. Enforced again by a database trigger, so a direct write is refused too | The author is told why and can reword, or send it privately as a report | App server + database |
| Photo flags | **A person** flags; one flag hides the photo | A moderator restores or removes, with a reason, audited | — |
| Reports, verification, merges, Fieldbook reviews | **People** | Moderators; never the person whose own request or answer it is | — |
| Bio drafts, caption ideas, report wording | **Off by default.** With `AI_WRITING=0`: plain assembled text and rule-based removal of judgement words, labelled as such. With `AI_WRITING=1`: a small language model, each output checked word by word against the supplied facts and replaced by the plain version if it adds anything | The person edits and approves | Ranew's own worker (opt-in) |

No private report text, evidence photo or exact location is ever given to a model.

## Photo matching: tested on unseen cats, and it is experimental

The full record is in [`docs/evidence/reid/`](../reid/): `report.md` (results), `limitations.md`, `frozen.json`
(what was fixed before the final photographs were opened), `recommendation.md`, and `gate-check.json` (written
by `npm run reid:check`, which fails if the app's settings or wording drift from what was tested).

**The test.** A public, individually labelled set of cats (Cat Individual Images, CC BY 4.0 as declared by its
uploader; no photograph from it is in this repository). Photographs were grouped into capture sessions and the
split was made by session before any model ran. Thresholds were chosen on a development part and frozen. The
final part was then scored once: a gallery of 84 cats, 73 photographs of 26 enrolled cats from sessions that
contribute no reference, and 93 photographs of 93 cats with no reference at all.

**The result for the settings the app ships** (this encoder unchanged, three references per cat, floor 0.815):

| Target fixed in advance | Required | Measured | |
|---|---|---|---|
| A known cat's true match is offered (nothing offered counts as a miss) | at least 80% | 23.3% (17 of 73) | missed |
| A cat that is not enrolled is offered a match | at most 10% | 10.8% (10 of 93) | missed |
| The top "accepted" answer is right | at least 90% | 100% (6 of 6) | met |
| Share of known-cat photos that are "accepted" | at least 60% | 8.2% (6 of 73) | missed |

With no threshold at all the true cat is among the nearest three for 89.0% (65 of 73) and first for 69.9%
(51 of 73); a colour-histogram baseline manages 35.6% and 12.3%. So the encoder ranks cats well. What it cannot
do is tell a cat it knows from one it has never seen: the two score ranges overlap, and no threshold fixes that.

**What changed in the app because of it.**

- The floor went from 0.62 to 0.815. At 0.62 the same test offered a match for **86 of the 93** unknown cats.
- At most three reference photographs per cat take part (migration 0009). With every reference admitted, a
  much-photographed cat won more often by numbers alone.
- The "Closer match" label is gone: 3 of the 9 photographs that earned it were cats not enrolled at all. Every
  offer is a "Possible match".
- Below the floor the app says "No clear match" and lists the nearest cats under "Similar-looking cats, not a
  match", because the ranking is useful to a person comparing markings even though the score is not.
- The Identify page puts finding a cat by name first, labels photo matching "Experimental" and states the
  measured rates in plain words. "How Ranew helps" says the same.
- A mean-centring step that looked better on development data was frozen as the primary candidate and did not
  hold up on the final part (20.5% against 23.3%), so it was not adopted.

**On the demo's own fictional cats** (a far easier setting: six cats and clear stock photographs), with the same
settings, read off the app's own pipeline: of the 10 held-out photographs of Mochi, Pepper and Kaya, 1 is offered
as a possible match (Pepper), 6 get "No clear match" with the right cat listed first, 1 shows three cats and the
app asks which one is meant, and in 2 the detector finds no cat. None of 30 photographs of cats that are not
enrolled is offered a match. That describes the demo; it is not an accuracy figure.

**What this does not tell you.** Nothing was measured on Yishun's cats, outdoors at dusk, or over months; see
`limitations.md`. The earlier figures in `docs/evidence/model-evaluation.md` section 1 and
`identify-eval.json` came from the demo's six cats with the old floor and are superseded by this test.

## What was removed or switched off in this release, and why

- **Model-ordered daily summary: removed.** Home's order comes from the rules alone. How often the model's
  order was accepted was never measured (`docs/evidence/model-evaluation.md` says so); the screen had to
  explain itself with boilerplate; and nothing on the map may wait on a language model.
- **Generative writing help: off by default**, behind `AI_WRITING`. It is the largest resident memory cost and
  the least reliable feature: in the earlier measurement of bio, caption and report drafts, the plain labelled
  version was what people saw about half the time on this hardware. It was kept as an opt-in rather than deleted because the team asked earlier to be
  able to keep the language model; turning it on is one setting plus one model download.
- The language model is not downloaded or loaded in the default profile.

## 6B: a trained text classifier for moderation

**Not built. Status: not attempted beyond rules, by decision.** A classifier needs labelled examples of benign,
risky and ambiguous neighbourhood text, including Singlish and quoted abuse, that we are permitted to use. None
exists for this project, and writing synthetic examples and then reporting precision and recall on them would
be a measurement of our own imagination. So:

- the shipped screening is the rule set above, and the app's wording says "fixed rules" and "simple checks",
  never "AI moderation";
- anything a person flags goes to a human moderator;
- no image moderation is claimed from the cat encoder. The only image check is "a person was detected".

What would change this: a few hundred real, consented, labelled messages from a pilot neighbourhood.

## 6C: adaptive "overdue" thresholds

**Disabled; nothing implemented beyond the fixed thresholds.** The comparison needs genuine sighting and
feeding history per cat. The only history in this repository is seeded demo data, whose intervals were chosen
by us. Evaluating a threshold on it would prove nothing. The fixed rules stay (72 hours without a confirmed
sighting; no feed logged by a configurable local hour, noon by default), and both are configuration, not code.

What would change this: at least eight weeks of real logs for at least ten cats, evaluated in time order with a
cold-start fallback, measuring false prompts and time to the next confirmed sighting.
