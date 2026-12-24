import { redirect } from "next/navigation";
import { signOutAction } from "@/app/actions/auth";
import { JoinForm } from "@/components/AuthForms";
import { Button, Card, PageTitle } from "@/components/ui";
import { demoEnabled } from "@/server/auth";
import { requireViewer } from "@/web/session";

export const metadata = { title: "Join a neighbourhood" };

export default async function JoinPage() {
  const viewer = await requireViewer();
  if (viewer.membership) redirect("/");
  return (
    <>
      <PageTitle title={`Hello, ${viewer.displayName}`}>
        Ranew is organised by neighbourhood. Everything you see and add stays inside the one you join.
      </PageTitle>
      <Card><JoinForm demoCode={demoEnabled() ? "YISHUN-DEMO" : null} /></Card>
      <form action={signOutAction} className="mt-6"><Button tone="quiet" type="submit">Sign out</Button></form>
    </>
  );
}
