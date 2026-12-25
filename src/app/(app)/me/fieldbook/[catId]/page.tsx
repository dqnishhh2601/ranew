// A Fieldbook card is now a Collection card. Old links and bookmarks keep working.
import { notFound, redirect } from "next/navigation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function FieldbookCardPage({ params, searchParams }: { params: Promise<{ catId: string }>; searchParams: Promise<{ from?: string }> }) {
  const { catId } = await params;
  if (!UUID.test(catId)) notFound();
  redirect(`/collection/${catId}${(await searchParams).from === "stamp" ? "?from=stamp" : ""}`);
}
