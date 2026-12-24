import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/AuthForms";
import { Card, PageTitle } from "@/components/ui";
import { getViewer } from "@/web/session";

export const metadata = { title: "Create account" };

export default async function SignUpPage() {
  const viewer = await getViewer();
  if (viewer && !viewer.isGuest) redirect(viewer.membership ? "/" : "/join");
  return (
    <>
      <PageTitle title="Create your account">You&apos;ll join your neighbourhood with an invite code next.</PageTitle>
      <Card><SignUpForm /></Card>
    </>
  );
}
