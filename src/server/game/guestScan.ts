// Guest "Scan a photo": the switch and the limits around a guest's own upload.
//
// A guest's photo is compared with the fictional demo gallery only (the database scopes matching to the caller's
// neighbourhood, which for a guest is always the demo), and nothing about it is kept: no photo row, no stored
// object, no embedding. What is recorded is a timestamp against the guest (for the limits below) and the usual
// content-free outcome line (task, model name, milliseconds, ok or not).
//
// Capacity: guests share a small part of the matcher. One guest gets a few scans per ten minutes and per day;
// all guests together get a fixed number per minute and a fixed number in flight at once. Over any of those a
// guest is told to try a sample or pick from the list. Members are never counted against these, so a busy demo
// cannot crowd them out.
import { aiEnabled } from "../ai/worker";
import { demoEnabled } from "../auth";
import type { Tx } from "../db";

/** GUEST_SCAN=0 turns guest uploads off. Samples and picking a cat from the list keep working. */
export function guestScanEnabled(): boolean {
  return demoEnabled() && process.env.GUEST_SCAN !== "0";
}

/** For screens: whether to offer "Scan a photo" to a guest, and if not, why. */
export function guestScanStatus(): { upload: boolean; reason: "on" | "guest_scan_off" | "recognition_off" } {
  if (!guestScanEnabled()) return { upload: false, reason: "guest_scan_off" };
  if (!aiEnabled()) return { upload: false, reason: "recognition_off" };
  return { upload: true, reason: "on" };
}

function int(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  const n = raw == null || raw === "" ? fallback : Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}

export interface GuestScanLimits { per10min: number; perDay: number; sharedPerMin: number; concurrency: number }

export function guestScanLimits(): GuestScanLimits {
  return {
    per10min: int("GUEST_SCAN_PER_10MIN", 6, 0, 60),
    perDay: int("GUEST_SCAN_PER_DAY", 30, 0, 500),
    sharedPerMin: int("GUEST_SCAN_SHARED_PER_MIN", 20, 0, 600),
    concurrency: int("GUEST_SCAN_CONCURRENCY", 1, 1, 8),
  };
}

export type GuestScanRefusal = "guest_scan_off" | "guest_scan_rate" | "guest_scan_busy";

export const GUEST_SCAN_REFUSAL: Record<GuestScanRefusal, { status: number; code: "forbidden" | "rate_limited" | "unavailable"; message: string }> = {
  guest_scan_off: { status: 403, code: "forbidden", message: "Scanning your own photo is switched off for guests here. Try a sample, or pick a cat from the list." },
  guest_scan_rate: { status: 429, code: "rate_limited", message: "That's the limit for guest scans for now. Try a sample, or pick a cat from the list." },
  guest_scan_busy: { status: 503, code: "unavailable", message: "The matcher is busy right now. Try a sample, or pick a cat from the list." },
};

// Guest scans in flight on this server. Taken before any of the upload is read, so the memory guests can hold at
// once is bounded by `concurrency` uploads of at most 8 MB each.
const g = globalThis as unknown as { __ranewGuestScans?: { active: number } };
const slots = (g.__ranewGuestScans ??= { active: 0 });

/** Returns a release function, or null when every guest slot is in use. Release is safe to call more than once. */
export function tryAcquireGuestScan(): (() => void) | null {
  if (slots.active >= guestScanLimits().concurrency) return null;
  slots.active++;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      slots.active = Math.max(0, slots.active - 1);
    }
  };
}

/** Per-guest and shared limits, checked and counted in the database. Call as the guest, before reading the upload. */
export async function admitGuestScan(tx: Tx): Promise<"ok" | GuestScanRefusal> {
  const l = guestScanLimits();
  const r = await tx.one<{ a: "ok" | "rate" | "busy" }>("select api.guest_scan_admit($1, 600, $2, $3, 60) as a", [l.per10min, l.perDay, l.sharedPerMin]);
  return r?.a === "ok" ? "ok" : r?.a === "rate" ? "guest_scan_rate" : "guest_scan_busy";
}
