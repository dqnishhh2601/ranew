import type { BaseMark, Stage, Together } from "./fieldbook";
// What the Home screen receives. Deliberately small and safe: broad zone ids and names, times, one reason.
// No coordinates of any cat, no exact spots, nothing from confidential reports.
export interface HomeCat {
  id: string;
  name: string;
  photoId: string | null;
  /** Broad area of the latest direct sighting; null when it may not be drawn. */
  zoneId: string | null;
  zoneName: string | null;
  onMap: boolean;
  /** Why a cat is not on the map, shown in List. */
  areaNote: "Area unknown" | "Area hidden" | null;
  needsHelp: boolean;
  /** One short observation, e.g. "No feed logged today". */
  reason: string | null;
  /** The same reason, worded for the sheet where "Last seen …" is already shown beside it. */
  reasonDetail: string | null;
  /** Suggested first action for this cat. */
  suggest: "feed" | "sighting";
  seen: { text: string; abs: string } | null;
  fed: { text: string; abs: string; by: string | null } | null;
  /** Fed within the last three hours by anyone: shown before a second feed is logged. */
  fedRecent: boolean;
  followUpNote: string | null;
  /** who has said they will look into the open follow-up, in words ("Ben said they'll check"); null when nobody has */
  followUpClaim?: string | null;
  /** The viewer already has this cat's card (a prior encounter). Never set for a cat the viewer has not met. */
  met?: boolean;
}

/** One card in the viewer's own collection, as the map's tray shows it. */
export interface TrayCard {
  catId: string;
  name: string;
  photoId: string | null;
  focus: { x: number; y: number } | null;
  stage: Exclude<Stage, "browse">;
  base: BaseMark;
  metOn: string | null;
}

export interface HomeZone {
  id: string;
  name: string;
  /** Position of the zone's predetermined centre in map units. */
  x: number;
  y: number;
}

export interface HomeActivity {
  id: string;
  catId: string;
  text: string;
  when: string;
  abs: string;
}

export interface HomeData {
  neighbourhood: string;
  isDemo: boolean;
  isGuest: boolean;
  cats: HomeCat[];
  zones: HomeZone[];
  /** Every zone a sighting may be filed under (including ones without a map centre). */
  areas: { id: string; name: string }[];
  needsHelp: number;
  activity: HomeActivity[];
  /** datetime-local value for "now" in the neighbourhood's zone. */
  nowLocal: string;
  /** Fieldbook's shared weekly list; null for guests, when the game is off, or when the member has hidden it. */
  together?: Together | null;
  /** The collecting game is on for this viewer (off: switched off for the neighbourhood, or hidden by the member). */
  game: boolean;
  /** The viewer's own cards, most recently grown first. */
  collection: TrayCard[];
  /** Guests with an empty collection only: the fictional sample encounter the map offers. Never a real cat. */
  invite: { catId: string; name: string; photoId: string | null } | null;
}
