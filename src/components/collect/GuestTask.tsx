"use client";
// "Help this cat" for a guest: one fictional judgement task, answered from this page. The player reads the evidence,
// chooses, and gets told why. A right answer is then "reviewed" by a simulated moderator, which the screen says in
// those words, and only after that does the card show its new artwork. Whether an answer is right, and what stage the
// card is at, both come from the server; nothing here can grant either.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, ShieldCheck } from "lucide-react";
import { guestNextDayAction, guestTaskAnswerAction } from "@/app/actions/guestGame";
import { Button, LinkButton, Notice, cx } from "@/components/ui";
import { chapterName, type BaseMark } from "@/lib/fieldbook";
import { GUEST_TASK_KIND_LABEL, GUEST_TASK_UNAVAILABLE_LINE, storyDayLabel, type GuestTaskResult, type GuestTaskUnavailable, type GuestTaskView } from "@/lib/guestGame";
import { CollectCard, type CollectCardView } from "./CollectCard";
import { FictionTag, StepBar } from "./bits";
import { Reveal } from "./Reveal";

type Phase = "task" | "review" | "reveal";

const STAGE_LINE: Record<string, (name: string) => string> = {
  helping: (n) => `${n}'s card has grown. One piece of help, checked by a simulated moderator.`,
  friend: (n) => `${n}'s card is complete: help on three different story days.`,
};

