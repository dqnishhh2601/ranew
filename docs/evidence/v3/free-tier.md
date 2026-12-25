# Free-tier ledger (v3)

**Status: Not deployed. No Oracle account exists. ARM64 not tested: an x86 laptop run is not Oracle validation.**

Written 25 December 2026. Everything below is arithmetic on a plan, read from the files in this repository.
Nothing was created, signed in to or changed in any cloud, and nothing here costs anything.

## 1. The allowance this project works to

| Allowance | Per | Figure |
|---|---|---|
| Ampere A1 OCPU-hours | month, whole tenancy | **1,500** |
| Ampere A1 memory GB-hours | month, whole tenancy | **9,000** |
| Boot + block volume storage | at any moment, whole tenancy | **200 GB** |

These are the figures the project's brief fixes. Older material quotes 3,000 OCPU-hours and 18,000 GB-hours;
those are not used anywhere in this plan. The same three numbers are `WORKING_CEILING` in
`scripts/lib/oci-budget.ts`. `docs/evidence/release/infra/oracle-limits.md` records a reading of Oracle's
page on 24 December 2026 that gave the same figures; this ledger did not read the page again, and no figure
has ever been compared with a real tenancy's Limits screen, because there is no tenancy.

## 2. The planned shape

| Item | Plan | Where it is written |
|---|---|---|
| Instances | **one** `VM.Standard.A1.Flex`, **2 OCPU, 12 GB**, existing 24 hours a day | `docs/deploy-oracle.md` section 4; `docs/evidence/release/infra/preflight-example-pass.input.json` |
| Storage | **one 100 GB boot volume**, default performance (10 VPUs per GB); no block volume | `docs/deploy-oracle.md` section 4 |
| Image | Ubuntu 24.04 for aarch64 | `docs/deploy-oracle.md` section 4; `deploy/oracle/setup.sh` |
| Network | one virtual cloud network (public subnet, internet gateway, security list) and the instance's ephemeral public IPv4 address | `docs/deploy-oracle.md` section 4; `preflight-example-pass.input.json` |
| Everything else in the tenancy | nothing: no second instance, no reserved IP, no load balancer, no managed database, no object storage, no volume backups. A budget alert as a tripwire only | `docs/deploy-oracle.md` sections 1, 4 and 14 |

The runbook, the two worked preflight examples, the service units ("a 2-core host") and the PostgreSQL
settings ("a 2-core, 12 GB host") all describe this same shape. The documents do not disagree about it.
Where they disagree about other things is listed in section 7.

## 3. Arithmetic for a 31-day month (the worst case)

An instance uses its allowance for every hour it exists, running or stopped.

```
hours in the month      31 days × 24 h                 =   744 h
OCPU-hours              2 OCPU × 744 h                 = 1,488      allowance 1,500   left    12   (99.2% used)
GB-hours                12 GB × 744 h                  = 8,928      allowance 9,000   left    72   (99.2% used)
boot + block storage    1 × 100 GB                     =   100 GB   allowance   200   left   100   (50% used)
```

Verdict: **within all three allowances, with almost nothing to spare on compute.**

All four month lengths, same shape:

| Days | Hours | OCPU-hours used | Left of 1,500 | GB-hours used | Left of 9,000 |
|---:|---:|---:|---:|---:|---:|
| 28 | 672 | 1,344 | 156 | 8,064 | 936 |
| 29 | 696 | 1,392 | 108 | 8,352 | 648 |
| 30 | 720 | 1,440 | 60 | 8,640 | 360 |
| **31** | **744** | **1,488** | **12** | **8,928** | **72** |

What the 31-day margin allows, and what it does not:

- 12 OCPU-hours ÷ 2 OCPU = 6 hours, and 72 GB-hours ÷ 12 GB = 6 hours. A replacement instance of the same size
  may exist beside the old one for **at most 6 hours in a 31-day month**. Six hours lands exactly on both
  allowances (1,500 and 9,000); seven hours is 1,502 and 9,012, over both.
- Nothing else fits beside it for a whole month. The smallest A1 instance, 1 OCPU / 6 GB always on, adds
  744 OCPU-hours and 4,464 GB-hours: 2,232 and 13,392 in total, over both allowances. Even in February
  (28 days) the total is 2,016 and 12,096.
- An instance that someone else already runs in the tenancy draws on the same allowance. A quarter of an hour a
  day of a 1 OCPU / 6 GB instance in a 31-day month is 7.75 OCPU-hours and 46.5 GB-hours, leaving 4.25 and 25.5.
