// Time helpers. Instants are stored in UTC; day boundaries and display use the neighbourhood's IANA zone.
export type LocalParts = { y: number; m: number; d: number; h: number; min: number; s: number; weekday: number };

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short",
    });
    fmtCache.set(tz, f);
  }
  return f;
}
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function localParts(instant: Date, tz: string): LocalParts {
  const p: Record<string, string> = {};
  for (const part of partsFmt(tz).formatToParts(instant)) p[part.type] = part.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second, weekday: WEEKDAYS.indexOf(p.weekday) };
}

function offsetMs(instant: Date, tz: string): number {
  const p = localParts(instant, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant at which the given wall-clock time occurs in `tz` (earlier instant on ambiguous times). */
export function zonedToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, min, 0);
  const first = guess - offsetMs(new Date(guess), tz);
  // Second pass corrects the estimate when the offset at `guess` differs from the offset at the answer (DST edges).
  return new Date(guess - offsetMs(new Date(first), tz));
}

/** Start of the local calendar day containing `now`. */
export function startOfLocalDay(now: Date, tz: string): Date {
  const p = localParts(now, tz);
  return zonedToUtc(p.y, p.m, p.d, 0, 0, tz);
}

export function localDateKey(instant: Date, tz: string): string {
  const p = localParts(instant, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Value for <input type="datetime-local"> in the neighbourhood's zone. */
export function toLocalInput(instant: Date, tz: string): string {
  const p = localParts(instant, tz);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${z(p.m)}-${z(p.d)}T${z(p.h)}:${z(p.min)}`;
}

export function fromLocalInput(value: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const d = zonedToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], tz);
  return Number.isNaN(d.getTime()) ? null : d;
}

function clock(p: LocalParts): string {
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${h12}:${String(p.min).padStart(2, "0")} ${p.h < 12 ? "am" : "pm"}`;
}

function dayDiff(a: Date, b: Date, tz: string): number {
  return Math.round((startOfLocalDay(b, tz).getTime() - startOfLocalDay(a, tz).getTime()) / 86_400_000);
}

/** "Today 8:12 am" · "Yesterday 6:30 pm" · "Mon 21 Dec, 7:00 am" — always in the neighbourhood's zone. */
export function formatWhen(instant: Date, now: Date, tz: string): string {
  const p = localParts(instant, tz);
  const diff = dayDiff(instant, now, tz);
  if (diff === 0) return `Today ${clock(p)}`;
  if (diff === 1) return `Yesterday ${clock(p)}`;
  const base = `${WEEKDAYS[p.weekday]} ${p.d} ${MONTHS[p.m - 1]}`;
  return p.y === localParts(now, tz).y ? `${base}, ${clock(p)}` : `${base} ${p.y}, ${clock(p)}`;
}

/** "today, 8:12 am" · "yesterday, 6:30 pm" · "4 days ago" · "21 Dec" — the tail of a "Last seen …" line. An old record stays visibly old. */
export function formatSince(instant: Date, now: Date, tz: string): string {
  const p = localParts(instant, tz);
  const diff = dayDiff(instant, now, tz);
  if (diff <= 0) return `today, ${clock(p)}`;
  if (diff === 1) return `yesterday, ${clock(p)}`;
  if (diff < 14) return `${Math.max(2, Math.floor((now.getTime() - instant.getTime()) / 86_400_000))} days ago`;
  return p.y === localParts(now, tz).y ? `${p.d} ${MONTHS[p.m - 1]}` : `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
}

/** "just now" · "12 min ago" · "3 h ago" · "4 days ago" */
export function formatAgo(instant: Date, now: Date): string {
  const mins = Math.max(0, Math.floor((now.getTime() - instant.getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function formatDate(instant: Date, tz: string): string {
  const p = localParts(instant, tz);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
}
