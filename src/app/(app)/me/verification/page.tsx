import { VerificationRequest } from "@/components/VerificationRequest";
import { Card, Notice, PageTitle } from "@/components/ui";
import { requireCaretaker } from "@/web/session";

export const metadata = { title: "Caretaker verification" };

export default async function VerificationPage() {
  const viewer = await requireCaretaker("account");
  const v = viewer.membership.verification;
  return (
    <>
      <PageTitle title="Caretaker verification">Verified caretakers can see and update the exact spots where cats are usually found.</PageTitle>
      <Card className="mb-4">
        <p>Exact locations are kept from most members so they can&apos;t be misused. A moderator in your neighbourhood decides each request; nobody can approve their own.</p>
      </Card>
      {v === "verified" ? <Notice tone="success" title="You're a verified caretaker">You can see exact locations on cat profiles. A moderator can withdraw this at any time.</Notice>
        : v === "pending" ? <Notice tone="info" title="Request sent"><span data-testid="verify-pending">A moderator will review it. You&apos;ll see the result here.</span></Notice>
          : (
            <>
              {v === "rejected" ? <Notice tone="warning" className="mb-3" title="Your last request wasn't approved">You can ask again if things have changed.</Notice> : null}
              {v === "revoked" ? <Notice tone="warning" className="mb-3" title="Your verification was withdrawn">You no longer see exact locations. You can ask again.</Notice> : null}
              <VerificationRequest />
            </>
          )}
    </>
  );
}