- Storage: a second 100 GB boot volume during a replacement brings the total to exactly 200 GB, which is
  allowed; one more GB anywhere is not.

These figures are not typed in by hand twice. `monthlyAllowance()` in `scripts/lib/oci-budget.ts` computes
them and `tests/unit/free-tier-allowance.test.ts` asserts each one, including exactly-at-the-cap (passes) and
one unit over each cap (fails, naming the allowance):

```
npx vitest run -c vitest.pure.config.mts tests/unit/free-tier-allowance.test.ts
```

Result on 25 December 2026: 35 tests, 35 passed. The dated preflight (`evaluatePreflight`, 62 tests in
`tests/unit/oci-preflight.test.ts`) gives the same 1,488 and 8,928 for December 2026, and one of the 35 tests
checks that the two agree.

This ledger checks three allowances. It does not replace the preflight, which also refuses anything unknown,
stale, billable, outside the home region or not marked Always Free, and which knows that an Always-Free-only
tenancy can hold only 2 OCPU / 12 GB at once (so on such an account the 6 hours of overlap above are not
available at all: the old instance has to be terminated first).

## 4. Every always-on process and its expected memory

All on the one instance. **These are limits and planning figures from the deployment files, not measurements:
no part of this has run on the target.** MiB = 1,048,576 bytes.

| Process | Runs as | Started by | Hard limit | Soft limit | Planned at |
|---|---|---|---:|---:|---:|
| Web app | Node.js, `next start` on 127.0.0.1:3000, JavaScript heap capped at 768 MiB | `deploy/oracle/ranew-web.service` | 1,536 MiB | 1,200 MiB | 1,536 MiB |
| AI worker | Node.js with ONNX Runtime (`tsx worker/server.ts`) on 127.0.0.1:8791; photo models and speech-to-text on disk, language model off | `deploy/oracle/ranew-worker.service` | 3,072 MiB | 2,560 MiB | 3,072 MiB |
| PostgreSQL 18 | 512 MB shared buffers, at most 40 connections, 8 MB work memory | distribution unit + `deploy/oracle/postgresql-ranew.conf` | none | none | 1,250 MiB |
| Caddy | HTTPS in front of the web app | distribution unit + `deploy/oracle/caddy-ranew.conf` | 256 MiB | 192 MiB | 256 MiB |
| System | kernel, systemd, journald (journal capped at 500 MB on disk), SSH | Ubuntu | none | none | 500 MiB |
| **Total, every service at its limit** | | | | | **6,614 MiB = 6.46 GiB** |

```
1,536 + 3,072 + 1,250 + 256 + 500 = 6,614 MiB        6,614 ÷ 1,024 = 6.46 GiB
target 8 GiB = 8,192 MiB                             8,192 − 6,614 = 1,578 MiB to spare
```

Not always on, but they add to the total while they run:

| Process | When | Limit | Total while it runs |
|---|---|---:|---:|
| Backup (`ranew-backup.service`, started by `ranew-backup.timer`) | once a day at 19:15 UTC | 512 MiB | 6,614 + 512 = 7,126 MiB = 6.96 GiB: under 8 GiB |
| A deploy: `npm ci`, `next build`, one test run of each model | by hand | not capped; the runbook estimates 2 to 2.5 GiB | 6,614 + 2,048 = 8,662 MiB (8.46 GiB) to 6,614 + 2,560 = 9,174 MiB (8.96 GiB): **over the 8 GiB target**, under the instance's 12 GB |

The AI worker is a Node.js process, not Python. Python appears in this repository only in the offline
evaluation scripts under `eval/reid/v2/`, which are never deployed.

The one existing measurement is from a development laptop (x64 Windows, 24 December 2026,
`docs/evidence/release/infra/loadtest-local-x64/loadtest.md`): the sampled processes peaked at 1,114 MiB
together under 10 simulated visitors. It says nothing about ARM64 and included unrelated Node processes on
that machine. A new run is taken with `scripts/load/run.ts` (section 6), which counts only the three service
processes.

## 5. What is not used

