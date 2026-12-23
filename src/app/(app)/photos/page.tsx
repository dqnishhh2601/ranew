import { ImagePlus } from "lucide-react";
import { PhotoCard } from "@/components/PhotoCard";
import { EmptyState, LinkButton, Notice, PageTitle } from "@/components/ui";
import { formatWhen } from "@/lib/time";
import { withUser } from "@/server/db";
import { photoFeed } from "@/server/domain/photos";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Photos" };

export default async function PhotosPage({ searchParams }: { searchParams: Promise<{ shared?: string }> }) {
  const viewer = await requireMember();
  const sp = await searchParams;
  const now = new Date();
  const photos = await withUser(await sessionToken(), (tx) => photoFeed(tx, 30));
  return (
    <>
      <PageTitle title="Photos">Shared by neighbours in {viewer.membership.neighbourhoodName}. Only members can see these.</PageTitle>
      {sp.shared ? <Notice tone="success" className="mb-4" title="Photo shared">Your neighbours can see it now.</Notice> : null}
      <LinkButton href="/photos/new" className="mb-4 w-full"><ImagePlus className="size-5" aria-hidden="true" />Share a photo</LinkButton>
      {photos.length === 0 ? (
        <EmptyState title="No photos yet">Be the first to share a photo of one of your neighbourhood&apos;s cats.</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2" data-testid="photo-feed">
          {photos.map((p) => <PhotoCard key={p.id} photo={p} mine={p.ownerId === viewer.userId} when={formatWhen(new Date(p.createdAt), now, viewer.membership.timeZone)} />)}
        </ul>
      )}
    </>
  );
}
