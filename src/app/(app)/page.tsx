import { HomeScreen, type HomeVariant } from "@/components/home/HomeScreen";
import { withUser } from "@/server/db";
import { loadHome } from "@/server/domain/home";
import { requireMember, sessionToken, statusConfig } from "@/web/session";

export const metadata = { title: "Map" };

/** The composition kept after comparing both (docs/design/home-decision.md). `?v=b` still renders the other for the record. */
const KEPT: HomeVariant = "a";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const viewer = await requireMember();
  const m = viewer.membership;
  const { v } = await searchParams;
  const data = await withUser(await sessionToken(), (tx) =>
    loadHome(tx, new Date(), statusConfig(m), { neighbourhood: m.neighbourhoodName, isDemo: m.isDemo, isGuest: viewer.isGuest, viewerId: viewer.userId }));
  return <HomeScreen data={data} variant={v === "a" || v === "b" ? v : KEPT} />;
}
