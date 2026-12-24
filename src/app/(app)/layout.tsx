import { LiveRefresh } from "@/components/LiveRefresh";
import { Nav } from "@/components/Nav";
import { localDateKey } from "@/lib/time";
import { withUser } from "@/server/db";
import { revision } from "@/server/domain/logs";
import { requireMember, sessionToken } from "@/web/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireMember();
  const rev = (await withUser(await sessionToken(), revision)) ?? 0;
  return (
    <div className="mx-auto flex w-full max-w-6xl">
      <Nav neighbourhood={viewer.membership.neighbourhoodName} />
      <main id="main" tabIndex={-1} className="outline-none safe-top mx-auto w-full min-w-0 max-w-2xl px-4 pb-36 pt-5 sm:px-6 lg:pb-16 lg:pt-8">
        {children}
      </main>
      <LiveRefresh initialRevision={rev} initialDay={localDateKey(new Date(), viewer.membership.timeZone)} />
    </div>
  );
}
