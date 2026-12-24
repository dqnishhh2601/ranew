import { CatForm } from "@/components/CatForm";
import { PageTitle } from "@/components/ui";
import { withUser } from "@/server/db";
import { listZones } from "@/server/domain/cats";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Add a cat" };

export default async function NewCatPage() {
  await requireCaretaker("cat");
  const zones = await withUser(await sessionToken(), listZones);
  return (
    <>
      <PageTitle title="Add a cat">Start with what you know. Unknowns can stay unknown.</PageTitle>
      <CatForm zones={zones} cancelHref="/cats" />
    </>
  );
}
