import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BookOpen, Lock, MapPin, MessageSquareWarning, NotebookPen, Pencil, ShieldCheck, ShieldQuestion, SquarePen } from "lucide-react";
import { ActivityList } from "@/components/ActivityList";
import { CatPortrait } from "@/components/CatPortrait";
import { FollowUpCard } from "@/components/FollowUpCard";
import { LocationCard } from "@/components/LocationCard";
import { MapVisibility } from "@/components/MapVisibility";
import { StampToast } from "@/components/fieldbook/StampToast";
import { cardSummary, freshStamp } from "@/server/domain/fieldbook";
import { features } from "@/server/features";
import { StatusChip } from "@/components/status";
import { Card, Chip, EmptyState, LinkButton, Notice, SectionTitle } from "@/components/ui";
import { ageText } from "@/lib/format";
import { computeStatus, reasonText } from "@/lib/status";
import { formatAgo, formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { getCat, getCatLocation } from "@/server/domain/cats";
import { catFollowUps } from "@/server/domain/followups";
import { catHistory } from "@/server/domain/logs";
import { catGallery } from "@/server/domain/photos";
import { requireMember, sessionToken } from "@/web/session";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cat = await withUser(await sessionToken(), (tx) => getCat(tx, id, new Date())).catch(() => null);
  return { title: cat?.name ?? "Cat" };
}

