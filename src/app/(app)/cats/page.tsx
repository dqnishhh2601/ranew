import Link from "next/link";
import { Plus } from "lucide-react";
import { CatFilters } from "@/components/CatFilters";
import { CatPortrait } from "@/components/CatPortrait";
import { StatusChip } from "@/components/status";
import { EmptyState, LinkButton, Notice, PageTitle } from "@/components/ui";
import { formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { listCats } from "@/server/domain/cats";
import { withStatus } from "@/server/domain/today";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Cats" };

export default async function CatsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; pick?: string }> }) {
  const viewer = await requireMember();
  const m = viewer.membership;
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 60);
  const now = new Date();
  const [all, matched] = await withUser(await sessionToken(), async (tx) => {
    const everything = await listCats(tx, now);
    return [everything.length, withStatus(q ? await listCats(tx, now, q) : everything, now, m)] as const;
  });
  const counts: Record<string, number> = { all: matched.length, needs_care: 0, not_seen: 0, ok: 0 };
  for (const c of matched) counts[c.status.status]++;
  const shown = sp.status ? matched.filter((c) => c.status.status === sp.status) : matched;
  const picking = sp.pick === "log";

  return (
    <>
      <PageTitle title={picking ? "Who did you care for?" : "Cats"} eyebrow={m.neighbourhoodName}>
        {picking ? "Pick a cat to log care." : `${all} cat${all === 1 ? "" : "s"} in this neighbourhood's field guide.`}
      </PageTitle>
      {!viewer.isGuest && !picking ? (
        <p className="-mt-2 mb-3 flex flex-wrap gap-x-5">
          <Link href="/cats?pick=log" className="inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4">Log care</Link>
          <Link href="/log" className="inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4">Log by voice or typing</Link>
          <Link href="/cats/new" className="inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4">Add a cat</Link>
        </p>
      ) : null}
      {all === 0 ? (
        <EmptyState title="No cats yet" action={<LinkButton href="/cats/new">Add the first cat</LinkButton>}>
          Add a cat you know so neighbours can start a shared record.
        </EmptyState>
      ) : (
        <>
          <CatFilters counts={counts} />
          {shown.length === 0 ? (
            <div className="mt-5">
              <EmptyState title="No cats match">
                {q ? `Nothing matches “${q}”${sp.status ? " with that status" : ""}.` : "No cats have that status right now."} Try another search, or add a new cat.
              </EmptyState>
            </div>
          ) : (
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="cat-grid">
              {shown.map((c) => (
                <li key={c.id}>
                  <Link href={picking ? `/cats/${c.id}/log` : `/cats/${c.id}`}
                    className="group block h-full overflow-hidden rounded-[var(--radius-card)] border border-hairline bg-white">
                    <CatPortrait photoId={c.portraitPhotoId} name={c.name} className="aspect-square w-full" />
                    <div className="p-3">
                      <p className="font-display text-lg font-semibold leading-tight [overflow-wrap:anywhere]">{c.name}</p>
                      <StatusChip status={c.status.status} className="mt-1.5" />
                      <p className="mt-1.5 text-sm text-cocoa-700">
                        {c.lastFedAt ? <>Fed {formatWhen(new Date(c.lastFedAt), now, m.timeZone)}</> : "No feeding recorded"}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {picking ? <Notice className="mt-5">Not sure which cat it was? <Link href="/identify" className="font-semibold underline">Identify from a photo</Link> instead.</Notice> : null}
          <LinkButton href="/cats/new" tone="secondary" className="mt-6 w-full"><Plus className="size-5" aria-hidden="true" />Add a cat</LinkButton>
        </>
      )}
    </>
  );
}
