import { notFound } from "next/navigation";
import { CatForm } from "@/components/CatForm";
import { PortraitCrop } from "@/components/PortraitCrop";
import { Notice, PageTitle } from "@/components/ui";
import { withUser } from "@/server/db";
import { parseFocal } from "@/server/images";
import { getCat, listZones } from "@/server/domain/cats";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Edit cat" };

export default async function EditCatPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireCaretaker("cat");
  const { id } = await params;
  const data = await withUser(await sessionToken(), async (tx) => ({
    cat: await getCat(tx, id, new Date()).catch(() => null), zones: await listZones(tx),
    focal: await tx.one<{ focal: unknown }>("select p.focal from public.photos p join public.cats c on c.portrait_photo_id = p.id where c.id = $1", [id]).catch(() => null),
  }));
  if (!data.cat || data.cat.state !== "active") notFound();
  const cat = data.cat;
  const focal = parseFocal(data.focal?.focal);
  const canEdit = cat.createdBy === viewer.userId || viewer.membership.role === "moderator";
  return (
    <>
      <PageTitle title={`Edit ${cat.name}`} />
      {canEdit ? (
        <CatForm zones={data.zones} edit={{ id: cat.id, version: cat.version }} cancelHref={`/cats/${cat.id}`}
          initial={{ name: cat.name, aliases: cat.aliases.join(", "), zoneId: cat.zoneId ?? "", coat: cat.coat ?? "", markings: cat.markings ?? "",
            age: cat.ageEstimateYears == null ? "" : String(cat.ageEstimateYears), sterilised: cat.sterilised, facts: cat.personalityFacts.join("\n") }} />
      ) : null}
      {canEdit && cat.portraitPhotoId ? <PortraitCrop photoId={cat.portraitPhotoId} name={cat.name} initial={focal?.avatar ?? null} /> : null}
      {canEdit ? null : (
        <Notice tone="info" title="You can't edit this profile">Only the neighbour who added {cat.name}, or a moderator, can change the profile. You can still log care and add photos.</Notice>
      )}
    </>
  );
}
