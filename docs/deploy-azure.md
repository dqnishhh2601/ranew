# The demo on Azure for Students

A demo of Ranew has run at **https://ranew-cats.eastasia.cloudapp.azure.com** since 26 December 2026. It holds
only the fictional Yishun data. This page records what was done, so that it can be repeated, changed or removed.

The plan in `docs/deploy-oracle.md` (one Oracle Always Free ARM64 server) was not carried out: Oracle refused the
sign-up card. The same scripts in `deploy/oracle/` were run unchanged on an Azure server instead, with one
setting (`RANEW_ALLOW_OTHER_HOST=1`) that lets them run on something other than Ubuntu on ARM64.

## What exists

| Thing | Value |
|---|---|
| Subscription | Azure for Students: 100 US dollars of credit, no payment card, credit expires 26 December 2027 |
| Resource group | `ranew-rg`, region East Asia (Hong Kong). Singapore is not among the regions this subscription allows |
| Server | `ranew-vm`, size Standard_B2as_v2: 2 vCPU, 8 GiB, x64, Ubuntu 24.04 |
| Disk | 64 GB standard SSD (the system disk; no other disk) |
| Address | a standard public IPv4 address with the Azure name `ranew-cats.eastasia.cloudapp.azure.com` |
| Open ports | 22 (key-only SSH), 80 and 443. Nothing else, checked from outside |
| Sign-in to the server | user `azureuser`, with an SSH key kept on the team member's own computer, not in this repository |
| App settings | demo mode on, guest play on, the collection game on, the language model off, **one-tap test accounts on** (see below) |

## The caretaker side is open, and reset every night

At the team's request the one-tap test accounts are switched on (`DEMO_PERSONA_LOGIN=1`), so that a visitor can
try the caretaker and moderator screens at https://ranew-cats.eastasia.cloudapp.azure.com/demo-accounts. The page is not linked from the app; the address
has to be given out.

This means anyone with that address can act as any fictional person, moderators included, and can upload a
photo that other visitors then see. The data is fictional and no real account exists on this server, but what
visitors add is public until it is removed. Two things limit that:

- `ranew-demo-reset.timer` puts the demo data back every night at 04:00 Singapore time (20:00 UTC). It was run
  once by hand and reloaded the seed. It also ends every guest and demo session, so anyone using the site at
  that moment is asked to enter again.
- `sudo systemctl start ranew-demo-reset.service` does the same at once.

To close the caretaker side again: set `DEMO_PERSONA_LOGIN=0` in `/etc/ranew/ranew.env`, then
`sudo systemctl restart ranew-web`. Do this once judging is over.

## What it costs

List prices in East Asia on 26 December 2026: the server 0.105 US dollars an hour, the disk about 4.80 a month,
the address about 3.65 a month: roughly **85 US dollars a month**, all taken from the student credit. At that
rate the credit lasts about five weeks. When the credit runs out Azure disables the subscription; there is no
card to charge. To stop spending sooner:

- **Pause**: in the Azure portal open `ranew-vm` and choose Stop. The server stops costing; the disk and address
  still cost a few dollars a month. The site is down while it is stopped.
- **Remove everything**: delete the resource group `ranew-rg`. This deletes the server, its disk, its data and
  its address, and cannot be undone.

## How it was set up

1. Created the resource group, the server (with the SSH public key and the DNS name) and the rule opening ports
   80 and 443, with the Azure command line.
2. Copied a `git archive` of commit `58a5e93` and the `deploy/oracle` folder to the server.
3. `sudo RANEW_HOSTNAME=ranew-cats.eastasia.cloudapp.azure.com RANEW_DEMO_MODE=1 RANEW_ALLOW_OTHER_HOST=1 bash ~/ranew-ops/setup.sh`
4. `sudo /opt/ranew/ops/deploy.sh ~/ranew-source.tar.gz --seed-demo` (about four minutes).
5. `sudo /opt/ranew/ops/verify.sh`

To put a newer commit on it, repeat steps 2 and 4 without `--seed-demo` (with it, the demo data is replaced).
`RANEW_BUILD` in `/etc/ranew/ranew.env` is what `/api/health` reports as the commit; change it by hand when
deploying another one.

## What was checked, and what was not

Checked on 26 December 2026:

- `setup.sh` and `deploy.sh` both finished on their first run. Caddy obtained a trusted certificate by itself.
- `verify.sh`: 29 checks pass after one correction. The check for secrets in the release folder counted the
  committed, placeholder-only `.env.example` as a secret file; it now leaves that file out. Output:
  `docs/evidence/release/infra/azure-verify-2026-12-26.txt`.
- From another computer: the site opens over HTTPS, `http://` redirects, and ports 3000, 5432 and 8791 are closed.
- In a browser: Play as guest, the map with its photographs, a guest report sent and its receipt, and a scan of
  sample photo B, which suggested the right demo cat.
- After a reboot the site answered again in under a minute with services, firewall rules and saved data in place.
- Memory after the reboot: web app 0.16 GiB, inference worker 0.55 GiB (peak 0.70), about 1 GiB used on the host.

Not checked:

- No load test against this server, and no timing of scans on it.
- Not on a real phone; no camera upload from a phone.
- Backup restore (`restore.sh --test`) was not run. One backup exists, taken by the deploy.
- On the caretaker side only one thing was tried on the live site: signing in as the fictional caretaker, taking
  the seeded guest report and giving it back. No real caretaker account was created.
- This is x64 on Azure. It says nothing about Oracle or ARM64.