| Not used | Why it matters | Where that is enforced or written |
|---|---|---|
| A paid account (Pay As You Go) or any paid upgrade | on a paid account everything above the allowance is charged automatically | runbook section 1: "Do not upgrade"; the preflight warns on any account type other than Always Free |
| Anything that exists only during a free trial or runs on trial credits | credits hide usage above the allowance until they run out | the preflight ignores credits and warns on a trial account |
| A metered fallback of any kind | a fallback that bills per use is a cost that appears only on a bad day | there is none: when the worker is down, busy or switched off the app shows its manual path; `AI_PROVIDER` is `local` or `off`, and both service units deny all network except loopback (`IPAddressDeny=any`) |
| A hosted AI API or API key | per-request cost | models run in the worker on the instance; weights are downloaded once at deploy time |
| A second instance, the AMD micro instances, autoscaling | compute hours | one instance only (section 2) |
| Block volumes, Oracle volume backups | the 200 GB and 5-backup allowances | backups are folders on the boot volume, copied off by an operator; 0 Oracle volume backups |
| Object Storage | 20 GB allowance; not needed | photos and backups are files on the boot volume |
| Load balancer, reserved public IP, managed database, DNS zones, email delivery | each is either metered or not clearly free | Caddy on the instance terminates TLS; the IP is ephemeral; PostgreSQL runs on the instance; password-reset links go to an operator outbox |
| A paid domain, a CDN, a map or tile service, hosted fonts, hosted monitoring | external cost or dependency | runbook sections 2 and 14: only free ways to name the site are considered (none tried yet); the map is one static file built from OpenStreetMap data; fonts are bundled; monitoring is `ops.sh status` |
| Artificial activity to avoid idle reclamation | it would misuse the free service | runbook section 9 |

## 6. Load and memory: how the evidence is taken, and the two runs

```
npx tsx scripts/load/run.ts                                 # 10 visitors for 10 minutes against http://localhost:3200
npx tsx scripts/load/run.ts --smoke http://localhost:3000   # about a minute: checks the script, measures nothing
```

It signs in a caretaker ("Continue as Ben" and the other demo accounts) and guests ("Play as guest") over plain
HTTP, runs 30 warm single-photo caretaker scans and the five guest samples, then a mixed phase (page loads,
`/api/health`, `/api/revision`, paired guest and caretaker scans), and samples the resident memory of the
web server, the AI worker and PostgreSQL, found by the ports they listen on. It prints three lines against the
targets (services under 8 GiB, API p95 under 500 ms, warm single-photo scan p95 under 3 s) and writes
`docs/evidence/v3/load/<UTC timestamp>.json`. Guest scans refused by the app's own limits are counted as
"limited", separately from failures.

**Two full runs were made on 25 December 2026**, one with the game on and one with `FIELDBOOK=0`, each against a
fresh production build (`next start`) with a freshly seeded demo database, the AI worker and PostgreSQL on the same
laptop. Server build `1d4a134` plus the uncommitted fixes that became the next commit. Both are x64 Windows runs:
**they are not Oracle validation**, and the script says so in its output and in each file.

| | Game on | Game off |
|---|---:|---:|
| File in `docs/evidence/v3/load/` | `2026-12-25T07-53-33Z.json` | `2026-12-25T08-07-31Z.json` |
| Requests (failed) | 3,456 (0) | 3,453 (0) |
| Refused by the per-guest scan limit, as planned | 10 | 10 |
| API p95, `/api/health` and `/api/revision` (target under 500 ms) | **149 ms: pass** | **237 ms: pass** |
| Page loads p95 | 405 ms | 523 ms |
| Warm single-photo scan, one at a time: p50 / p95 (target p95 under 3 s) | 3.10 s / **3.88 s: fail** | 2.34 s / **3.15 s: fail** |
| Paired scans in the mixed phase, caretaker p95 / guest p95 | 6.68 s / 6.80 s | 8.37 s / 8.02 s |
| Peak resident memory, three services together (target under 8 GiB) | **0.82 GiB: pass** | **0.81 GiB: pass** |
| of which web server / AI worker / PostgreSQL | 275 / 389 / 273 MiB | 265 / 496 / 297 MiB |
| Least free memory on the laptop during the run | 0.52 GiB of 15.7 | 0.38 GiB of 15.7 |

How to read it:

- **Memory and API latency meet their targets in both runs. The warm-scan target is missed in both** (3.88 s and
  3.15 s against 3 s). A scan is one detection and one embedding on the CPU; nothing in it was tuned for this run,
  because changing the image pipeline would change recognition results and would need its own evaluation.