export function GuestTask({ task: offered, unavailable, day, canAdvance, card, base, back }: {
  /** The task that can be answered now, or null when there is none (see `unavailable`). */
  task: GuestTaskView | null;
  unavailable: GuestTaskUnavailable | null;
  day: number;
  canAdvance: boolean;
  card: CollectCardView;
  base: BaseMark;
  back: { href: string; label: string };
}) {
  const router = useRouter();
  // The task being worked on is held here from the moment it is answered: the server re-renders this page after an
  // answer (the task is then "done for today"), and the review and the reveal must stay on screen through that.
  const [choice, setChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState<{ optionId: string; feedback: string } | null>(null);
  const [held, setHeld] = useState<GuestTaskView | null>(offered);
  const [result, setResult] = useState<GuestTaskResult | null>(null);
  const [phase, setPhase] = useState<Phase>("task");
  // After "go to the next story day" the page is asked for again; until it arrives with that day, show nothing stale.
  const [awaitDay, setAwaitDay] = useState<number | null>(null);
  const moving = awaitDay !== null && day < awaitDay;
  const task = phase === "task" ? offered : held;
  // A different task has arrived: start it clean.
  const [seenKey, setSeenKey] = useState<string | null>(offered?.key ?? null);
  if (phase === "task" && (offered?.key ?? null) !== seenKey) {
    setSeenKey(offered?.key ?? null);
    setChoice(null); setWrong(null); setError(null);
  }
  const focus = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (phase !== "task") (document.getElementById(phase === "review" ? "review-title" : "reveal-title") as HTMLElement | null)?.focus();
  }, [phase]);
  useEffect(() => { if (wrong) feedback.current?.focus(); }, [wrong]);

  async function submit(form: HTMLFormElement) {
    if (busy || !task) return;
    // Read the form itself, so an option chosen before the page finished loading still counts.
    const picked = (new FormData(form).get("answer") as string | null) ?? choice;
    if (!picked) { setError("Choose one of the answers first."); return; }
    if (wrong?.optionId === picked) { setError("You have tried that one. Choose a different answer."); return; }
    setChoice(picked);
    setBusy(true); setError(null);
    const r = await guestTaskAnswerAction({ catId: card.id, key: task.key, optionId: picked });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    if (!r.data.correct) { setWrong({ optionId: picked, feedback: r.data.feedback }); return; }
    setHeld(task); setWrong(null); setResult(r.data); setPhase("review");
  }

  async function nextDay() {
    setBusy(true); setError(null);
    const r = await guestNextDayAction();
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setAwaitDay(r.data.day);
    setChoice(null); setWrong(null); setResult(null); setHeld(null); setPhase("task");
    router.refresh();
  }

  if (phase === "task" && moving) {
    return <p role="status" className="mx-auto max-w-md py-10 text-center text-lg" data-testid="moving-day">Moving to story day {awaitDay} (simulated)…</p>;
  }

  if (!task) {
    const reason = unavailable ?? "no_card";
    return (
      <div className="mx-auto max-w-md text-center" data-testid="task-unavailable" data-reason={reason}>
        <StepBar back={back} label={`Help ${card.name}`} />
        <p className="mt-3 text-lg">{GUEST_TASK_UNAVAILABLE_LINE[reason]}</p>
        {error ? <div className="mt-3"><Notice tone="warning">{error}</Notice></div> : null}
        <div className="mt-5 flex flex-col gap-3">
          {reason === "done_today" && canAdvance ? (
            <Button type="button" disabled={busy} onClick={() => void nextDay()} data-testid="next-day">{busy ? "Moving on…" : `Go to story day ${day + 1} (simulated)`}</Button>
          ) : null}
          {reason === "no_card" ? <LinkButton href={`/scan?meet=${card.id}`}>Meet {card.name}</LinkButton> : null}
          <LinkButton href={`/collection/${card.id}`} tone="secondary">Back to {card.name}&apos;s card</LinkButton>
        </div>
      </div>
    );
  }

  if (phase === "reveal" && result) {
    const stage = result.stage === "friend" ? "friend" : result.stage === "helping" ? "helping" : card.stage;
    const grew = stage !== card.stage;
    const done = stage === "friend";
    return (
      <Reveal card={{ ...card, stage }} base={base} quiet={grew ? undefined : { title: "Help recorded", done: Math.min(task.seq, 3), of: 3 }}
        line={grew ? (STAGE_LINE[stage]?.(card.name) ?? "") : `${card.name}'s card grows again after help on three different story days.`}>
        {error ? <Notice tone="warning">{error}</Notice> : null}
        <LinkButton href={`/collection/${card.id}`} data-testid="view-card">View card</LinkButton>
        {!done ? (
          <Button type="button" tone="secondary" disabled={busy} onClick={() => void nextDay()} data-testid="next-day">
            {busy ? "Moving on…" : `Go to story day ${task.storyDay + 1} (simulated)`}
          </Button>
        ) : null}
      </Reveal>
    );
  }

  if (phase === "review" && result?.review) {
    return (
      <section aria-labelledby="review-title" className="mx-auto max-w-md" data-testid="sim-review">
        <StepBar label={`Help ${card.name}`} />
        <h1 id="review-title" tabIndex={-1} className="text-center font-display text-[2rem] font-bold leading-tight outline-none">Checked</h1>
        <p className="mt-1 text-center"><FictionTag>Simulated review</FictionTag></p>
        <div className="mt-4 rounded-[1.5rem] border border-line bg-surface p-4">
          <p className="flex items-start gap-2 font-semibold"><CheckCircle2 className="mt-0.5 size-6 shrink-0 text-sage-600" aria-hidden="true" /><span>{result.feedback}</span></p>
          <div className="mt-4 border-t border-hairline pt-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted"><ShieldCheck className="size-5" aria-hidden="true" />{result.review.by}</p>
            <p className="mt-1" data-testid="sim-review-note">{result.review.note}</p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted">In a real neighbourhood a different person reviews each answer, and nothing changes until they have. Here that step is acted out so you can see what follows.</p>
        <div className="mt-5"><Button type="button" className="w-full" onClick={() => setPhase("reveal")} data-testid="see-change">See what changed</Button></div>
      </section>
    );
  }

  return (
    <form className="mx-auto max-w-md" onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget); }} data-testid="guest-task" data-seq={task.seq}>
      <StepBar back={back} label={`Help ${card.name}`} />
      <p className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold text-muted">
        <FictionTag />
        <span>{GUEST_TASK_KIND_LABEL[task.kind]} · task {task.seq} of 3</span>
        <span>{storyDayLabel(task.storyDay)}</span>
      </p>
      {/* what is at stake, shown with the card itself: which of the three tasks this is and what it does to the card */}
      <div className="mt-3 flex items-center gap-3.5 rounded-[1.5rem] border border-line bg-surface p-3" data-testid="task-stake">
        <div className="w-[4.5rem] shrink-0"><CollectCard as="div" card={card} /></div>
        <div className="min-w-0 flex-1">
          <ol className="flex gap-1.5" aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <li key={n} className={cx("h-2.5 flex-1 rounded-full", n < task.seq ? "bg-gold" : n === task.seq ? "bg-tangerine" : "bg-cream-300")} />
            ))}
          </ol>
          <p className="mt-2 font-display text-lg font-semibold leading-tight">
            {task.seq === 1 ? `Answer well and ${card.name}'s card becomes a ${chapterName("helping", base)} card.`
              : task.seq === 2 ? `Two of three. ${card.name}'s card is finished on the third.`
              : `Answer well and ${card.name}'s card becomes a ${chapterName("friend", base)} card.`}
          </p>
        </div>
      </div>
      <h1 ref={focus} className="mt-4 text-center font-display text-[1.75rem] font-bold leading-tight [overflow-wrap:anywhere]">{task.title}</h1>
      <p className="mt-2">{task.intro}</p>

      <ul className="mt-4 space-y-2" aria-label="What you have to go on">
        {task.evidence.map((e, i) => (
          <li key={i} className="rounded-2xl border border-hairline bg-surface p-3">
            <p className="text-sm font-semibold text-terracotta">{e.label}</p>
            <p className="mt-0.5 [overflow-wrap:anywhere]">{e.text}</p>
            <p className="mt-1 text-sm text-muted">{e.who}</p>
          </li>
        ))}
      </ul>

      <fieldset className="mt-5">
        <legend className="font-display text-xl font-semibold">{task.question}</legend>
        <div className="mt-2 space-y-2">
          {task.options.map((o) => {
            const tried = wrong?.optionId === o.id;
            return (
              <label key={o.id} className={cx("flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-3",
                choice === o.id ? "border-tangerine-bright bg-surface" : "border-line", tried && "opacity-80")}>
                <input type="radio" name="answer" value={o.id} checked={choice === o.id} onChange={() => { setChoice(o.id); setError(null); }} className="size-6 shrink-0 accent-[#f47a1f]" data-testid={`option-${o.id}`} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}{tried ? <span className="block text-sm text-muted">You tried this one.</span> : null}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {wrong ? (
        <div ref={feedback} tabIndex={-1} role="status" className="mt-4 flex items-start gap-2 rounded-2xl border border-line bg-surface p-3 outline-none" data-testid="task-feedback" data-option={wrong.optionId}>
          <CircleAlert className="mt-0.5 size-6 shrink-0 text-gold" aria-hidden="true" />
          <p><span className="font-semibold">Not that one. </span>{wrong.feedback} Nothing was earned or lost. Read the notes again and choose another.</p>
        </div>
      ) : null}
      {error ? <div className="mt-4" data-testid="task-error"><Notice tone="warning">{error}</Notice></div> : null}

      <div className="mt-5">
        <Button type="submit" className="w-full" disabled={busy} data-testid="task-submit">
          {busy ? "Checking…" : "Send my answer"}
        </Button>
      </div>
    </form>
  );
}

/** For a card that has been helped on this story day already: move the simulated story on. */
export function NextDayButton({ catId, day, className }: { catId: string; day: number; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={className}>
      {error ? <div className="mb-2"><Notice tone="warning">{error}</Notice></div> : null}
      <Button type="button" className="w-full" disabled={busy} data-testid="next-day"
        onClick={async () => {
          setBusy(true); setError(null);
          const r = await guestNextDayAction();
          setBusy(false);
          if (!r.ok) { setError(r.message); return; }
          router.push(`/collection/${catId}/help`);
        }}>
        {busy ? "Moving on…" : `Go to story day ${day + 1} (simulated)`}
      </Button>
    </div>
  );
}
