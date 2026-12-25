// The viewer's own collection, for members and for guests, in one shape. Members read the Fieldbook records
// (approved help, reviewed by someone else); guests read their private demo cards. The two never mix: a guest's
// rows live in their own tables and are deleted with the guest.
import type { FieldbookCardData } from "@/lib/fieldbook";
import type { Tx } from "../db";
import { features } from "../features";
import { fieldbookState, getCard, listCards, toCard, type CardRow } from "./fieldbook";

export interface Album {
  /** The game is on for this viewer. Off means: care screens only, no cards, no invitations. */
  active: boolean;
  isGuest: boolean;
  cards: FieldbookCardData[];
}

/** Whether the caller really is a guest whose game tables exist. The database's own answer is used, not the
 *  page's flag: the guest functions refuse anyone else, so a wrong flag must fall through to the member path. */
async function guestReady(tx: Tx): Promise<boolean> {
  return !!(await tx.one<{ ok: boolean }>("select app.is_guest() and to_regprocedure('api.guest_cards(uuid)') is not null as ok"))?.ok;
}

export async function loadAlbum(tx: Tx, isGuest: boolean): Promise<Album> {
  if (!features().fieldbook) return { active: false, isGuest, cards: [] };
  if (isGuest && (await guestReady(tx))) {
    return { active: true, isGuest: true, cards: (await tx.rows<CardRow>("select * from api.guest_cards(null)")).map(toCard) };
  }
  const state = await fieldbookState(tx);
  return { active: state.active, isGuest, cards: state.active ? await listCards(tx) : [] };
}

/** One cat's card for the viewer. A 'browse' card when nothing has been earned yet; null when the game is off. */
export async function loadCard(tx: Tx, isGuest: boolean, catId: string): Promise<FieldbookCardData | null> {
  if (!features().fieldbook) return null;
  if (isGuest && (await guestReady(tx))) {
    const r = await tx.one<CardRow>("select * from api.guest_cards($1)", [catId]);
    return r ? toCard(r) : null;
  }
  return getCard(tx, catId);
}

const RANK = { friend: 3, helping: 2, met: 1, browse: 0 } as const;
/** Most grown first, then most recently touched, then by name: the order the tray and the album open in. */
export function albumOrder(cards: FieldbookCardData[]): FieldbookCardData[] {
  const last = (c: FieldbookCardData) => c.lastHelpedOn ?? c.metOn ?? "";
  return [...cards].sort((a, b) => last(b).localeCompare(last(a)) || RANK[b.stage] - RANK[a.stage] || a.name.localeCompare(b.name));
}

/** Whether the game is on for this viewer right now. */
export async function gameActive(tx: Tx, isGuest: boolean): Promise<boolean> {
  if (!features().fieldbook) return false;
  if (isGuest && (await guestReady(tx))) return true;
  return (await fieldbookState(tx)).active;
}
