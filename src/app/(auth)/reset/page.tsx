import Link from "next/link";
import { ResetForm } from "@/components/AuthForms";
import { Card, Notice, PageTitle } from "@/components/ui";

export const metadata = { title: "Choose a new password" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <>
      <PageTitle title="Choose a new password" />
      {token ? <Card><ResetForm token={token} /></Card> : (
        <Notice tone="error" title="This link is missing its code">
          Open the link from your email again, or <Link className="underline" href="/recover">request a new one</Link>.
        </Notice>
      )}
    </>
  );
}
