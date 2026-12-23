import { IdentifyFlow } from "@/components/IdentifyFlow";
import { PageTitle } from "@/components/ui";
import { requireMember } from "@/web/session";

export const metadata = { title: "Identify a cat" };

export default async function IdentifyPage() {
  await requireMember();
  return (
    <>
      <PageTitle title="Identify a cat">Ranew suggests up to three possible matches from your neighbourhood. You decide.</PageTitle>
      <IdentifyFlow />
    </>
  );
}
