# Impact and ethical pilot plan

Ranew has not been used by a real neighbourhood. Everything below is a plan and a set of hypotheses. There are no users, testimonials, outcome figures or partnerships to report, and none are implied.

## The problem, stated carefully

In many housing estates a handful of residents feed and watch over free-roaming community cats. The coordination usually lives in one person's memory or a chat group. From that we assume (unverified — these are the things a pilot must check):

- cats get fed twice on some days and missed on others, because nobody can see what has already been done;
- a cat that stops appearing is noticed late, because "has anyone seen her?" depends on someone asking;
- a worrying observation gets lost in chat scroll, or is posted in a way that accuses a neighbour in public;
- exact feeding spots, shared too widely, can expose cats to people who want to harm or remove them.

## What Ranew changes

| Need | What the product does | What it deliberately does not do |
|---|---|---|
| "Has she eaten today?" | One shared record per action, a status engine with stated rules (no feeding logged since local midnight; not seen for 72 hours), visible to all members within seconds. | Does not infer hunger or health. A missing log is shown as a missing log. |
| "Which cat is this?" | Photo similarity against the neighbourhood's own confirmed photos, up to three candidates, always with "none of these". | Never asserts identity; nothing is linked until a person confirms. |
| "I noticed something" | An observation becomes an open follow-up one neighbour can pick up. A serious concern goes privately to moderators. | Does not diagnose, does not accuse, does not contact authorities. |
| Protecting cats and people | Exact spots only for verified caretakers. Shared text and photos screened for addresses, contact details, faces and accusations. | Does not collect device location. No public pages. |

## Who could be harmed, and the mitigations built in

| Risk | Mitigation in the build | Residual risk |
|---|---|---|
| Location data reaches someone hostile | Separate restricted table; verified-only; immediate revocation; EXIF/GPS stripped from every upload; no map. | A verified caretaker can still misuse what they see. Verification is a human judgement. |
| A neighbour is accused in public | Shared text guard (database-level), private report channel, neutral-wording helper that keeps the original. | The guard is pattern-based and English-only; it will miss creative phrasing. |
| A wrong "match" leads to a wrong action | Candidates only, uncertainty wording, confirmation step, reference photos shown for comparison. | Cats that are not in the neighbourhood at all are sometimes offered as possible matches (7 of 35 in the evaluation). People may over-trust a suggestion. |
| A report is mishandled | Reason required for every status change, audit log, notes separate from reporter updates, no self-approval. | Moderators are volunteers; response time is not guaranteed and the app says so. |
| AI text invents facts | Models only reorder or rephrase facts the app already holds; outputs are checked word-by-word and discarded if they add anything. | The check is lexical: it catches new words, not every subtle change of meaning. |
| People in photos | Uploads with a detected person are not stored for sharing; owner must confirm they checked; one flag hides a photo. | The detector misses small or partial figures. |

## Pilot proposal (not started)

1. **Find one willing group** of 5–15 existing caretakers through a community cat welfare organisation, with a named moderator who is not the developer.
2. **Informed consent** in plain language before sign-up: what is stored, who sees it, how to leave, how to have data deleted. No minors.
3. **Run for four weeks** with the AI features that depend on the small language model switched to their fallbacks unless the hosting machine is fast enough; Identify and voice notes on.
4. **Weekly 20-minute check-in** with the moderator. Stop immediately if anyone reports harm, harassment or a location leak.
5. **Exit:** export or delete the neighbourhood's data at the group's choice.

### What would be measured

Nothing below has been measured with real people. The demo data is simulated; the only measured results in this repository are the model evaluations and test runs in `docs/evidence/`. Everything here is a definition, so that a pilot's numbers mean one thing.

**Observation window:** each calendar week of the pilot (Monday 00:00 to Sunday 24:00 in the neighbourhood's time zone), reported per week and for the four weeks together. Week 1 is reported but treated as a settling-in week.

| Measure | Numerator | Denominator | Source in the app | What it cannot tell us |
|---|---|---|---|---|
| **Time to identify and log** | Median seconds from starting an Identify attempt to the same person's next saved care log for the confirmed cat, when that log comes within 10 minutes | Identify attempts in the window that ended in a confirmed cat *and* a log within 10 minutes. Attempts that ended in "none of these", no candidates, or no log are reported separately as counts, not dropped silently. | `metric_events` (`identify_started`, `identify_confirmed`, timestamps per person) joined to `care_logs.recorded_at`. The join is defined here but **no report screen computes it yet** — it is one SQL query for whoever runs the pilot. | Whether the confirmed cat was the right cat. Whether a paper note would have been faster. |
| **Follow-ups resolved** | Follow-ups opened in the window that reached `resolved` within 7 days of being opened | All follow-ups opened in the window (those opened in the last 7 days of the pilot are excluded from both, because they have not had 7 days) | `follow_ups` and `follow_up_events` | Whether the cat was actually better. "Resolved" means a neighbour recorded an outcome, nothing more. |
| **Time to first response** | Median time from a follow-up being opened to the first "I'll check" by someone other than the opener; and, separately, from a private report being submitted to its first status change by a moderator | Follow-ups (or reports) opened in the window. Items with no response by the end of the window are counted and reported as "no response yet", not averaged in. | `follow_up_events`; `report_status_history` (moderators only — report timings are shared with the pilot group only as a single median, never per report) | Whether the response was adequate. |
| **Repeat-feeding warnings acknowledged** | Times a person saved a feeding while the form was showing "fed recently by a neighbour" (`repeat_feed_logged_anyway`) | Times that warning was shown (`repeat_feed_warning_shown`) | `metric_events`; visible to moderators as counts | **This does not measure overfeeding or avoided overfeeding.** A person who backs out may have fed the cat anyway and not logged it; a person who saves may have given a small top-up. It measures only whether the warning is noticed and what people then do in the app. |

Supporting counts (already shown to moderators for their own neighbourhood): smart-log drafts made and saved, Identify outcomes, how often summaries came from the model versus the template, captions suggested versus used.

Asked of people, because counts cannot answer these: Did it reduce chat-group noise? Did anyone feel watched or accused? Did anything about the app make a cat less safe? Did you stop logging, and why?

**What will not be claimed from these numbers:** improved animal health, fewer overfed or underfed cats, or time saved compared with before — there is no baseline measurement and no clinical observation in this design. No interviews with caretakers have taken place; if any are held during a pilot they will be documented with date, consent and notes before being cited.

### What would count as failure

- Any incident where exact locations or a report reached someone who should not have seen them.
- Caretakers logging for the app's sake rather than the cats' (logging feels like a chore; usage drops after week one).
- Suggestions trusted over people's own eyes (confirmed matches later corrected at a high rate).

## Beyond a pilot

Things a real deployment needs that this build does not have: hosting with backups and monitoring, an email provider for account recovery, a data-protection review for the jurisdiction (in Singapore, the PDPA), moderator onboarding material, languages other than English, and a way for a welfare organisation to receive referrals that people choose to make. None of these is claimed as done.
