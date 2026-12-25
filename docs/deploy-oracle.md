# Running Ranew on one Oracle Always Free instance

This is the runbook for putting Ranew on a single Oracle Cloud Ampere A1 instance (2 OCPU, 12 GB,
Ubuntu 24.04 ARM64) at no cost: the web app, PostgreSQL, the inference worker and Caddy all on that one
machine.

**Status: written and checked on paper, never run on a real host.** No Oracle account was available
while this was prepared, and the development machine (Windows x64, no Docker, no QEMU) cannot run ARM64
or Ubuntu. Section 15 lists exactly what was verified and what was not. Treat the first deployment as a
rehearsal and expect to fix things.

Everything the instance needs is in `deploy/oracle/`. The scripts never touch the Oracle console or API:
every step that creates or changes a cloud resource is done by a person, after the preflight says it is safe.

| File | Purpose |
|---|---|
| `setup.sh` | one-time host preparation; safe to run again |
| `deploy.sh` | build a release, switch to it, check it, switch back if the check fails |
| `rollback.sh` | switch to an earlier release |
| `backup.sh`, `restore.sh` | database dump plus photo archive; restore test and live restore |
| `verify.sh` | read-only checks after a deploy |
| `ops.sh` | operator tasks: invites, moderators, demo data, model weights, status |
| `ranew-web.service`, `ranew-worker.service`, `ranew-backup.service`, `ranew-backup.timer` | systemd units |
| `Caddyfile`, `caddy-ranew.conf` | HTTPS in front of the app |
| `postgresql-ranew.conf`, `journald-ranew.conf` | database settings, log size limits |
| `ranew.env.example`, `ranew-admin.env.example` | configuration templates, no secrets |

## 1. What only a person can do

These steps need a human and their own details. Nothing in this repository does them.

1. **Create the Oracle Cloud account.** Oracle asks for a payment card to verify identity at sign-up.
   Stay on the free account type. **Do not upgrade to Pay As You Go**: on an upgraded account anything
   above the allowances is charged, and nothing in this runbook needs the upgrade.
2. **Choose the home region with care.** Always Free compute can only be created in the home region
   (`docs/evidence/release/infra/oracle-limits.md`). We did not verify whether the home region can be
   changed afterwards; assume it cannot. A region can be out of free A1 capacity for hours or days;
   Oracle's advice is to try another availability domain or wait.
3. **Create an SSH key pair** on your own computer and keep the private key there.
4. **Decide the site's name** (section 2).
5. **Read your tenancy's own limits and usage** in the console and type them into the preflight input
   (section 3).
6. **Create the network and the instance** in the console (section 4), and later any DNS record.
7. **Set a budget alert** at the smallest amount the console accepts. It is a tripwire only: Oracle
   evaluates budgets about once a day and a budget stops nothing.

## 2. A name for the site, without buying a domain

Browsers only offer the camera and microphone on HTTPS pages, and Ranew's sign-in cookie is marked
`Secure`, so the site needs a real name with a trusted certificate. Caddy obtains the certificate from
Let's Encrypt by itself once the name points at the instance and ports 80 and 443 are open.

None of the options below was tried for this project. They are ordered by how much we would trust them.

| Option | Cost | What a person has to do | Caveats |
|---|---|---|---|
| A subdomain of a domain a team member already owns | free | add one `A` record pointing at the instance's public IP | best option if available |
| A free dynamic-DNS subdomain from a provider of your choice | free at the provider's discretion | create an account with that provider and point the name at the IP | a third party controls the name; check its terms; do not reuse a password |
| A name that encodes the IP address, from a public wildcard DNS service (for example `203-0-113-7.sslip.io`) | free, no account | nothing beyond using the name | the certificate authority limits certificates per parent domain per week, shared by everyone using the service, so issuance can fail for reasons outside our control; the name changes if the IP changes |
| The bare IP address with a self-signed certificate | free | — | **not acceptable**: every visitor gets a browser warning and phones may refuse the camera |

