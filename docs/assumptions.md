# Assumptions

Decisions taken where the brief left room, so a reviewer can disagree with them explicitly.

| # | Assumption | Effect |
|---|---|---|
| 1 | "Equivalents are fine" covers replacing Supabase with plain PostgreSQL + local auth + local storage when Supabase cannot be run. | Stack differs from the default; security design is the same. |
| 2 | A person belongs to one neighbourhood at a time. | One active membership, enforced by a unique index. Moving house means leaving and joining. |
| 3 | Joining requires an invite code issued by an operator. There is no open sign-up to a neighbourhood. | Keeps strangers out by default; needs an operator to start a neighbourhood. |
| 4 | "Not seen" means no log with "I saw the cat" for 72 hours; "No feeding" means no Fed log since midnight in the neighbourhood's own time zone (demo: Asia/Singapore). Voided logs do not count. | One engine (`src/lib/status.ts`), used everywhere. |
| 5 | A manual log from a cat's card assumes you saw the cat (pre-selected, shown in the review line, one tap to change). A smart-log draft assumes nothing: if the words don't say, the person must choose. | Fewer taps for the common case; no silent "seen" from free text. |
| 6 | A feed can be logged without seeing the cat ("left food"). It does not update "last seen". | Separates feeding from sightings. |
| 7 | Moderators are appointed by an operator, not elected in the app. | No in-app path to become a moderator. |
| 8 | Verification is a moderator's judgement about a person; the app records the decision and reason, not identity documents. | No document upload. |
| 9 | The reporter of a concern does not see the exact place repeated back unless they are a verified caretaker. | Literal reading of "report access AND verified". |
| 10 | One flag is enough to hide a shared photo pending review. | Protective default; open to abuse (see risks). |
| 11 | A photo meant for the feed is refused (not stored) when a person is detected in it. If the check itself is unavailable, the upload continues and the owner is told it was not checked. | Detector-dependent; the owner must also confirm they checked the photo, and anyone can flag it. |
| 12 | Local, small models are an acceptable way to meet "real AI" when no provider key exists and data must not leave without consent. | Slow; fallbacks appear often on weak hardware. |
| 13 | "Daily summary" must never contain anything the status engine didn't produce, so the model may only order the lines and offer one lead sentence. | The summary is correct by construction. |
| 14 | English only. | Guard patterns, smart-log rules and speech model are all English. |
| 15 | Demo accounts sign in with one tap when `DEMO_MODE=1`; there are no shared demo passwords in the repository. | Demo mode must be off for real use. |
| 16 | "Real AI" in smart log is satisfied by real speech-to-text; the sentence-to-draft step may be fixed rules if rules measure better. | The language model's second opinion was measured, made drafts worse and is off by default. The draft is labelled as rule-made. |
| 17 | Correcting a mis-heard cat's name in a voice transcript is acceptable if the change is shown to the person before anything is drafted. | Voice notes are snapped onto the neighbourhood's own cat names, visibly; typed text is never altered. |
| 18 | A draft bio may have "she" or "he" replaced by the cat's name when nobody recorded the cat's sex. | The model's text is edited mechanically in that one way before it is checked and shown. |
