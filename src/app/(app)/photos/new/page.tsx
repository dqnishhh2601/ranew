import { PhotoShare } from "@/components/PhotoShare";
import { EmptyState, LinkButton, PageTitle } from "@/components/ui";
import { withUser } from "@/server/db";
import { listCats } from "@/server/domain/cats";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Share a photo" };

export default async function NewPhotoPage({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  await requireCaretaker("photo");
  const sp = await searchParams;
  const cats = await withUser(await sessionToken(), (tx) => listCats(tx, new Date()));
  return (
    <>
      <PageTitle title="Share a photo">Visible only to members of your neighbourhood. You review it before it&apos;s shared.</PageTitle>
      {cats.length === 0
        ? <EmptyState title="No cats yet" action={<LinkButton href="/cats/new">Add a cat</LinkButton>}>Add a cat to the field guide first.</EmptyState>
        : <PhotoShare cats={cats.map((c) => ({ id: c.id, name: c.name }))} initialCatId={cats.some((c) => c.id === sp.cat) ? sp.cat! : null} />}
    </>
  );
}