export default async function CatPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireMember();
  const m = viewer.membership;
  const { id } = await params;
  const sp = await searchParams;
  const now = new Date();
  const fb = features().fieldbook && !viewer.isGuest;
  const data = await withUser(await sessionToken(), async (tx) => {
    const cat = await getCat(tx, id, now).catch(() => null);
    if (!cat) return null;
    if (cat.state === "merged") {
      const target = await tx.one<{ id: string | null }>("select api.resolve_cat($1) as id", [id]);
      return { redirectTo: target?.id ?? null } as const;
    }
    return {
      cat,
      followUps: await catFollowUps(tx, id),
      history: await catHistory(tx, id, 40),
      gallery: await catGallery(tx, id, 12),
      // Fresh check on every render: RLS returns nothing unless the viewer is a verified active caretaker right now.
      location: await getCatLocation(tx, id),
      verified: (await tx.one<{ v: boolean }>("select app.is_verified() as v"))!.v,
      met: fb && sp.saved && !sp.followup ? await freshStamp(tx, id).catch(() => null) : null,
      fieldbook: fb ? await cardSummary(tx, id).catch(() => null) : null,
    } as const;
  });
  if (!data) notFound();
  if ("redirectTo" in data) {
    if (data.redirectTo) redirect(`/cats/${data.redirectTo}?merged_from=1`);
    notFound();
  }
  const { cat, followUps, history, gallery, location, verified } = data;
  const status = computeStatus(
    { lastFedAt: cat.lastFedAt ? new Date(cat.lastFedAt) : null, lastSeenAt: cat.lastSeenAt ? new Date(cat.lastSeenAt) : null, openFollowUps: cat.openFollowUps },
    now, m,
  );
  const when = (iso: string | null, none: string) => (iso ? formatWhen(new Date(iso), now, m.timeZone) : none);
  const canEdit = cat.createdBy === viewer.userId || m.role === "moderator";
  const open = followUps.filter((f) => f.state !== "resolved");
  const closed = followUps.filter((f) => f.state === "resolved").slice(0, 3);

  return (
    <article>
      {sp.saved ? <Notice tone="success" className="mb-4" title="Saved">{Number(sp.saved) > 1 ? `${sp.saved} care logs recorded` : "Care log recorded"}{sp.followup ? ", and a follow-up is open for neighbours" : ""}. <Link href="#history" className="font-semibold underline">Made a mistake?</Link></Notice> : null}
      {data.met ? <StampToast catId={data.met.catId} name={data.met.name} className="mb-4" /> : null}
      {sp.created ? <Notice tone="success" className="mb-4" title={`${cat.name} is in the field guide`}>Add a photo or log care to start the shared record.</Notice> : null}
      {sp.updated ? <Notice tone="success" className="mb-4">Profile updated.</Notice> : null}
      {sp.photo ? <Notice tone="success" className="mb-4" title="Photo added">It&apos;s in {cat.name}&apos;s gallery below, visible to members of this neighbourhood. It is not in the Photos feed.</Notice> : null}
      {sp.merged ? <Notice tone="success" className="mb-4" title="Profiles merged">History, photos and follow-ups from the duplicate are now here. The old link redirects to this page.</Notice> : null}
      {sp.merged_from ? <Notice tone="info" className="mb-4">That profile was merged into this one. The old link now leads here.</Notice> : null}

      <header className="overflow-hidden rounded-[var(--radius-card)] border border-hairline bg-surface">
        <CatPortrait eager photoId={cat.portraitPhotoId} name={cat.name} size="full" className="aspect-[4/3] w-full sm:aspect-[16/9]" />
        <div className="p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-[2rem] font-semibold leading-tight [overflow-wrap:anywhere]">{cat.name}</h1>
            <StatusChip status={status.status} />
          </div>
          {cat.aliases.length ? <p className="text-cocoa-700 [overflow-wrap:anywhere]">Also called {cat.aliases.join(", ")}</p> : null}
          {status.reasons.length ? (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {status.reasons.map((r) => <li key={r}><Chip className="bg-cream-100 text-cocoa-700 border border-line">{reasonText(r, status, m.notSeenHours)}</Chip></li>)}
            </ul>
          ) : null}
          {cat.bio ? (
            <p className="mt-3 font-display text-lg leading-snug text-cocoa-900">{cat.bio}</p>
          ) : (
            <p className="mt-3 text-cocoa-700">No bio yet.</p>
          )}
          {canEdit ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <LinkButton href={`/cats/${cat.id}/bio`} tone="secondary"><NotebookPen className="size-5" aria-hidden="true" />{cat.bio ? "Rewrite bio" : "Write a bio"}</LinkButton>
              <LinkButton href={`/cats/${cat.id}/edit`} tone="secondary"><Pencil className="size-5" aria-hidden="true" />Edit details</LinkButton>
            </div>
          ) : null}
        </div>
      </header>

      <SectionTitle>Care at a glance</SectionTitle>
      <dl className="grid grid-cols-2 gap-2" data-testid="last-values">
        <Last label="Last fed" value={when(cat.lastFedAt, "No feeding recorded")} sub={cat.lastFedBy && cat.lastFedAt ? `by ${cat.lastFedBy}` : undefined} />
        <Last label="Last seen" value={when(cat.lastSeenAt, "No sighting recorded")} />
        <Last label="Last groomed" value={when(cat.lastGroomedAt, "No grooming recorded")} sub={cat.lastHaircutAt ? `Haircut ${formatWhen(new Date(cat.lastHaircutAt), now, m.timeZone)}` : "No haircut recorded"} />
        <Last label="Last vet visit" value={when(cat.lastVetAt, "No vet visit recorded")} />
      </dl>

      <SectionTitle>How to recognise {cat.name}</SectionTitle>
      <Card>
        <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-2.5">
          <Row label="Usual area"><span className="inline-flex items-center gap-1.5"><MapPin className="size-4 text-cocoa-500" aria-hidden="true" />{cat.zoneName ?? "Not recorded"}</span></Row>
          <Row label="Coat">{cat.coat ?? "Not recorded"}</Row>
          <Row label="Markings">{cat.markings ?? "Not recorded"}</Row>
          <Row label="Age">{ageText(cat.ageEstimateYears, cat.ageAsOf)}</Row>
          <Row label="Sterilised">
            <span className="inline-flex items-center gap-1.5">
              {cat.sterilised === "unknown" ? <ShieldQuestion className="size-4 text-cocoa-500" aria-hidden="true" /> : <ShieldCheck className="size-4 text-cocoa-500" aria-hidden="true" />}
              {cat.sterilised === "yes" ? "Yes" : cat.sterilised === "no" ? "Not yet" : "Unknown"}
            </span>
          </Row>
          <Row label="Personality">
            {cat.personalityFacts.length ? <ul className="space-y-0.5">{cat.personalityFacts.map((f) => <li key={f}>{f}</li>)}</ul> : "Nothing noted yet"}
          </Row>
        </dl>
        <div className="mt-4">
          {verified ? (
            <LocationCard catId={cat.id} catName={cat.name}
              location={location ? { description: location.description, updatedByName: location.updatedByName, updatedText: formatAgo(new Date(location.updatedAt), now) } : null} />
          ) : (
            <div className="flex gap-3 rounded-2xl bg-cream-100 p-3.5 border border-line" data-testid="location-locked">
              <Lock className="mt-0.5 size-5 shrink-0 text-cocoa-700" aria-hidden="true" />
              <p className="text-cocoa-700">
                <span className="font-semibold text-cocoa-900">Exact spot is restricted.</span> To protect {cat.name}, only verified caretakers can see it.{" "}
                <Link href="/me/verification" className="font-semibold text-ember-700 underline underline-offset-4">About verification</Link>
              </p>
            </div>
          )}
        </div>
      </Card>

      <div id="follow-ups" className="scroll-mt-4" />
      <SectionTitle>Follow-ups</SectionTitle>
      {open.length === 0 && closed.length === 0 ? (
        <p className="text-cocoa-700">No open follow-ups. If something looks off, log care and tick “Ask a neighbour to follow up”.</p>
      ) : (
        <div className="space-y-2">
          {open.map((f) => <FollowUpCard key={f.id} item={f} viewerId={viewer.userId} isModerator={m.role === "moderator"} when={formatAgo(new Date(f.createdAt), now)} showCat={false} />)}
          {closed.map((f) => <FollowUpCard key={f.id} item={f} viewerId={viewer.userId} isModerator={m.role === "moderator"} when={formatAgo(new Date(f.createdAt), now)} showCat={false} />)}
        </div>
      )}

      <SectionTitle action={<Link href={`/photos/new?cat=${cat.id}`} className="py-2 text-sm font-semibold text-ember-700 underline underline-offset-4">Add a photo</Link>}>Gallery</SectionTitle>
      {gallery.length === 0 ? (
        <EmptyState title="No photos yet" action={<LinkButton href={`/photos/new?cat=${cat.id}`} tone="secondary">Add the first photo</LinkButton>}>A clear photo helps neighbours recognise {cat.name}.</EmptyState>
      ) : (
        <ul className="grid grid-cols-3 gap-2">
          {gallery.map((p) => (
            <li key={p.id}>
              <Link href={`/photos/${p.id}`} className="block overflow-hidden rounded-2xl ring-1 ring-cream-200">
                <CatPortrait photoId={p.id} name={cat.name} alt={p.caption ?? `Photo of ${cat.name} added by ${p.ownerName}`} className="aspect-square w-full" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <SectionTitle id="history">Care history</SectionTitle>
      {history.length === 0 ? (
        <EmptyState title="No sightings yet">Be the first to add one.</EmptyState>
      ) : (
        <Card className="py-1">
          <ActivityList items={history} now={now} timeZone={m.timeZone} linkTo="log" showCat={false} />
        </Card>
      )}
      <p className="mt-2 text-sm text-cocoa-500">Tap an entry to see its details, fix a mistake or view its edit history.</p>

      {data.fieldbook ? (
        <p className="mt-6">
          <Link href={`/collection/${data.fieldbook.catId}`} data-testid="fieldbook-link" className="inline-flex min-h-12 items-center gap-2 font-semibold text-terracotta underline underline-offset-4">
            <BookOpen className="size-5" aria-hidden="true" />{data.fieldbook.chapter ? `Your Fieldbook card: ${data.fieldbook.chapter}` : "Fieldbook"}
          </Link>
        </p>
      ) : null}

      {m.role === "moderator" ? <MapVisibility catId={cat.id} name={cat.name} hidden={cat.mapHidden} /> : null}

      <div className="mt-6">
        <LinkButton href={`/report?cat=${cat.id}`} tone="secondary" className="w-full"><MessageSquareWarning className="size-5" aria-hidden="true" />Report a concern privately</LinkButton>
        <p className="mt-1.5 text-center text-sm text-cocoa-500">Goes only to this neighbourhood&apos;s moderators. Never shown on the profile or feed.</p>
      </div>

      <div className="sticky bottom-[var(--nav-h)] z-20 -mx-4 mt-6 border-t border-line bg-paper px-4 py-3 sm:-mx-6 sm:px-6 lg:bottom-0">
        <LinkButton href={`/cats/${cat.id}/log`} className="min-h-14 w-full text-lg" data-testid="log-care"><SquarePen className="size-5" aria-hidden="true" />Log care</LinkButton>
      </div>
    </article>
  );
}

function Last({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-surface p-3 ring-1 ring-cream-200">
      <dt className="text-sm font-semibold text-cocoa-500">{label}</dt>
      <dd className="font-semibold leading-snug text-cocoa-900">{value}</dd>
      {sub ? <dd className="text-sm text-cocoa-700">{sub}</dd> : null}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-sm font-semibold text-cocoa-500 pt-0.5">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}
