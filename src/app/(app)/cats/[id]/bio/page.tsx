import { notFound, redirect } from "next/navigation";
import { BioEditor } from "@/components/BioEditor";
import { PageTitle } from "@/components/ui";
import { bioFacts } from "@/server/ai/bio";
import { withUser } from "@/server/db";
import { getCat } from "@/server/domain/cats";
import { requireCaretaker, sessionToken } from "@/web/session";

export const metadata = { title: "Character bio" };

export default async function BioPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireCaretaker("cat");
  const { id } = await params;
  const cat = await withUser(await sessionToken(), (tx) => getCat(tx, id, new Date()).catch(() => null));
  if (!cat) notFound();
  if (cat.state === "merged") redirect(`/cats/${id}`);
  return (
    <>
      <PageTitle title={`${cat.name}'s bio`}>A short, friendly description for the field guide. Drafted from approved facts; a person approves it.</PageTitle>
      <BioEditor cat={{ id: cat.id, name: cat.name, version: cat.version, bio: cat.bio, bioFactRefs: cat.bioFactRefs }} facts={bioFacts(cat)}
        canApprove={cat.createdBy === viewer.userId || viewer.membership.role === "moderator"} />
    </>
  );
}
