import Link from "next/link";
import { GitMerge } from "lucide-react";
import { CatPortrait } from "@/components/CatPortrait";
import { HeldPhotoDecision, RevokeVerification, VerificationDecision } from "@/components/ModerationBits";
import { CheckChip, GuestChip, ReportStatusChip, ReportTypeChip } from "@/components/ReportBits";
import { Card, Chip, LinkButton, Notice, PageTitle, SectionTitle } from "@/components/ui";
import { formatAgo, formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { pendingReviewCount } from "@/server/domain/fieldbook";
import { members, metrics, pendingVerifications, recentAudit } from "@/server/domain/moderation";
import { heldPhotos } from "@/server/domain/photos";
import { reportQueue } from "@/server/domain/reports";
import { requireModerator, sessionToken } from "@/web/session";

export const metadata = { title: "Moderation" };

const VERIFICATION_TEXT: Record<string, string> = { unverified: "Not verified", pending: "Requested", verified: "Verified", rejected: "Not approved", revoked: "Withdrawn" };
const FLAG_TEXT: Record<string, string> = { face_or_person: "person or face", location_or_landmark: "shows the location", identifier: "door number, plate or identifier", unsafe: "upsetting or unsafe", other: "other" };

// plain names for the counters moderators see (the stored names are fixed identifiers)
const METRIC_LABELS: Record<string, string> = {
  identify_started: "Photo matches started",
  identify_candidates: "Photo matches with suggestions",
  identify_no_match: "Photo matches with no suggestion",
  identify_confirmed: "Matches confirmed by a person",
  identify_none_of_these: "“None of these” chosen",
  identify_photo_saved: "Match photos saved to a gallery",
  smartlog_parsed: "Smart log drafts made",
  smartlog_saved: "Smart log drafts saved",
  smartlog_voice: "Voice notes transcribed",
  summary_ai: "Summaries ordered by the model",
  summary_template: "Summaries in standard order",
  bio_drafted: "Bios drafted",
  bio_approved: "Bios approved by a person",
  caption_suggested: "Captions suggested",
  caption_used: "Suggested captions used",
  follow_up_claimed: "Follow-ups claimed",
  photo_shared: "Photos shared",
  repeat_feed_warning_shown: "Repeat-feeding warnings shown",
  repeat_feed_logged_anyway: "Fed anyway after a warning",
};

export default async function ModerationPage({ searchParams }: { searchParams: Promise<{ merged?: string; reports?: string }> }) {
  const viewer = await requireModerator();
  const m = viewer.membership;
  const sp = await searchParams;
  const now = new Date();
  const data = await withUser(await sessionToken(), async (tx) => ({
    reports: await reportQueue(tx), held: await heldPhotos(tx), requests: await pendingVerifications(tx), people: await members(tx), audit: await recentAudit(tx, 15), metrics: await metrics(tx), toReview: await pendingReviewCount(tx).catch(() => 0),
  }));
  const open = data.reports.filter((r) => r.status !== "closed");
  const closed = data.reports.filter((r) => r.status === "closed");
  const FILTERS = [["", "All open"], ["urgent", "Urgent"], ["new", "New"], ["reviewing", "Reviewing"], ["referred", "Referred"]] as const;
  const filter = FILTERS.some(([v]) => v === sp.reports) ? sp.reports! : "";
  const shown = open.filter((r) => (filter === "" ? true : filter === "urgent" ? r.urgency === "urgent" : r.status === filter));
  const count = (v: string) => open.filter((r) => (v === "" ? true : v === "urgent" ? r.urgency === "urgent" : r.status === v)).length;
  return (
    <>
      <PageTitle eyebrow={m.neighbourhoodName} title="Moderation">Private to moderators of this neighbourhood. Every decision here is recorded.</PageTitle>
      {sp.merged ? <Notice tone="success" className="mb-4" title="Profiles merged">The old link now redirects to the surviving profile.</Notice> : null}
      {m.verification !== "verified" ? <Notice tone="info" className="mb-4">You&apos;re a moderator but not a verified caretaker, so exact locations (cats&apos; spots and report places) stay hidden from you.</Notice> : null}

      <SectionTitle id="mod-reports">Private reports <span className="font-normal text-cocoa-700">({open.length} open)</span></SectionTitle>
      {open.length > 0 ? (
        <nav aria-label="Filter reports" className="mb-3 flex flex-wrap gap-2" data-testid="report-filters">
          {FILTERS.map(([value, label]) => (
            <Link key={value} href={value ? `/moderation?reports=${value}` : "/moderation"} scroll={false} aria-current={filter === value ? "true" : undefined}
              className={`inline-flex min-h-12 shrink-0 items-center rounded-full px-4 text-[0.95rem] font-semibold ring-1 ring-inset ${filter === value ? "bg-cocoa-900 text-cream-50 ring-cocoa-900" : "bg-surface text-cocoa-700 ring-cream-300"}`}>
              {label}&nbsp;<span className={filter === value ? "text-cream-200" : "text-cocoa-500"}>{count(value)}</span>
            </Link>
          ))}
        </nav>
      ) : null}
      {open.length === 0 ? <p className="text-cocoa-700">No open reports.</p> : shown.length === 0 ? <p className="text-cocoa-700">No open reports match that filter.</p> : (
        <ul className="space-y-3" aria-labelledby="mod-reports" data-testid="report-queue">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={`/moderation/reports/${r.id}`} className="block rounded-[var(--radius-card)] bg-surface p-4 border border-hairline hover:bg-cream-100">
                <span className="flex flex-wrap items-center gap-1.5"><ReportStatusChip status={r.status} /><ReportTypeChip type={r.type} urgency={r.urgency} />{r.mine ? <Chip className="bg-cream-200 text-cocoa-700">You sent this</Chip> : null}{r.fromGuest ? <><GuestChip />{r.type !== "possible_abuse" ? <CheckChip check={r.check} showName /> : null}</> : null}</span>
                <span className="mt-2 block [overflow-wrap:anywhere]">{r.excerpt}{r.excerpt.length >= 140 ? "…" : ""}</span>
                <span className="mt-1 block text-sm text-cocoa-700">{r.catName ? `${r.catName} · ` : ""}Sent {formatWhen(new Date(r.submittedAt), now, m.timeZone)} · <span data-testid="report-age">{formatAgo(new Date(r.submittedAt), now)}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {closed.length ? (
        <details className="mt-3">
          <summary className="min-h-12 cursor-pointer py-3 font-semibold text-ember-700">Closed reports ({closed.length})</summary>
          <ul className="space-y-2">
            {closed.map((r) => <li key={r.id}><Link href={`/moderation/reports/${r.id}`} className="block rounded-2xl bg-surface p-3 ring-1 ring-cream-200 hover:bg-cream-100">{r.excerpt}<span className="block text-sm text-cocoa-700">Closed {formatWhen(new Date(r.statusChangedAt), now, m.timeZone)}</span></Link></li>)}
          </ul>
        </details>
      ) : null}

      <SectionTitle id="mod-photos">Flagged photos <span className="font-normal text-cocoa-700">({data.held.length})</span></SectionTitle>
      {data.held.length === 0 ? <p className="text-cocoa-700">No photos are waiting for review.</p> : (
        <ul className="space-y-3" aria-labelledby="mod-photos" data-testid="held-photos">
          {data.held.map((p) => (
            <Card as="li" key={p.id} className="bg-surface">
              <div className="flex gap-3">
                <CatPortrait photoId={p.id} name={p.catName ?? "a cat"} className="size-24 shrink-0 rounded-2xl" />
                <div className="min-w-0">
                  <p className="font-semibold">{p.catName} <span className="font-normal text-cocoa-700">· shared by {p.ownerName}</span></p>
                  {p.caption ? <p className="[overflow-wrap:anywhere]">{p.caption}</p> : null}
                  <p className="text-sm text-cocoa-700">Hidden from the neighbourhood. Flagged for: {p.flags.map((f) => FLAG_TEXT[f.reason] ?? f.reason).join("; ") || "—"}</p>
                </div>
              </div>
              <HeldPhotoDecision photoId={p.id} />
            </Card>
          ))}
        </ul>
      )}

      <SectionTitle id="mod-verify">Verification requests <span className="font-normal text-cocoa-700">({data.requests.length})</span></SectionTitle>
      {data.requests.length === 0 ? <p className="text-cocoa-700">Nobody is waiting.</p> : (
        <ul className="space-y-3" aria-labelledby="mod-verify" data-testid="verification-requests">
          {data.requests.map((r) => (
            <Card as="li" key={r.id} className="bg-surface">
              <p className="font-semibold">{r.name} <span className="font-normal text-cocoa-700">· asked {formatWhen(new Date(r.createdAt), now, m.timeZone)}</span></p>
              {r.note ? <p className="text-cocoa-700 [overflow-wrap:anywhere]">“{r.note}”</p> : null}
              {r.mine ? <p className="mt-2 text-cocoa-700">This is your own request. Another moderator has to decide it.</p> : <VerificationDecision requestId={r.id} name={r.name} />}
            </Card>
          ))}
        </ul>
      )}

      <SectionTitle id="mod-members">Members</SectionTitle>
      <ul className="divide-y divide-cream-200 rounded-[var(--radius-card)] bg-surface px-4 ring-1 ring-cream-200" aria-labelledby="mod-members" data-testid="member-list">
        {data.people.map((p) => (
          <li key={p.membershipId} className="py-3">
            <p className="flex flex-wrap items-center gap-1.5"><span className="font-semibold">{p.name}{p.me ? " (you)" : ""}</span>
              <Chip className={p.verification === "verified" ? "bg-sage-100 text-sage-700" : "bg-cream-200 text-cocoa-700"}>{VERIFICATION_TEXT[p.verification]}</Chip>
              {p.role === "moderator" ? <Chip className="bg-dusk-100 text-dusk-700">Moderator</Chip> : null}</p>
            {p.verification === "verified" && !p.me ? <RevokeVerification membershipId={p.membershipId} name={p.name} /> : null}
          </li>
        ))}
      </ul>

      <SectionTitle>Requests for help</SectionTitle>
      <Card className="bg-surface">
        <p className="text-cocoa-700">Ask neighbours for a small, specific job (a profile detail, a check on a cat), then confirm the answers. Nobody can confirm their own.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <LinkButton href="/tasks/review" tone="secondary">{data.toReview ? `Review answers (${data.toReview})` : "Review answers"}</LinkButton>
          <LinkButton href="/tasks/new" tone="secondary">Ask for help</LinkButton>
        </div>
      </Card>

      <SectionTitle>Duplicate cats</SectionTitle>
      <Card className="bg-surface">
        <p className="text-cocoa-700">If two profiles turn out to be the same cat, merge them. History, photos and follow-ups move to the profile you keep.</p>
        <LinkButton href="/moderation/merge" tone="secondary" className="mt-3"><GitMerge className="size-5" aria-hidden="true" />Merge two profiles</LinkButton>
      </Card>

      <SectionTitle>Recent moderator activity</SectionTitle>
      {data.audit.length === 0 ? <p className="text-cocoa-700">Nothing recorded yet.</p> : (
        <ul className="space-y-1 text-cocoa-700" data-testid="audit-list">
          {data.audit.map((a, i) => <li key={i}><span className="font-semibold text-cocoa-900">{a.actor}</span> · {a.action.replace(/[._]/g, " ")} · {formatWhen(new Date(a.at), now, m.timeZone)}</li>)}
        </ul>
      )}

      <SectionTitle>Usage, last 30 days</SectionTitle>
      {data.metrics.length === 0 ? <p className="text-cocoa-700">No activity counted yet.</p> : (
        <ul className="grid grid-cols-2 gap-2 text-sm">
          {data.metrics.map((x) => <li key={x.name} className="rounded-2xl bg-surface p-3 ring-1 ring-cream-200"><span className="block font-semibold">{METRIC_LABELS[x.name] ?? x.name.replace(/_/g, " ")}</span>{x.events} event{x.events === 1 ? "" : "s"} · {x.people} {x.people === 1 ? "person" : "people"}</li>)}
        </ul>
      )}
      <p className="mt-2 text-sm text-cocoa-500">Counts only — no content. Private reports are not counted here.</p>
    </>
  );
}
