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
| A wrong "match" leads to a wrong action | Candidates only, uncertainty wording, confirmation step, reference photos shown for comparison. | Lookalike cats can outrank the right one (see the evaluation). People may over-trust a suggestion. |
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

Counted automatically, content-free (`metric_events`, moderators can see their own neighbourhood's totals):

- days on which every cat had a feeding logged; number of duplicate feeds within two hours;
- time from a follow-up being opened to someone claiming it, and to resolution;
- share of Identify attempts where a person confirmed a candidate, chose "none of these", or abandoned;
- share of smart-log drafts saved unchanged versus edited;
- how often AI features fell back to templates.

Asked of people (because counts cannot answer these): Did it reduce chat-group noise? Did anyone feel watched or accused? Did anything about the app make a cat less safe?

### What would count as failure

- Any incident where exact locations or a report reached someone who should not have seen them.
- Caretakers logging for the app's sake rather than the cats' (logging feels like a chore; usage drops after week one).
- Suggestions trusted over people's own eyes (confirmed matches later corrected at a high rate).

## Beyond a pilot

Things a real deployment needs that this build does not have: hosting with backups and monitoring, an email provider for account recovery, a data-protection review for the jurisdiction (in Singapore, the PDPA), moderator onboarding material, languages other than English, and a way for a welfare organisation to receive referrals that people choose to make. None of these is claimed as done.
