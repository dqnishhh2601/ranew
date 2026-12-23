import { RecoverForm } from "@/components/AuthForms";
import { Card, PageTitle } from "@/components/ui";

export const metadata = { title: "Reset password" };

export default function RecoverPage() {
  return (
    <>
      <PageTitle title="Reset your password">Enter your email and we&apos;ll send a one-time link.</PageTitle>
      <Card><RecoverForm /></Card>
    </>
  );
}
