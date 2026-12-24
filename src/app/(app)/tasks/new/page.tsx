// Moderators write a request. The person who writes it can never be the one who earns from it.
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CreateTaskForm } from "@/components/fieldbook/TaskForms";
import { PageTitle } from "@/components/ui";
import { withUser } from "@/server/db";
import { assignableMembers, taskCats } from "@/server/domain/fieldbook";
import { requireModerator, sessionToken } from "@/web/session";

export const metadata = { title: "Post a request" };

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  await requireModerator();
  const { cats, members } = await withUser(await sessionToken(), async (tx) => ({ cats: await taskCats(tx), members: await assignableMembers(tx) }));
  const cat = (await searchParams).cat;
  return (
    <>
      <Link href="/tasks" className="mb-2 inline-flex min-h-12 items-center gap-1 font-semibold underline underline-offset-4">
        <ArrowLeft className="size-5" aria-hidden="true" />Requests
      </Link>
      <PageTitle title="Post a request">One small, everyday job a neighbour can do without disturbing a cat. Keep it to what is actually needed.</PageTitle>
      {cats.length
        ? <CreateTaskForm cats={cats} members={members} defaultCatId={cat} />
        : <p>There are no cats in this neighbourhood yet, so there is nothing to ask about.</p>}
    </>
  );
}
