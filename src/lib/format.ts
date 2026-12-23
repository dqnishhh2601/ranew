import { DETAIL_LABEL, type CareLogItem, type Unit } from "./types";

const FRACTIONS: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾" };
const PLURAL: Record<Unit, string> = { can: "cans", pouch: "pouches", cup: "cups", scoop: "scoops", bowl: "bowls", g: "g", ml: "ml" };

export function amountText(amount: number | null, unit: Unit | null): string | null {
  if (amount == null || unit == null) return null;
  const whole = Math.floor(amount);
  const frac = FRACTIONS[String(Math.round((amount - whole) * 100) / 100)];
  const num = frac ? `${whole || ""}${frac}` : String(amount);
  if (unit === "g" || unit === "ml") return `${num} ${unit}`;
  return `${num} ${amount > 1 ? PLURAL[unit] : unit}`;
}

/** "Ben fed Mochi" · "Chitra left food for Oreo" · "Aisha saw Kaya" */
export function activityLine(l: Pick<CareLogItem, "authorName" | "catName" | "eventType" | "directlySeen">): string {
  switch (l.eventType) {
    case "fed":
      return l.directlySeen ? `${l.authorName} fed ${l.catName}` : `${l.authorName} left food for ${l.catName}`;
    case "water":
      return `${l.authorName} gave ${l.catName} water`;
    case "groomed":
      return `${l.authorName} groomed ${l.catName}`;
    case "seen":
      return `${l.authorName} saw ${l.catName}`;
    case "vet":
      return `${l.authorName} logged a vet visit for ${l.catName}`;
  }
}

export function activityDetail(l: Pick<CareLogItem, "amount" | "unit" | "detail" | "eventType" | "directlySeen" | "catName">): string | null {
  const parts = [amountText(l.amount, l.unit), l.detail ? DETAIL_LABEL[l.detail] ?? l.detail : null];
  if (!l.directlySeen && l.eventType !== "seen") parts.push(`did not see ${l.catName}`);
  const out = parts.filter(Boolean).join(" · ");
  return out || null;
}

export function ageText(years: number | null, asOf: string | null): string {
  if (years == null) return "Age unknown";
  const y = years < 1 ? `${Math.round(years * 12)} months` : `${Number.isInteger(years) ? years : years.toFixed(1)} year${years === 1 ? "" : "s"}`;
  return `About ${y}${asOf ? ` (estimated ${asOf.slice(0, 7)})` : ""}`;
}
