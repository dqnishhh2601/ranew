// "Help this cat" in the guest demo: the next of three fictional tasks for one card. Members are sent to the real
// requests about the cat instead; there a different neighbour reviews every answer.
import { notFound, redirect } from "next/navigation";
import { GuestTask } from "@/components/collect/GuestTask";
import { withUser } from "@/server/db";
import { gameActive, loadCard } from "@/server/domain/collection";
import { guestStory, guestTaskCat, guestTaskOpen } from "@/server/domain/guestGame";
import { buildGuestTask } from "@/server/game/guestTasks";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Help this cat" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function HelpPage({ params }: { params: Promise<{ catId: string }> }) {
  const viewer = await requireMember();
  const { catId } = await params;
  if (!UUID.test(catId)) notFound();
  if (!viewer.isGuest) redirect(`/collection/${catId}#help`);

  const data = await withUser(await sessionToken(), async (tx) => {
    if (!(await gameActive(tx, true))) return null;
    const card = await loadCard(tx, true, catId);
    const cat = await guestTaskCat(tx, catId);
    if (!card || !cat) return null;
    const open = await guestTaskOpen(tx, catId);
    return { card, open, story: await guestStory(tx), task: open.available ? buildGuestTask(cat, open.seq, open.storyDay) : null };
  });
  if (!data) redirect("/collection");
  const { card, open, story, task } = data;
  const back = { href: `/collection/${card.catId}`, label: `Back to ${card.name}'s card` };

  return (
    <div data-petrol>
      <GuestTask back={back} task={card.stage === "browse" ? null : task} unavailable={card.stage === "browse" ? "no_card" : open.reason} day={story.day} canAdvance={story.canAdvance} base={card.base}
        card={{ id: card.catId, name: card.name, stage: card.stage === "browse" ? "met" : card.stage, base: card.base, metOn: card.metOn, portraitPhotoId: card.portraitPhotoId, portraitFocus: card.portraitFocus }} />
    </div>
  );
}