- **The game makes no measurable difference.** The two runs differ by less than they would from one run to the
  next on this laptop (the game-on run was the faster one for API calls and the slower one for single scans).
  The game adds no model call and no background work; a scan does the same thing with it on or off.
- **The memory figure is a floor, not a ceiling.** The laptop was nearly out of free memory during both runs
  (other programs were open), and Windows trims resident pages from idle processes when that happens. The planning
  figure in section 4 (about 6.5 GiB with the language model loaded) is unchanged by this. The language model and
  speech model were not loaded in these runs (`RANEW_MODELS` was `embed detect`).
- In the game-off run three scheduled steps were skipped because the previous request of that kind had not
  finished: the server was slower than the schedule at those moments.

The script itself was checked with `--smoke` (a few scans, then a 30-second mixed phase with 2 visitors) against
the development server on the laptop, twice. **These two runs show that the script works end to end. They are not
performance evidence**: a development server compiles pages on demand, the laptop is x64 Windows, and another
CPU-heavy job was running. The script says so itself in its output and in each file (`evidence.performanceEvidence: false`).

| Started (UTC) | File in `docs/evidence/v3/load/` | Requests | Failed | Limited | Game |
|---|---|---:|---:|---:|---|
| 24 Dec 2026 21:28 | `2026-12-24T21-28-34Z-smoke.json` | 44 | 0 | 0 | on |
| 24 Dec 2026 21:36 | `2026-12-24T21-36-16Z-smoke.json` | 55 | 0 | 0 | on |

What the two runs do establish: both sign-ins work over plain HTTP; caretaker uploads, guest uploads and all five
guest samples went through the matcher; the three services were found by their ports (web 3000, worker 8791,
PostgreSQL 54329) and sampled; the JSON was written. What they do not establish: no guest scan was refused in
either run (the server was too slow to reach a guest's seventh scan in 30 seconds), so the "limited" count has so
far been exercised by unit tests only (`tests/unit/load-run.test.ts`, 44 tests).

Whatever a laptop run shows, it does not validate the Oracle host: different CPU architecture, 2 cores instead
of 12, and a different operating system. The memory sampler's Linux path (`/proc`, `ss`) has never been executed.

## 7. Where the documents disagree

None of these changes the arithmetic above. They are recorded so nobody quotes the wrong one.

| Topic | One place says | Another says | Which is right |
|---|---|---|---|
| Whether the earlier load tool was ever run | `docs/deploy-oracle.md` sections 13 and 15: "It has not been run against any server", "UNVERIFIED" | `docs/release-checklist.md` R-O4 and `docs/evidence/release/infra/loadtest-local-x64/`: run on 24 December 2026, 3,069 requests | It was run, on the laptop. The runbook was not updated afterwards |
| Steady-state memory total | `docs/deploy-oracle.md` section 12: "about 6.6 GiB" | the rows of that same table add to 6,614 MiB, which is 6.46 GiB | 6.46 GiB (6.6 is 6,614 ÷ 1,000). Both are under 8 GiB |
| PostgreSQL memory | `deploy/oracle/postgresql-ranew.conf`: "Worst case stays near 1 GB" | `docs/deploy-oracle.md` section 12: "planned at about 1,250 MiB" | Neither is measured. This ledger uses the larger |
| Name of the language model in `RANEW_MODELS` | `.env.example`: add `"text"` | `deploy/oracle/ranew.env.example`, `deploy.sh`, `ops.sh` and `worker/pull.ts`: `llm`; `deploy.sh` stops on any other word | `llm`. The comment in `.env.example` is wrong; nothing reads `RANEW_MODELS` in local development, so it has had no effect |
| Month lengths the preflight is tested for | `docs/release-checklist.md` R-O1: "28, 30 and 31-day months" | `tests/unit/oci-preflight.test.ts`: 28, 29, 30 and 31 | The tests cover all four |
| What the AI worker is written in | the task brief for this ledger called it "the Python AI worker" | `worker/server.ts`, `deploy/oracle/ranew-worker.service` | Node.js |

## 8. What is still open

| Item | State |
|---|---|
| An Oracle account, a tenancy, any cloud resource | does not exist; not created by this work |
| The preflight with real tenancy figures | not possible without a tenancy |
| The app installing, building and running on ARM64 | not tested |
| Memory and latency on the real 2 OCPU / 12 GB host | not measured |
| Full load run against a production build on the laptop | not yet run |
| The memory sampler on Linux | never executed |
