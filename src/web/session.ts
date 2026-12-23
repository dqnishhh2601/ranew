// Request-scoped identity for pages and actions. Every content route calls requireMember().
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withUser, type Tx } from "@/server/db";
import { AppError } from "@/lib/errors";

export const SESSION_COOKIE = "ranew_session";

export type Viewer = {
  userId: string;
  displayName: string;
  membership: null | {
    id: string;
    neighbourhoodId: string;
    neighbourhoodName: string;
    timeZone: string;
    notSeenHours: number;
    isDemo: boolean;
    role: "member" | "moderator";
    verification: "unverified" | "pending" | "verified" | "rejected" | "revoked";
  };
};
export type Member = Viewer & { membership: NonNullable<Viewer["membership"]> };

export async function sessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "1",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function loadViewer(tx: Tx): Promise<Viewer | null> {
  const r = await tx.one<{
    user_id: string | null; display_name: string | null; membership_id: string | null; role: "member" | "moderator" | null;
    verification: Member["membership"]["verification"] | null; nid: string | null; name: string | null; time_zone: string | null;
    not_seen_hours: number | null; is_demo: boolean | null;
  }>(
    `select u.id as user_id, p.display_name, m.id as membership_id, m.role, m.verification,
            n.id as nid, n.name, n.time_zone, n.not_seen_hours, n.is_demo
       from (select app.uid() as id) u
       left join public.profiles p on p.user_id = u.id
       left join public.memberships m on m.user_id = u.id and m.status = 'active'
       left join public.neighbourhoods n on n.id = m.neighbourhood_id`,
  );
  if (!r?.user_id) return null;
  return {
    userId: r.user_id,
    displayName: r.display_name ?? "Neighbour",
    membership: r.membership_id
      ? {
          id: r.membership_id, neighbourhoodId: r.nid!, neighbourhoodName: r.name!, timeZone: r.time_zone!,
          notSeenHours: r.not_seen_hours!, isDemo: !!r.is_demo, role: r.role!, verification: r.verification!,
        }
      : null,
  };
}

/** Viewer for this request (one query, memoised per request — never cached across users). */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const token = await sessionToken();
  if (!token) return null;
  return withUser(token, loadViewer);
});

export async function requireViewer(): Promise<Viewer> {
  const v = await getViewer();
  if (!v) redirect((await sessionToken()) ? "/sign-in?expired=1" : "/sign-in");
  return v;
}

export async function requireMember(): Promise<Member> {
  const v = await requireViewer();
  if (!v.membership) redirect("/join");
  return v as Member;
}

export async function requireModerator(): Promise<Member> {
  const v = await requireMember();
  if (v.membership.role !== "moderator") redirect("/me?denied=moderation");
  return v;
}

/** For server actions: run as the signed-in user, turning a missing session into a typed error. */
export async function asUser<T>(fn: (tx: Tx, viewer: Member) => Promise<T>): Promise<T> {
  const token = await sessionToken();
  return withUser(token, async (tx) => {
    const viewer = await loadViewer(tx);
    if (!viewer) throw new AppError("auth", "Your session has ended. Sign in again — what you typed is still here.");
    if (!viewer.membership) throw new AppError("forbidden", "Join a neighbourhood first.");
    return fn(tx, viewer as Member);
  });
}
