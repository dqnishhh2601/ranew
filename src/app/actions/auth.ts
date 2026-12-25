"use server";
import { redirect } from "next/navigation";
import { fail, type ActionResult } from "@/lib/errors";
import { demoSignIn, guestSignIn, requestRecovery, resetPassword, signIn, signOut, signUp } from "@/server/auth";
import { withUser } from "@/server/db";
import { clearSessionCookie, sessionToken, setSessionCookie, getViewer } from "@/web/session";

export type FormState = { error?: string; notice?: string; values?: Record<string, string> } | null;

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function signInAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = str(fd, "email");
  try {
    const s = await signIn(email, str(fd, "password"));
    await setSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    return { error: fail(e).message, values: { email } };
  }
  redirect("/");
}

export async function signUpAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = str(fd, "email"), name = str(fd, "name");
  try {
    const s = await signUp(email, str(fd, "password"), name);
    await setSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    return { error: fail(e).message, values: { email, name } };
  }
  redirect("/join");
}

export async function demoSignInAction(fd: FormData): Promise<void> {
  const old = await sessionToken();
  if (old) await signOut(old);
  const s = await demoSignIn(str(fd, "persona"));
  await setSessionCookie(s.token, s.expiresAt);
  redirect("/");
}

/** "Continue as guest": one tap, no form. Any earlier session on this device is ended first. */
export async function guestAction(): Promise<void> {
  // A returning guest carries on with the same private demo: their cards and story days are still there.
  const viewer = await getViewer();
  if (viewer?.isGuest && viewer.membership) redirect("/");
  const old = await sessionToken();
  if (old) await signOut(old);
  let failed = false;
  try {
    const s = await guestSignIn();
    await setSessionCookie(s.token, s.expiresAt);
  } catch {
    failed = true;
  }
  redirect(failed ? "/sign-in?guest=unavailable" : "/");
}

/** A guest who wants to do something real: end the guest session and go to the caretaker log-in. */
export async function leaveGuestAction(): Promise<void> {
  await signOut(await sessionToken());
  await clearSessionCookie();
  redirect("/sign-in?login=1");
}

export async function signOutAction(): Promise<void> {
  await signOut(await sessionToken());
  await clearSessionCookie();
  redirect("/sign-in?signed_out=1");
}

export async function recoverAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requestRecovery(str(fd, "email")).catch(() => {});
  // Same answer whether or not the account exists.
  return { notice: "If that email has an account, a reset link is on its way. It works once and expires in 30 minutes." };
}

export async function resetAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    await resetPassword(str(fd, "token"), str(fd, "password"));
  } catch (e) {
    return { error: fail(e).message };
  }
  redirect("/sign-in?reset=1");
}

export async function joinAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const code = str(fd, "code");
  try {
    const token = await sessionToken();
    await withUser(token, async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('join', 10, 600) as ok");
      if (!ok?.ok) throw Object.assign(new Error("slow"), { code: "RN429", message: "Too many attempts. Try again in a few minutes." });
      await tx.exec("select api.join_with_invite($1)", [code]);
    });
  } catch (e) {
    return { error: fail(e).message, values: { code } };
  }
  redirect("/");
}

export async function pingAction(): Promise<ActionResult> {
  return { ok: true, data: undefined };
}
