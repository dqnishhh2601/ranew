// Scan: camera or file first, with finding the cat yourself always beside it. Guests get labelled samples run through
// the real matcher, their own photo against the fictional demo gallery, and one scripted first encounter.
import Link from "next/link";
import { ScanFlow, type ScanCat } from "@/components/scan/ScanFlow";
import { GameTitle } from "@/components/collect/bits";
import { GUEST_SAMPLES } from "@/lib/guestGame";
import { SCAN_HONESTY, SCAN_STATUS_LABEL } from "@/lib/scanCopy";
import { aiEnabled } from "@/server/ai/worker";
import { withUser } from "@/server/db";
import { listCats } from "@/server/domain/cats";
import { GUEST_SCAN_REFUSAL, guestScanStatus } from "@/server/game/guestScan";
import { requireMember, sessionToken } from "@/web/session";

export const metadata = { title: "Scan" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ScanPage({ searchParams }: { searchParams: Promise<{ meet?: string }> }) {
  const viewer = await requireMember();
  const guest = viewer.isGuest;
  const wanted = (await searchParams).meet;
  const all = await withUser(await sessionToken(), (tx) => listCats(tx, new Date()));
  const cats: ScanCat[] = all.slice(0, 400).map((c) => ({ id: c.id, name: c.name, photoId: c.portraitPhotoId, markings: c.markings, coat: c.coat }));
  // The scripted encounter exists only in the fictional guest world. A member is never walked to a cat.
  const meet = guest && wanted && UUID.test(wanted) ? cats.find((c) => c.id === wanted) ?? null : null;

  const status = guest ? guestScanStatus() : { upload: aiEnabled(), reason: aiEnabled() ? "on" : "recognition_off" };
  const upload = {
    allowed: status.upload,
    reason: status.upload ? null
      : status.reason === "guest_scan_off" ? GUEST_SCAN_REFUSAL.guest_scan_off.message
      : "Photo matching is switched off on this server. Find the cat yourself below.",
  };

  return (
    <div data-petrol>
      <GameTitle title="Scan" />
      <ScanFlow key={meet?.id ?? "scan"} guest={guest} upload={upload} samples={guest ? GUEST_SAMPLES : []} cats={cats} meet={meet} place={viewer.membership.neighbourhoodName} />
      {meet ? null : (
        <p className="mx-auto mt-6 max-w-md text-sm text-muted" data-testid="scan-honesty">
          <span className="mr-1.5 inline-block rounded-full border border-line px-2 py-0.5 font-semibold" data-testid="identify-experimental">{SCAN_STATUS_LABEL}</span>
          {SCAN_HONESTY} You choose the match; nothing is saved or linked until you do.{" "}
          <Link href="/me#how" className="font-semibold underline underline-offset-4">How Ranew helps</Link>
        </p>
      )}
    </div>
  );
}