The instance's public IP is ephemeral by default: it survives a reboot but changes if the instance is
stopped and started, or recreated. A reserved (fixed) IP is not mentioned on Oracle's Always Free page;
do not create one unless your tenancy's own pages show it as free, and list it in the preflight if you do.

## 3. Preflight: prove the plan stays inside the allowance

Run this on your own computer before creating or resizing anything, and again before any change that
adds an instance or a volume (including a temporary second instance during a migration).

```
npx tsx scripts/oci-preflight.ts my-tenancy.json
```

Start from `docs/evidence/release/infra/preflight-example-pass.input.json`. Replace every figure with what
your console shows; the example is fictional. The file describes the month, the limits you read and when,
usage so far and when it was read, existing and proposed instances with start and end times, volumes,
backups, object storage, expected outbound data, and every other resource in the tenancy.

- **Exit status 0** and `DECISION: PROCEED`: the plan fits on the figures given.
- **Exit status 2** and `DECISION: ABORT`: do not create anything. It aborts when any figure is missing or
  unknown, when the usage reading is older than 24 hours or the limits older than 31 days, when anything
  is billable or not Always-Free-eligible in the home region, when the month's OCPU-hours, GB-hours or
  storage would exceed the allowance, or when next month would.
- A missing or triggered budget alert is a **warning**, never a pass or a fail.

The arithmetic matters most at month boundaries and during replacements. One 2 OCPU / 12 GB instance uses
1,488 OCPU-hours and 8,928 GB-hours in a 31-day month, leaving 12 and 72. A second instance of the same
size can therefore overlap the first for at most 6 hours that month, and on an Always Free account not
at all, because no more than 2 OCPU / 12 GB may exist at once. Worked examples with their output are in
`docs/evidence/release/infra/` (`preflight-example-pass.*`, `preflight-example-abort.*`).

The preflight is arithmetic on what you typed. It does not contact Oracle and cannot see your account.

## 4. Provisioning (in the Oracle console, by hand)

Only after the preflight says PROCEED.

1. **Network**: one virtual cloud network with a public subnet and an internet gateway (the console's
   "VCN with internet connectivity" wizard creates these).
2. **Security list** of the public subnet, ingress rules:
   - TCP 22 from your own IP address (or from anywhere if your address changes; key-only login is the default on Ubuntu images)
   - TCP 80 and TCP 443 from `0.0.0.0/0`
   - optionally UDP 443 from `0.0.0.0/0` (HTTP/3)
   - nothing else. Never open 3000, 5432 or 8791.
3. **Instance**:
   - image: Canonical Ubuntu 24.04 for aarch64
   - shape: `VM.Standard.A1.Flex`, **2 OCPU, 12 GB**
   - boot volume: **100 GB**, default performance (10 VPUs per GB). This is the only volume; it holds the
     system, three releases, the model weights, the database, the photos and a week of backups.
   - a public IPv4 address, your SSH public key
   - in your home region, and showing the console's "Always Free-eligible" label
4. Do not add block volumes, load balancers, reserved IPs, extra instances, or any managed database.
5. Point the DNS name from section 2 at the instance's public IP **before** running `setup.sh`, so the
   first certificate request can succeed. Repeated failed requests are rate-limited by the certificate authority.

## 5. Prepare the host (once)

On your computer, from the repository at the commit you want to run:

```
git archive --format=tar.gz -o ranew-source.tar.gz HEAD
scp ranew-source.tar.gz ubuntu@YOUR-HOST:~
scp -r deploy/oracle ubuntu@YOUR-HOST:~/ranew-ops
```

`git archive` packs committed files only, so commit first. It leaves out `node_modules`, `.env` files,
model weights and local data by construction.

On the instance:

```
sudo RANEW_HOSTNAME=cats.example.org RANEW_DEMO_MODE=1 bash ~/ranew-ops/setup.sh
```

Use `RANEW_DEMO_MODE=1` for a demonstration with the fictional Yishun data and guest access, `0` (the
default) for a real neighbourhood. Keep your SSH session open until the script finishes and a second SSH
login works: the script edits the host firewall.

