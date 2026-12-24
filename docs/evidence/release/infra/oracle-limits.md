# Oracle Always Free limits: what the documentation said when we read it

**Date read: 24 December 2026.** Both pages were fetched twice that day (once through a page reader, once
as raw HTML over HTTPS, HTTP 200) and the figures below were checked against the raw text.

| Page | Address | Size fetched | SHA-256 of the HTML (first 16 hex digits) |
|---|---|---|---|
| Always Free Resources | `https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm` | 53,867 bytes | `e7441b7cae59fd11` |
| Budgets overview | `https://docs.oracle.com/en-us/iaas/Content/Billing/Concepts/budgetsoverview.htm` | 16,371 bytes | `a57dcb09f2fdd026` |

Neither page shows a "last updated" date. The only date on the Always Free page is its footer,
"Copyright © 2026". The figures are restated here in our own words; nothing was created in any Oracle
account to obtain them, and none of them has been confirmed against a real tenancy's Limits page.

**Result: the page agrees with the working ceiling this project was designed against.** No figure in
`scripts/lib/oci-budget.ts` (`WORKING_CEILING`) had to change.

## Compute

| What the page says | Figure used by the preflight |
|---|---|
| Arm (Ampere A1, shape `VM.Standard.A1.Flex`): the first **1,500 OCPU-hours and 9,000 GB-hours per month** are free, for every tenancy. | 1,500 OCPU-h and 9,000 GB-h per month |
| For an Always Free tenancy the page calls that equivalent to **2 OCPUs and 12 GB of memory**, as one instance or split across two ("2 OCPUs total"). | at most 2 OCPU and 12 GB provisioned at once on an Always Free account |
| AMD: up to **two** `VM.Standard.E2.1.Micro` instances (1/8 OCPU, 1 GB each). Not used by Ranew. | at most 2 |
| Always Free compute instances must be created in the tenancy's **home region**. | every resource must name the home region |
| An "out of host capacity" error means the region has no free A1 capacity at that moment; the page's advice is to try another availability domain or wait. | not a cost risk; noted in the runbook |
| After upgrading to a paid account, Always Free resources stay free and only usage above the Always Free limits is charged. | a paid or trial account is a warning; anything above the limits aborts |

Arithmetic that follows from the monthly figures (ours, not Oracle's):

| Month length | Hours | 2 OCPU always on | 12 GB always on | Left over |
|---|---|---|---|---|
| 28 days | 672 | 1,344 OCPU-h | 8,064 GB-h | 156 OCPU-h / 936 GB-h |
| 29 days | 696 | 1,392 OCPU-h | 8,352 GB-h | 108 OCPU-h / 648 GB-h |
| 30 days | 720 | 1,440 OCPU-h | 8,640 GB-h | 60 OCPU-h / 360 GB-h |
| 31 days | 744 | 1,488 OCPU-h | 8,928 GB-h | **12 OCPU-h / 72 GB-h** |

In a 31-day month a second 2 OCPU / 12 GB instance can therefore overlap the first for **6 hours at
most** (12 ÷ 2 and 72 ÷ 12 both give 6). On an Always Free account the question does not arise, because
the page caps what can exist at once at 2 OCPU / 12 GB: a replacement instance means deleting the old one
first, or using two smaller halves.

### Idle instances can be taken back

The page warns that Oracle may reclaim an Always Free compute instance it considers idle. An instance
counts as idle when, over a 7-day period, all of these hold:

- CPU utilisation at the 95th percentile is under 20%;
- network utilisation is under 20%;
- memory utilisation is under 20% (this test applies to A1 shapes only).

The page does not say what "reclaimed" does to the boot volume, how much notice is given, or whether a paid
account is exempt. The runbook treats reclamation as possible at any time and does not generate activity
to avoid it (see `docs/deploy-oracle.md`, "If Oracle reclaims the instance").

## Storage

| What the page says | Figure used by the preflight |
|---|---|
| **200 GB** of block volume storage in total, boot volumes and block volumes combined, in the home region. | 200 GB |
| **Five** volume backups at most (boot and block volume backups counted together). | 5 |
| A new instance gets a 50 GB boot volume by default. | the worked example and the runbook use one 100 GB boot volume |
| Object Storage, when the account is Always-Free-only: **20 GB** across the Standard, Infrequent Access and Archive tiers together, and 50,000 API requests per month. Paid and trial accounts instead get 10 GB in each tier. | 20 GB (or 10 GB per tier), 50,000 requests |

**The page contradicts itself on the smallest boot volume.** The Compute section says the minimum boot
volume is 47 GB; the Block Volume section says the minimum allowed is 50 GB. The preflight accepts 47 GB
and up; the runbook asks for a 100 GB boot volume, so the difference cannot matter.

## Network and other services

| What the page says | Relevance |
|---|---|
| **10 TB per month** of outbound data transfer. | far above anything Ranew will send; the preflight still asks for an estimate |
| Free-tier tenancies can have two virtual cloud networks. | one is used |
| One flexible load balancer (10 Mbps) is included. | not used: Caddy on the instance terminates TLS |
| Email Delivery: 3,000 emails per month; outbound port 25 is blocked by default. | not used: Ranew has no mailer yet |
| A Micro instance's VNIC includes one public IP address. | see the gap below |

## What the page does not say

- **Reserved public IP addresses.** The page does not list a reserved (static) public IP among the Always
  Free resources, and does not say that one is charged. Whether a reserved IP is free in a given tenancy
  must be read from that tenancy's own Limits and cost pages. The preflight therefore requires any
  reserved IP to be listed under `otherResources` with an explicit eligibility answer, and aborts while
  that answer is unknown. An ephemeral public IP changes if the instance is stopped and started.
- Whether the A1 allowance is measured per calendar month in UTC. The preflight assumes UTC calendar months.
- How quickly usage figures in the console catch up with reality. The preflight treats a usage reading
  older than 24 hours as stale and reconciles it against the allocation history it is given.

## Budgets are a warning, not a limit

From the Budgets overview page:

- Budgets set what the page calls "soft limits" on spending: they produce alerts and do not stop or block
  a resource.
- Budget alerts are evaluated about once every 24 hours.
- An alert can fire on actual spending or on forecast spending, as a percentage of the budget or as an
  amount, and is delivered by email.

Consequence for Ranew: a budget with an alert at a very low amount is worth having as a tripwire, but it
can be up to a day late and it cannot prevent a charge. The preflight reports a missing or unknown budget
alert as a **warning only**; what actually keeps the cost at zero is never provisioning beyond the
allowance, which is what the preflight's hard checks enforce.

## How this record is used

- `scripts/lib/oci-budget.ts` holds these figures as `WORKING_CEILING`.
- The preflight input must also carry the limits the operator read from their own tenancy
  (`tenancy.limits`) and the date they read them (`tenancy.limitsReadAt`). Where the tenancy shows a lower
  number than this page, the lower number is enforced; where it shows a higher one, the figure from this
  page is kept and a warning is printed.
- Re-read both pages before the first real provisioning and whenever this record is more than a month
  old; the preflight refuses limits older than 31 days.
