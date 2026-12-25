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
    <div className="flex w-full bg-petrol-900">
      <Nav neighbourhood={viewer.membership.neighbourhoodName} />
      {/* Three kinds of page. An ordinary page is an ivory sheet laid on the petrol frame: dark type on a light
          page for forms and records. A page whose root is marked data-petrol (Scan, Collection, cards) draws straight
          on the frame. A page marked data-bleed (the map) takes the whole area. */}
      <main id="main" tabIndex={-1} className={[
        "outline-none mx-auto w-full min-w-0",
        "has-[[data-bleed]]:max-w-none has-[[data-bleed]]:p-0",
        "has-[[data-petrol]]:max-w-3xl has-[[data-petrol]]:px-4 has-[[data-petrol]]:pb-28 has-[[data-petrol]]:pt-[calc(0.75rem+env(safe-area-inset-top))] sm:has-[[data-petrol]]:px-6 lg:has-[[data-petrol]]:pb-12",
        "not-has-[[data-bleed]]:not-has-[[data-petrol]]:max-w-2xl not-has-[[data-bleed]]:not-has-[[data-petrol]]:pt-[calc(0.5rem+env(safe-area-inset-top))] lg:not-has-[[data-bleed]]:not-has-[[data-petrol]]:py-6",
      ].join(" ")}>
        <div className="sheet">{children}</div>
      </main>
      <LiveRefresh initialRevision={rev} initialDay={localDateKey(new Date(), viewer.membership.timeZone)} />
    </div>
  );
}