What `setup.sh` does, in order: checks it is on Ubuntu 24.04 arm64; installs PostgreSQL 18 (from the
PostgreSQL project's apt repository), Caddy and Node.js 24 (official tarball, checksum verified); creates
the unprivileged user `ranew` and the folders below; writes `/etc/ranew/ranew.env` and
`/etc/ranew/admin.env` with secrets generated on the host; restricts PostgreSQL to loopback and creates an
empty database; installs the systemd units, the log limits and the Caddyfile; opens ports 80 and 443 in
the host firewall next to the existing SSH rule; lists what is listening. Running it again changes
nothing that is already in place and never regenerates secrets.

| Path | Holds | Owner |
|---|---|---|
| `/opt/ranew/releases/<id>/` | one built release each; read-only to the app | root |
| `/opt/ranew/current` | symlink to the release being served | root |
| `/opt/ranew/ops/` | the scripts from `deploy/oracle/` | root |
| `/var/lib/ranew/storage/` | photos (private; served only through the app's permission checks) | ranew |
| `/var/lib/ranew/models/` | model weights | ranew |
| `/var/lib/ranew/data/` | seed cache and the password-reset outbox | ranew |
| `/var/backups/ranew/` | backups | root |
| `/etc/ranew/ranew.env` | app settings and the two least-privilege database passwords (mode 640) | root:ranew |
| `/etc/ranew/admin.env` | the database admin credential (mode 600); the app cannot read it | root |

## 6. First deploy

```
sudo /opt/ranew/ops/deploy.sh ~/ranew-source.tar.gz --seed-demo     # demo instance
sudo /opt/ranew/ops/deploy.sh ~/ranew-source.tar.gz                 # real neighbourhood
```

It unpacks into a new release folder, runs `npm ci` and `next build` as the unprivileged user, fetches the
model weights listed in `RANEW_MODELS` and runs each model once, backs up and applies database migrations
(through the app's own `scripts/db.ts migrate`, which also creates the three database roles), switches
`/opt/ranew/current`, restarts the services and polls `http://127.0.0.1:3000/api/health` for 90 seconds.
If the health check fails it switches back and exits non-zero (section 11). Expect the first run to take
a good while on two cores; we have no measurement.

For a real neighbourhood, create it and an invite afterwards:

```
sudo /opt/ranew/ops/ops.sh admin neighbourhood "Maple Walk" Asia/Singapore
sudo /opt/ranew/ops/ops.sh admin invite "Maple Walk" 25 30
```

### The language model is off by default

`RANEW_MODELS` in `/etc/ranew/ranew.env` lists which model weights are kept on the instance. The default
is `"embed detect asr"`: the photo models (identify a cat, check a photo) and speech-to-text are on, the
language model is off. The worker never downloads at run time, so a model that is not on disk cannot be
loaded and takes no memory. The app has a matching switch, `AI_WRITING` (default `0`): with it off the app
never calls the language model at all, and the screens that could use it (bio drafts, caption ideas, the
report wording helper) offer their plain assembled versions and say so. The old model-ordered daily
summary was removed in this release; Home orders cats by fixed rules. Smart log has always been rules.

To keep the language model, which costs nothing but memory and a one-time 757 MB download:

```
sudoedit /etc/ranew/ranew.env        # RANEW_MODELS="embed detect asr llm"  and  AI_WRITING=1
sudo /opt/ranew/ops/ops.sh models
```

The worker's memory limit (3 GiB) is already sized for all four models. To turn it off again, remove
`llm` from the list **and** delete the language model's folder under `/var/lib/ranew/models/`, then run
`ops.sh models` again, and set `AI_WRITING=0`; while the weights are on disk the worker could still load
them if asked. Keep the two settings in step: `AI_WRITING=1` without the weights on disk only produces the
labelled fallback after a failed call.

## 7. Verification

```
sudo /opt/ranew/ops/verify.sh
```

checks services, boot-time enablement, that only 22, 80 and 443 listen publicly, file permissions on the
secrets, HTTPS with a trusted certificate, the HSTS header, the http-to-https redirect, that pages and
API responses are not cacheable, that hashed assets are, that every map file is served, and (when a
`.pmtiles` archive is deployed) that a byte-range request answers 206 without compression. Today the map
is one JSON file, `/map/yishun.json`, so the byte-range check reports SKIP.
Its HTTPS checks talk to Caddy on the instance itself under the public name, so they prove the
certificate and the headers; that the site is reachable from outside is the first manual check below.

Then by hand, because a script cannot do them:

| Check | How | Expected |
|---|---|---|
| Reachable from outside | open `https://YOUR-NAME/` on a phone using mobile data | the sign-in page, padlock shown |
| Sign-in | open the site on a phone, sign in (or "Continue as guest" on a demo) | lands on Home |
| Secure cookie | browser developer tools, cookie `ranew_session` | `Secure` and `HttpOnly` set |
| Camera permission | Identify page, tap the camera | the browser asks for permission; it does not on plain HTTP |
| Upload | take or choose a photo of a cat and submit | a result or a clear "no match"; never an endless spinner |
| Map | Home shows the map with cats on it | drawn within a second or two; attribution visible |
| Persistence after reboot | save a care log with a photo, `sudo reboot`, wait two minutes | the site is back by itself; the log and photo are there |
| Restore test | `sudo /opt/ranew/ops/restore.sh --test` | `RESTORE TEST PASS` |
| Nothing else is reachable | from another machine: `curl -m 5 http://YOUR-HOST:3000/`, `:5432`, `:8791` | all time out or are refused |

## 8. Day-to-day

```
sudo /opt/ranew/ops/ops.sh status                    # release, services, health, memory, disk, backups
sudo systemctl restart ranew-web ranew-worker        # restart the app (a few seconds of "not available")
sudo systemctl restart caddy                         # after editing the Caddyfile (reload is disabled on purpose)
journalctl -u ranew-web -n 100 --no-pager            # logs: also ranew-worker, caddy, ranew-backup
sudo /opt/ranew/ops/ops.sh outbox                    # password-reset links waiting to be handed over
```

Both app services restart by themselves after a crash (`Restart=on-failure`), give up after five failed
starts in five minutes, and start at boot. If the worker is down, the web app keeps working and every AI
feature shows its manual path.

Logs are bounded: the journal at 500 MB and 30 days, Caddy's access log at five files of 20 MiB and 14
days. The app and the worker do not log request bodies, photos or report text.

**Password reset has no mailer.** A reset link is written to `/var/lib/ranew/data/outbox.log` and an
operator passes it on in person. The links are credentials: read them on a private screen only.

## 9. If Oracle reclaims the instance

Oracle may reclaim an Always Free instance it considers idle: over seven days, CPU at the 95th
percentile under 20%, network use under 20% and, on A1 shapes, memory use under 20%. A small community
site will often sit below the CPU and network figures.

**Policy: Ranew does not generate artificial activity to look busy.** No keep-alive loops, synthetic
load or scheduled busywork. That would misuse a free service and would put the account at risk. The only
scheduled job is the daily backup.

What we do instead:

- **Assume the instance can stop or disappear at any time.** Keep an off-host copy of the backups (section 10).
- **Everything starts by itself.** PostgreSQL, Caddy, the web app, the worker and the backup timer are
  enabled at boot; a backup missed while the instance was down runs when it comes back.
- **Recovery when the instance was stopped:** start it in the console, wait two minutes, run
  `ops.sh status`. If the public IP changed, update the DNS record; Caddy renews or re-obtains the
  certificate by itself.
- **Recovery when the instance or its boot volume is gone:** run the preflight for the new instance,
  create it (section 4), run `setup.sh` and `deploy.sh`, copy the newest off-host backup to
  `/var/backups/ranew/`, then `restore.sh --live <folder>`. The secrets in `/etc/ranew` are generated
  afresh; the restore sets the database passwords to match.
- If reclamation becomes a recurring problem, the choice is between accepting the downtime and moving to
  paid hosting. That is a decision for the project owner, not something to engineer around.

We read the three conditions as having to hold together, and did not verify how much notice Oracle
gives or what state a reclaimed instance is left in.

## 10. Backups and restore

A systemd timer runs `backup.sh` every day at 19:15 UTC (03:15 in Singapore). Each run writes a folder
under `/var/backups/ranew/` with a compressed `pg_dump` (custom format), an archive of the photo folder,
row counts of every table taken before and after the dump, the migration list, a manifest and SHA-256
checksums. Folders older than 7 days are removed, but the newest three are always kept.
`deploy.sh` takes an extra one before applying migrations.

**These backups are on the same disk as the data.** They protect against a bad release or a mistake, not
against losing the instance. Copy them off the host regularly, for example from your own computer:

```
ssh ubuntu@YOUR-HOST 'sudo tar -C /var/backups/ranew -cf - .' > ranew-backups-$(date +%F).tar
```

A backup contains everything: email addresses, password hashes, private photos and reports. Store the
copy encrypted and do not put it in a shared folder. Oracle Object Storage (20 GB free on an
Always-Free-only account) is a possible off-host target but is not set up here; it would need the
preflight run again and credentials on the instance.

**The restore test** (run it after the first deploy, then monthly, and record the output):

```
sudo /opt/ranew/ops/restore.sh --test
```

It verifies the checksums of the newest backup, restores the dump into a scratch database, counts every
table there and compares with the counts recorded at backup time, unpacks the photo archive into a
scratch folder and compares the file count, then removes both and prints `RESTORE TEST PASS` or `FAIL`.
It never touches live data. **This test has not been run yet**: until it passes on the real host, the
backups are unproven.

**A live restore** replaces the database and the photos with a backup:

```
sudo /opt/ranew/ops/restore.sh --live /var/backups/ranew/<folder>
```

It asks you to type the backup's name, backs up the current state first, stops the app, restores into a
new database and swaps it in only if the restore and the row counts check out, keeps the replaced data
as database `ranew_before_restore` and folder `/var/lib/ranew/storage.before-restore`, re-applies the
role passwords, starts the app and checks health. Everything saved after the backup was taken is lost.

## 11. Rollback

`deploy.sh` rolls back by itself when the new release does not pass its health check: it points
`current` back at the previous release, restores the pre-migration backup if this deploy applied
migrations, restarts, checks health again and exits with status 1. The failed release is kept as
`<id>.failed` for a week.

To go back by hand after a deploy that passed its health check but is wrong in some other way:

```
sudo /opt/ranew/ops/rollback.sh --list
sudo /opt/ranew/ops/rollback.sh                 # the release before the current one
sudo /opt/ranew/ops/rollback.sh <release id>
```

`rollback.sh` changes code only. It refuses when the database holds a migration the target release does
not have, because old code on a newer schema is untested; in that case restore the backup named
`…-pre-<release id>` first (section 10), accepting the loss of what was saved since, then roll back.
Three releases are kept on disk.

## 12. Memory budget

**These are limits and targets to verify on the real host. None is a measurement on the target.**

| Component | Enforced limit | Soft limit | Basis for the figure |
|---|---|---|---|
| Web app (`ranew-web`) | 1,536 MiB (`MemoryMax`) | 1,200 MiB (`MemoryHigh`), heap 768 MiB | estimate |
| Inference worker (`ranew-worker`), all four models | 3,072 MiB | 2,560 MiB | the repository's note that the four models need about 2 GB; with the language model off we expect well under half |
| PostgreSQL | none (not capped) | — | 512 MiB shared buffers + up to 40 connections; planned at about 1,250 MiB |
| Caddy | 256 MiB | 192 MiB | estimate |
| System, SSH, journal | — | — | planned at about 500 MiB |
| **Steady state, every service at its limit** | | | **about 6.5 GiB (6,614 MiB): under the 8 GiB target** |
| Backup run (nightly) | 512 MiB | — | adds to the above while it runs |
| A deploy: `npm ci`, `next build` (heap up to 2 GiB), then one test run of each model | not capped | — | adds roughly 2 to 2.5 GiB while the old release keeps serving; **worst case about 9 GiB, above the 8 GiB target** though below the 12 GB installed |

The worst case assumes every service sits at its limit during a build, which should be rare. If builds
do push the host too far, stop the worker for the length of the build
(`sudo systemctl stop ranew-worker`; `deploy.sh` starts it again) or build elsewhere on ARM64 and copy the
release folder. CPU is shared the same way: the web app and the worker are each capped at 1.5 of the 2
cores, and the worker yields to the web app and the database when both are busy.

ONNX Runtime sizes its own thread pool from the CPU count; this codebase gives no environment setting
for it, so the CPU cap on the worker service is what bounds it. Setting `intraOpNumThreads` in
`worker/models.ts` would be the precise control.

To measure: `ops.sh status` shows current and peak memory per service, and the load tool (section 13)
samples the whole host.

## 13. Load test

`scripts/loadtest.ts` drives a running instance with a fixed, repeatable mix: page loads (Home, cat list,
a cat profile), `/api/revision` every 3 seconds per visitor (the app's own interval), signed-in care
saves with unique request ids, a burst of photo uploads to `/api/identify`, and two moderators deciding
the same verification request at the same moment. It then looks every acknowledged save up again and
reports anything lost or duplicated. Defaults: 10 visitors for 10 minutes.

**It has been run against a production build on the development laptop only** (x64 Windows, 24 December 2026;
`docs/evidence/release/infra/loadtest-local-x64/`). It has not been run against an Oracle host or any ARM64
machine. A second tool, `npm run load`, adds paired guest and caretaker scans and memory sampling; see
`docs/evidence/v3/free-tier.md`.

The target must have `DEMO_MODE=1`, `DEMO_PERSONA_LOGIN=1` and the seeded demo, because it signs in as
the fictional test accounts. That setting offers one-tap moderator sign-in to anyone who finds the page,
so use a rehearsal instance, or switch it on only for the test and off again afterwards.

```
# from your computer, against the host (30-second wiring check first, then the full run)
npx tsx scripts/loadtest.ts run --base-url https://cats.example.org --smoke --out .data/loadtest/smoke
npx tsx scripts/loadtest.ts run --base-url https://cats.example.org --map-path /map/yishun.json --out .data/loadtest/full

# on the host at the same time, for memory and per-service peaks
cd /opt/ranew/current && node node_modules/tsx/dist/cli.mjs scripts/loadtest.ts sample --duration 700 --out /tmp/loadtest-host
```

The sampler only reads `/proc` and the services' memory counters; it sends nothing and needs no
privileges. Output is `loadtest.json` and `loadtest.md` in the folder
given: p50 and p95 per route, error counts by kind, the estimated queue wait for uploads, the
reconciliation of saved ids, and memory samples. Exit status 0 is a clean run, 2 means errors or lost
writes, 3 means it could not start (for example the server was unreachable).

For reconciliation by database rather than by page, add `--verify-db` with `LOADTEST_DATABASE_URL` set
to the admin connection (row-level security hides every row from the app's own role). The tool runs one
read-only query with it. Against the host that means an SSH tunnel to port 5432 and the credential from
`/etc/ranew/admin.env`; never open the port, and prefer the page-based check unless a result is in doubt.

Comparisons worth making, one change at a time, same options otherwise: language model on and off;
Fieldbook features on and off if the app gains a switch for them; 5, 10 and 20 visitors.

## 14. External costs and dependencies

| Area | What is used | Where it runs | Cost | External party |
|---|---|---|---|---|
| Compute | one A1 instance, 2 OCPU / 12 GB | Oracle | free within 1,500 OCPU-h and 9,000 GB-h per month | Oracle |
| Disk | one 100 GB boot volume | Oracle | free within 200 GB total | Oracle |
| Authentication | Ranew's own accounts and sessions in PostgreSQL | the instance | free | none |
| Database | PostgreSQL 18 on the instance | the instance | free | none at run time; packages from apt.postgresql.org at install |
| Photos and media | files on the boot volume, served through the app | the instance | free | none |
| Backups | folders on the boot volume, copied to an operator's computer | the instance and the operator | free | none (Object Storage optional, not set up) |
| Outbound data | pages, photos | Oracle | free within 10 TB per month | Oracle |
| Logs | journald and Caddy files on the instance, size-limited | the instance | free | none |
| Map | one static drawing built from OpenStreetMap data, served from the instance; no tile server, no map API | the instance | free | none at run time; OpenStreetMap attribution is shown |
| Site name | section 2 | — | free options exist; all unverified | a DNS provider or domain owner |
| TLS certificate | Let's Encrypt through Caddy, renewed automatically | the instance | free | Let's Encrypt |
| AI | local models in the worker; no AI API, no key | the instance | free | none at run time; weights from huggingface.co once per model |
| Email | none: reset links go to an operator outbox | — | free | none |
| Build | `npm ci` on the host | the instance | free | the npm registry at deploy time |
| Runtime | Node.js tarball, Ubuntu packages, Caddy package | the instance | free | nodejs.org and Ubuntu mirrors at install |
| Fonts | bundled with the app | the instance | free | none |
| Monitoring | `ops.sh status`, `verify.sh`, an Oracle budget alert | — | free | Oracle |

Nothing in the running app calls an outside service. The web app and the worker are confined to loopback
by their service units, so they could not even if a dependency tried.

## 15. Verified and unverified

| Item | State | How |
|---|---|---|
| Always Free limits used in the design | **read from Oracle's page on 24 December 2026**; not confirmed against a tenancy | `docs/evidence/release/infra/oracle-limits.md` |
| Preflight arithmetic (month lengths, limits, overlaps, stale or unknown data, reconciliation) | **verified locally** | 62 unit tests; example input and output in the evidence folder |
| A linux-arm64 glibc build exists for every native dependency at its locked version | **verified locally** from the lock file, the registry and the ONNX Runtime binary | `docs/evidence/release/infra/arm64-audit.md` |
| The app installs, builds, starts and infers on ARM64 | **UNVERIFIED** | nothing was executed on ARM64 |
| Shell scripts in `deploy/oracle/` | **syntax only** (`bash -n` on all eight); their text-processing parts (template substitution, env parsing, checksum-list parsing, firewall rule position, listener check, row-count comparison, archive layout) were exercised locally in Git Bash | never executed on Ubuntu |
| systemd units, journald and PostgreSQL settings | **read carefully; UNVERIFIED** | no systemd available |
| Caddyfile (HTTPS, HSTS, caching rules, byte ranges, log redaction) | **UNVERIFIED**, including against the Caddy version Ubuntu 24.04 ships | Caddy not available; `setup.sh` runs `caddy validate` and stops if it is rejected |
| PostgreSQL 18 available from PGDG for Ubuntu 24.04 arm64 | **UNVERIFIED** | no apt here |
| Migrations on system PostgreSQL | **UNVERIFIED** on the host; they ran on the bundled PostgreSQL 18.7 during development | |
| Backup, restore test, live restore | **UNVERIFIED**: never executed | |
| Deploy, health check, automatic rollback, manual rollback | **UNVERIFIED**: never executed | |
| Host firewall rules on an Oracle Ubuntu image | **UNVERIFIED** | written from the documented default rule set, not from a real image |
| Memory budget | **targets only** | section 12 |
| Load tool: statistics, schedule, parsers | **verified locally** | 37 unit tests |
| Load tool against a live server, including calling server actions over plain HTTP | run on the x64 laptop only; **UNVERIFIED** on Oracle | no Oracle host exists |
| Load tool's memory sampler | **verified on Windows only** (40-second run on the development machine) | the Linux `/proc` and cgroup path is unexecuted |
| Free site-name options, certificate issuance, HTTPS on a phone, camera permission | **UNVERIFIED** | needs a real host and name |
| Idle reclamation behaviour and recovery | **UNVERIFIED** | Oracle's page describes the rule, not the aftermath |
| Persistence after reboot | **UNVERIFIED** | section 7 |
