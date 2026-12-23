import { MergeTool, type MergeCat } from "@/components/MergeTool";
import { PageTitle } from "@/components/ui";
import { ageText } from "@/lib/format";
import { withUser } from "@/server/db";
import { getCat, listCats } from "@/server/domain/cats";
import { requireModerator, sessionToken } from "@/web/session";

export const metadata = { title: "Merge duplicate cats" };

export default async function MergePage() {
  await requireModerator();
  const now = new Date();
  const cats = await withUser(await sessionToken(), async (tx) => {
    const out: MergeCat[] = [];
    for (const c of await listCats(tx, now)) {
      const d = await getCat(tx, c.id, now);
      if (!d || d.state !== "active") continue;
      out.push({
        id: d.id, name: d.name, version: d.version, coat: d.coat, markings: d.markings, zoneName: d.zoneName, sterilised: d.sterilised, bio: d.bio,
        portraitPhotoId: d.portraitPhotoId, age: d.ageEstimateYears != null ? ageText(d.ageEstimateYears, d.ageAsOf) : null,
      });
    }
    return out;
  });
  return (
    <>
      <PageTitle title="Merge duplicate cats">When two profiles are the same cat. Everything moves in one step, or nothing does.</PageTitle>
      <MergeTool cats={cats} />
    </>
  );
}
