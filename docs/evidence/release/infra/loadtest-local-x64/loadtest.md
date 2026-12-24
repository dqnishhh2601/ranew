# Load run — 2026-12-24T15:57:16.202Z

Target `http://127.0.0.1:3100` · 10 simulated visitors for 600 s · finished 2026-12-24T16:08:29.465Z

A short run on one machine. It shows how this build behaved under this mix; it is not a service-level guarantee.

## Mix

- Page loads: one per visitor every 8 s, rotating Home → cat list → a cat profile (748 in total)
- `/api/revision` polls: every 3 s per visitor (1978)
- Signed-in care saves with a fresh client request id: every 45 s per visitor (130)
- Photo uploads to `/api/identify`: 30 one at a time before the timed phase, then a burst of 20 at once (ginger_01.jpg, 709461 bytes)
- Concurrent moderator reviews: 4 rounds, two moderators deciding the same request at the same moment
- Signed in as: aisha, ben, mei, chitra, devi

## Setup

| Step | Result | Detail |
|---|---|---|
| health | ok | GET /api/health → 200 in 235 ms |
| sign-in | ok | 14 demo sessions |
| cat list | ok | 6 cats for aisha |
| action ids | ok | 10 found in the pages' scripts |
| care save | ok | acknowledged with 1 row id(s) |

## Per route

| Route | Requests | p50 | p95 | Max | Errors | Refused as designed | Statuses |
|---|---:|---:|---:|---:|---:|---:|---|
| ACTION decideVerificationAction | 8 | 27.6 ms | 41.6 ms | 41.6 ms | 0 | 4 | 200×8 |
| ACTION logCareAction | 130 | 36 ms | 62.2 ms | 1251.4 ms | 0 | 0 | 200×130 |
| ACTION logCareAction (setup) | 1 | 65 ms | 65 ms | 65 ms | 0 | 0 | 200×1 |
| ACTION requestVerificationAction | 4 | 64.6 ms | 155.9 ms | 155.9 ms | 0 | 0 | 200×4 |
| GET / | 250 | 65 ms | 131.5 ms | 2763.3 ms | 0 | 0 | 200×250 |
| GET /api/revision | 1978 | 30 ms | 54.7 ms | 2572.4 ms | 0 | 0 | 200×1978 |
| GET /cats | 249 | 48.1 ms | 117.8 ms | 3749.6 ms | 0 | 0 | 200×249 |
| GET /cats/[id] | 249 | 69.6 ms | 157.4 ms | 3734.9 ms | 0 | 0 | 200×249 |
| GET /logs/[id] (after the run) | 131 | 40 ms | 62.1 ms | 236.9 ms | 0 | 0 | 200×131 |
| GET /moderation | 4 | 46.5 ms | 97.9 ms | 97.9 ms | 0 | 0 | 200×4 |
| POST /api/identify (burst) | 20 | 5032.2 ms | 9585.2 ms | 11036.2 ms | 0 | 16 | 200×20 |
| POST /api/identify (first) | 1 | 1894.6 ms | 1894.6 ms | 1894.6 ms | 0 | 0 | 200×1 |
| POST /api/identify (serial warm) | 30 | 2219.9 ms | 3352.4 ms | 3385.1 ms | 0 | 0 | 200×30 |
| POST test-account sign-in | 14 | 15.5 ms | 209.2 ms | 209.2 ms | 0 | 0 | 303×14 |

## Targets

| Route | Target | p95 | Verdict |
|---|---|---:|---|
| ACTION decideVerificationAction | ordinary API p95 ≤ 500 ms | 41.6 ms | met |
| ACTION logCareAction | ordinary API p95 ≤ 500 ms | 62.2 ms | met |
| ACTION requestVerificationAction | ordinary API p95 ≤ 500 ms | 155.9 ms | met |
| GET /api/revision | ordinary API p95 ≤ 500 ms | 54.7 ms | met |
| POST /api/identify (serial warm) | warm single photo p95 ≤ 3 s | 3352.4 ms | missed |

## Photo identification

- First request of the run (reported separately; cold only if the worker had just started): 1895 ms, no_match
- Serial warm requests: 30 requests, p50 2219.9 ms, p95 3352.4 ms, max 3385.1 ms
- Burst: 4 completed, p50 8218.9 ms, p95 11036.2 ms, max 11036.2 ms · outcomes busy×16, no_match×4
- Estimated queue wait in the burst (burst time minus the serial warm p50 of 2219.8977000000014 ms): p50 5999 ms, p95 8816.3 ms, max 8816.3 ms

## Concurrent reviews

4 rounds · 4 decisions recorded · 4 refused because the other moderator got there first (the designed outcome) · 0 rounds skipped · 0 errors

## Saved actions against submitted ids

Checked by: loading each acknowledged log's page as its author and looking for its cat (weaker than a database check: it cannot tell whether an unacknowledged request was saved)

- Submitted 131, acknowledged 131, confirmed saved 131
- Acknowledged but not found afterwards (lost writes): 0
- Not acknowledged and not saved: 0 · not acknowledged but saved: 0 · not acknowledged, could not be checked: 0
- Duplicate request ids sent by the tool: 0 · row ids shared across requests: 0
- Verdict: consistent

## Memory and CPU

Sampled on win32 x64, 12 CPUs, 15.7 GiB (the machine running this tool) (93 samples).

- Whole host: 16108 MiB total, lowest available 603 MiB, highest swap in use —
- CPU busy: mean 66.8%, max 100%
- Peak combined resident memory of the sampled processes: 1114 MiB (PostgreSQL's shared memory is counted once per process, so this is an upper bound)

| Process group | Most processes | Peak resident | At the end |
|---|---:|---:|---:|
| node: inference worker | 2 | 398 MiB | 96 MiB |
| node: next server | 1 | 323 MiB | 240 MiB |
| node: other | 9 | 283 MiB | 179 MiB |
| postgres | 20 | 322 MiB | 243 MiB |
