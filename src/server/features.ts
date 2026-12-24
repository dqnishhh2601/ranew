// What this installation actually has switched on. "How Ranew helps" and the release checklist read from here,
// so the app never describes a feature that is off.
import { aiEnabled, writingHelpEnabled } from "./ai/worker";
import { demoEnabled } from "./auth";

export interface Features {
  /** Photo → possible matches (detector + embedding on Ranew's own server). */
  recognition: boolean;
  /** Voice note → text. */
  voice: boolean;
  /** Generative drafts: bio, caption ideas, calmer report wording. Off by default. */
  writingHelp: boolean;
  /** The Fieldbook and Yishun together. */
  fieldbook: boolean;
  guestDemo: boolean;
}

export function features(): Features {
  const ai = aiEnabled();
  return {
    recognition: ai,
    voice: ai,
    writingHelp: writingHelpEnabled(),
    fieldbook: process.env.FIELDBOOK !== "0",
    guestDemo: demoEnabled(),
  };
}

export interface HelpItem { title: string; text: string }

/** Plain statements of what the enabled features do, in the order a new caretaker meets them. Nothing here is aspirational. */
export function howRanewHelps(f: Features): HelpItem[] {
  const items: HelpItem[] = [
    { title: "One shared picture", text: "The map shows the broad area where each cat was last seen, and when it was last fed. Everyone in the neighbourhood sees the same record." },
    { title: "Fewer double feeds", text: "Before you log a feed, Ranew shows whether a neighbour fed that cat in the last three hours." },
    { title: "Plain prompts, not diagnoses", text: "\u201cNeeds help\u201d comes from fixed rules: a check someone asked for, no sighting in 72 hours, or no feed logged by midday. A missing log does not mean a cat went hungry." },
    { title: "Exact spots stay private", text: "The map uses approximate areas only. Where a cat sleeps or is fed is shown to verified caretakers, never on the map." },
  ];
  if (f.recognition) items.push({ title: "Which cat is this?", text: "Identify compares your photo with the neighbourhood's reference photos on Ranew's own server. It is an experimental preview: in our test on cats it had never seen, it offered a match for about one in four photos of known cats, and wrongly offered one for about one in ten new cats. Finding the cat by name is the reliable way, and nothing is linked until you confirm." });
  if (f.voice) items.push({ title: "Log by voice", text: "A short voice note is turned into text on Ranew's server for you to check. The recording is not kept." });
  if (f.writingHelp) items.push({ title: "Writing help", text: "A small language model on Ranew's server can draft a bio, caption ideas or calmer report wording from facts already on record. You edit and approve everything." });
  if (f.fieldbook) items.push({ title: "A Fieldbook of cats you've met", text: "Each cat's card fills in as you see it and help in ways a neighbour has checked. No points, streaks or rankings, and ordinary feeding earns nothing, so there is no reason to overfeed." });
  items.push({
    title: "Checks before anything is shared",
    text: `Shared text is screened by fixed rules for phone numbers, addresses and unit numbers. Photos are re-encoded with location data removed${f.recognition ? ", and a photo in which a person is detected is not shared" : ""}. These are simple checks, not judgement: a moderator decides anything that is flagged.`,
  });
  items.push({ title: "Private reports", text: "A concern goes only to this neighbourhood's moderators. Ranew is not an emergency or veterinary service." });
  return items;
}
