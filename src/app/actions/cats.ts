"use server";
import { z } from "zod";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { createCat, setCatLocation, updateCat, type CatInput } from "@/server/domain/cats";
import { asUser } from "@/web/session";

const text = (max: number) => z.string().trim().max(max);
const catSchema = z.object({
  name: text(40).min(1),
  aliases: z.array(text(40).min(1)).max(12),
  zoneId: z.uuid().nullable(),
  coat: text(60).nullable(),
  markings: text(200).nullable(),
  ageEstimateYears: z.number().min(0).max(30).nullable(),
  sterilised: z.enum(["yes", "no", "unknown"]),
  personalityFacts: z.array(text(80).min(1)).max(12),
});
export type CatFormInput = z.input<typeof catSchema>;

function clean(input: unknown): CatInput {
  const r = catSchema.safeParse(input);
  if (!r.success) throw new AppError("invalid", "Check the details: a name is required and each field has a length limit.");
  return { ...r.data, coat: r.data.coat || null, markings: r.data.markings || null };
}

export async function createCatAction(input: CatFormInput): Promise<ActionResult<{ id: string }>> {
  try {
    const cat = clean(input);
    const id = await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('create_cat', 15, 3600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "You've added a lot of cats this hour. Try again later.");
      return createCat(tx, cat);
    });
    return { ok: true, data: { id } };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCatAction(id: string, version: number, input: CatFormInput): Promise<ActionResult> {
  try {
    const cat = clean(input);
    await asUser((tx) => updateCat(tx, id, cat, version));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function setCatLocationAction(catId: string, description: string): Promise<ActionResult> {
  try {
    const d = description.trim();
    if (d.length < 1 || d.length > 300) throw new AppError("invalid", "Describe the spot in up to 300 characters.");
    await asUser((tx) => setCatLocation(tx, catId, d));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}
