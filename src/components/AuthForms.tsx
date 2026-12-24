"use client";
import Link from "next/link";
import { useActionState } from "react";
import { joinAction, recoverAction, resetAction, signInAction, signUpAction, type FormState } from "@/app/actions/auth";
import { Button, Field, Input, Notice } from "./ui";

function Feedback({ state }: { state: FormState }) {
  if (state?.error) return <Notice tone="error">{state.error}</Notice>;
  if (state?.notice) return <Notice tone="success">{state.notice}</Notice>;
  return null;
}

export function SignInForm() {
  const [state, action, pending] = useActionState(signInAction, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <Feedback state={state} />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" spellCheck={false} required defaultValue={state?.values?.email} />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Logging in…" : "Log in"}</Button>
      <p className="flex justify-between text-sm">
        <Link href="/sign-up" className="font-semibold text-ember-700 underline underline-offset-4">Create an account</Link>
        <Link href="/recover" className="font-semibold text-ember-700 underline underline-offset-4">Forgot password?</Link>
      </p>
    </form>
  );
}

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUpAction, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <Feedback state={state} />
      <Field label="Display name" htmlFor="name" hint="What neighbours see next to your logs. A first name or nickname is enough — letters only.">
        <Input id="name" name="name" autoComplete="nickname" required maxLength={24} defaultValue={state?.values?.name} aria-describedby="name-hint" />
      </Field>
      <Field label="Email" htmlFor="email" hint="Only used to sign in and recover your account. Never shown to neighbours.">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state?.values?.email} aria-describedby="email-hint" />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 10 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} aria-describedby="password-hint" />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Creating…" : "Create account"}</Button>
      <p className="text-sm">Already have one? <Link href="/sign-in?login=1" className="font-semibold text-ember-700 underline underline-offset-4">Log in</Link></p>
    </form>
  );
}

export function RecoverForm() {
  const [state, action, pending] = useActionState(recoverAction, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <Feedback state={state} />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Sending…" : "Send reset link"}</Button>
      <p className="text-sm"><Link href="/sign-in?login=1" className="font-semibold text-ember-700 underline underline-offset-4">Back to log in</Link></p>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetAction, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <Feedback state={state} />
      <input type="hidden" name="token" value={token} />
      <Field label="New password" htmlFor="password" hint="At least 10 characters. You'll be signed out everywhere else.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} aria-describedby="password-hint" />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Saving…" : "Set new password"}</Button>
    </form>
  );
}

export function JoinForm({ demoCode }: { demoCode: string | null }) {
  const [state, action, pending] = useActionState(joinAction, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <Feedback state={state} />
      <Field label="Invite code" htmlFor="code" hint="Ask a neighbour who already uses Ranew, or your neighbourhood coordinator.">
        <Input id="code" name="code" autoCapitalize="characters" autoComplete="off" required defaultValue={state?.values?.code ?? ""} aria-describedby="code-hint" />
      </Field>
      {demoCode ? <p className="text-sm text-cocoa-700">Trying the demo? Use the code <code className="rounded bg-cream-200 px-1.5 py-0.5 font-semibold">{demoCode}</code> to join the fictional Yishun demo.</p> : null}
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Joining…" : "Join neighbourhood"}</Button>
    </form>
  );
}
