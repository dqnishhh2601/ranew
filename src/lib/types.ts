// Shared shapes passed between server and client components (plain JSON-serialisable data).
export const EVENT_TYPES = ["fed", "water", "groomed", "seen", "vet"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const UNITS = ["can", "pouch", "cup", "scoop", "bowl", "g", "ml"] as const;
export type Unit = (typeof UNITS)[number];
export const DETAILS: Record<EventType, readonly string[]> = {
  fed: [], water: [], seen: [],
  groomed: ["brushed", "haircut", "nails"],
  vet: ["checkup", "treatment", "sterilisation"],
};
export const EVENT_LABEL: Record<EventType, string> = { fed: "Fed", water: "Water", groomed: "Groomed", seen: "Seen", vet: "Vet" };
export const EVENT_PAST: Record<EventType, string> = { fed: "fed", water: "gave water to", groomed: "groomed", seen: "saw", vet: "logged a vet visit for" };
export const DETAIL_LABEL: Record<string, string> = {
  brushed: "Brushed", haircut: "Haircut", nails: "Nail trim", checkup: "Check-up", treatment: "Treatment", sterilisation: "Sterilisation",
};

export const FOLLOW_UP_CATEGORIES = ["observation", "not_eating", "moving_oddly", "eyes_or_skin", "not_seen", "other"] as const;
export type FollowUpCategory = (typeof FOLLOW_UP_CATEGORIES)[number];
export const FOLLOW_UP_LABEL: Record<FollowUpCategory, string> = {
  observation: "General observation", not_eating: "Not eating as usual", moving_oddly: "Moving differently",
  eyes_or_skin: "Eyes, coat or skin", not_seen: "Not seen lately", other: "Something else",
};

export const REPORT_TYPES = ["welfare", "possible_abuse", "hazard", "other"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_TYPE_LABEL: Record<ReportType, string> = {
  welfare: "Welfare concern", possible_abuse: "Possible abuse", hazard: "Hazard in the area", other: "Something else",
};
export const URGENCIES = ["low", "normal", "urgent"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const REPORT_STATUSES = ["new", "reviewing", "referred", "closed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = { new: "New", reviewing: "Reviewing", referred: "Referred", closed: "Closed" };
/** What a caretaker found when they went to check on a guest's report. */
export const CHECK_OUTCOMES = ["seen_ok", "needs_care", "not_found"] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];
export const CHECK_OUTCOME_LABEL: Record<CheckOutcome, string> = { seen_ok: "Checked: no problem found", needs_care: "Checked: care is needed", not_found: "Looked: cat not found" };
/** Where a guest's report stands with the caretakers. `byMe` and `byName` are about the caretaker, never the reporter. */
export interface ReportCheck { state: "open" | "taken" | "done"; byMe: boolean; byName: string | null; outcome: CheckOutcome | null; at: string | null }

export type Sterilised = "yes" | "no" | "unknown";

export interface CatSnapshot {
  id: string;
  name: string;
  aliases: string[];
  coat: string | null;
  markings: string | null;
  zoneId: string | null;
  zoneName: string | null;
  sterilised: Sterilised;
  portraitPhotoId: string | null;
  version: number;
  lastFedAt: string | null;
  lastWaterAt: string | null;
  lastGroomedAt: string | null;
  lastHaircutAt: string | null;
  lastSeenAt: string | null;
  lastVetAt: string | null;
  openFollowUps: number;
  lastFedBy: string | null;
  /** Broad area of the latest valid direct sighting that carried one — the only thing the map is drawn from. */
  seenZoneId: string | null;
  seenZoneName: string | null;
  seenZoneSlug: string | null;
  seenZoneAt: string | null;
  /** False when the area or the cat is hidden from the map, or no dated sighting with an area exists. */
  onMap: boolean;
  mapHidden: boolean;
  /** How the avatar should be framed inside a wider picture: 0..1 across and down. */
  portraitFocus: { x: number; y: number } | null;
}

export interface CatDetail extends CatSnapshot {
  ageEstimateYears: number | null;
  ageAsOf: string | null;
  personalityFacts: string[];
  bio: string | null;
  bioFactRefs: string[] | null;
  createdBy: string;
  state: "active" | "merged";
}

export interface CareLogItem {
  id: string;
  catId: string;
  catName: string;
  authorId: string;
  authorName: string;
  eventType: EventType;
  detail: string | null;
  amount: number | null;
  unit: Unit | null;
  note: string | null;
  occurredAt: string;
  recordedAt: string;
  directlySeen: boolean;
  source: string;
  voidedAt: string | null;
  voidReason: string | null;
  version: number;
}

export interface FollowUpItem {
  id: string;
  catId: string;
  catName: string;
  category: FollowUpCategory;
  note: string | null;
  state: "open" | "claimed" | "resolved";
  assigneeId: string | null;
  assigneeName: string | null;
  createdByName: string;
  createdAt: string;
  claimedAt: string | null;
  resolvedAt: string | null;
  resolvedByName: string | null;
  resolution: string | null;
  version: number;
}

export interface PhotoItem {
  id: string;
  catId: string | null;
  catName: string | null;
  ownerId: string;
  ownerName: string;
  caption: string | null;
  createdAt: string;
  width: number;
  height: number;
  likes: number;
  likedByMe: boolean;
  visibility: string;
  purpose: string;
}
