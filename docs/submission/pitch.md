# Ranew — pitch

**One line:** Ranew is a shared field guide for a neighbourhood's community cats: who has eaten, who hasn't been seen, and who needs a second look — with the sensitive details kept to the people who should have them.

## The problem

Community cats are looked after by a few neighbours who rarely see each other. Coordination lives in memory and chat scroll. Nobody can tell at a glance whether a cat was fed today, when she was last seen, or whether someone is already checking on that limp. And when something worrying happens, the only channel is a group chat — public, emotional and easy to get wrong.

## What we built

A mobile-first web app with three layers, all working end to end:

1. **The care loop.** Log a feed in three taps. Every member's Today screen updates within seconds. One status engine with rules anyone can read: no feeding logged since local midnight; not seen for 72 hours; an open follow-up.
2. **AI that suggests, people who decide.** Photograph a cat and get up to three *possible matches* from your neighbourhood's own photos, never a verdict. Say "Fed Mochi half a can, she's limping": a speech model writes it down, fixed rules turn it into an editable draft, and the limp is offered as a separate follow-up, never silently logged. Bios, captions and report wording are built only from facts already in the record and are discarded if the model adds a word that isn't.
3. **Community with care.** A photo feed, private concern reports with a moderator workflow, caretaker verification that gates exact locations, and duplicate-profile merging that either fully happens or doesn't.

## Why it is "AI for social good" and not AI for its own sake

- Every AI output is a suggestion with a visible confirm step. No model can write to the database.
- All models run **on the server's own CPU** (speech-to-text, image encoder, a small language model). No neighbour's words, voice or photos are sent to an outside AI service.
- When a model is slow, off or wrong, the app says so and carries on with a plain, labelled fallback. Tests prove each of those paths.
- We measured it and kept the unflattering parts: cats from outside the neighbourhood still get a suggestion one time in five; the speech model mis-heard a cat's name; and a language model we added to smart log made its drafts worse on every count, so we switched it off and said so in the app.

## What is honest about its limits

Fictional demo data, no real users, no live deployment, exploratory accuracy numbers on a small licensed photo set, English only. The evidence folder lists exactly what was tested and how.

## Ask

A community cat welfare group willing to try it with one estate for four weeks, with us listening more than building.
