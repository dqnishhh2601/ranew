import { AppError } from "@/lib/errors";
import type { PhotoItem } from "@/lib/types";
import type { Tx } from "../db";
import type { Focal } from "../images";

type Row = {
  id: string; cat_id: string | null; cat_name: string | null; owner_id: string; owner_name: string | null; caption: string | null;
  created_at: Date; width: number; height: number; visibility: string; purpose: string; likes: number; liked_by_me: boolean;
};

const SELECT = `
  select p.id, p.cat_id, c.name as cat_name, p.owner_id, pr.display_name as owner_name, p.caption, p.created_at, p.width, p.height,
         p.visibility, p.purpose,
         (select count(*) from public.photo_likes l where l.photo_id = p.id)::int as likes,
         exists (select 1 from public.photo_likes l where l.photo_id = p.id and l.user_id = app.uid()) as liked_by_me
    from public.photos p
    left join public.cats c on c.id = p.cat_id
    left join public.profiles pr on pr.user_id = p.owner_id`;

const toItem = (r: Row): PhotoItem => ({
  id: r.id, catId: r.cat_id, catName: r.cat_name, ownerId: r.owner_id, ownerName: r.owner_name ?? "A neighbour", caption: r.caption,
  createdAt: r.created_at.toISOString(), width: r.width, height: r.height, likes: r.likes, likedByMe: r.liked_by_me,
  visibility: r.visibility, purpose: r.purpose,
});

/** Neighbourhood feed: only photos explicitly shared to the feed. Matching uploads and report evidence can never appear. */
export async function photoFeed(tx: Tx, limit = 30, before?: Date): Promise<PhotoItem[]> {
  const rows = await tx.rows<Row>(
    `${SELECT} where p.visibility = 'neighbourhood' and p.purpose = 'feed' and p.neighbourhood_id = app.nid()
        and ($2::timestamptz is null or p.created_at < $2)
      order by p.created_at desc limit $1`,
    [limit, before ?? null],
  );
  return rows.map(toItem);
}

export async function catGallery(tx: Tx, catId: string, limit = 24): Promise<PhotoItem[]> {
  const rows = await tx.rows<Row>(
    `${SELECT} where p.cat_id = $1 and p.visibility = 'neighbourhood' and p.purpose in ('gallery', 'feed') order by p.created_at desc limit $2`,
    [catId, limit],
  );
  return rows.map(toItem);
}

export async function getPhoto(tx: Tx, id: string): Promise<PhotoItem | null> {
  const r = await tx.one<Row>(`${SELECT} where p.id = $1 and p.visibility <> 'removed'`, [id]);
  return r ? toItem(r) : null;
}

export interface NewPhoto {
  id: string;
  catId: string | null;
  purpose: "identify" | "gallery" | "feed";
  visibility: "private" | "neighbourhood" | "held";
  isReference: boolean;
  objectKey: string;
  thumbKey: string;
  mediumKey?: string | null;
  focal?: Focal | null;
  width: number;
  height: number;
  bytes: number;
  caption?: string | null;
  captionSource?: "manual" | "ai" | "ai_edited" | null;
  reviewedByOwner: boolean;
  expiresAt?: Date | null;
}

export type StoredKeys = { object_key: string; thumb_key: string; medium_key: string | null };
/** Every stored object behind a photo row, so removal deletes all derivatives. */
export const storedKeys = (r: StoredKeys): string[] => [r.object_key, r.thumb_key, ...(r.medium_key ? [r.medium_key] : [])];

export async function createPhoto(tx: Tx, p: NewPhoto): Promise<void> {
  await tx.exec(
    `insert into public.photos (id, neighbourhood_id, owner_id, cat_id, purpose, visibility, is_reference, object_key, thumb_key,
                                width, height, bytes, caption, caption_source, reviewed_by_owner, expires_at, medium_key, focal)
     values ($1, app.nid(), app.uid(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [p.id, p.catId, p.purpose, p.visibility, p.isReference, p.objectKey, p.thumbKey, p.width, p.height, p.bytes,
     p.caption?.trim() || null, p.caption?.trim() ? p.captionSource ?? "manual" : null, p.reviewedByOwner, p.expiresAt ?? null,
     p.mediumKey ?? null, p.focal ? JSON.stringify(p.focal) : null],
  );
}

export async function setLike(tx: Tx, photoId: string, liked: boolean): Promise<{ likes: number; likedByMe: boolean }> {
  if (liked) {
    await tx.exec("insert into public.photo_likes (photo_id, user_id) values ($1, app.uid()) on conflict do nothing", [photoId]);
  } else {
    await tx.exec("delete from public.photo_likes where photo_id = $1 and user_id = app.uid()", [photoId]);
  }
  const r = await tx.one<{ likes: number; mine: boolean }>(
    `select (select count(*) from public.photo_likes where photo_id = $1)::int as likes,
            exists (select 1 from public.photo_likes where photo_id = $1 and user_id = app.uid()) as mine`,
    [photoId],
  );
  return { likes: r!.likes, likedByMe: r!.mine };
}

/** Owner removal. Returns storage keys so the caller can delete the objects straight away. */
export async function removeOwnPhoto(tx: Tx, photoId: string): Promise<string[]> {
  const row = await tx.one<StoredKeys>(
    "update public.photos set visibility = 'removed' where id = $1 and owner_id = app.uid() and visibility <> 'removed' returning object_key, thumb_key, medium_key",
    [photoId],
  );
  if (!row) throw new AppError("not_found", "That photo isn't yours to remove, or it is already gone.");
  return storedKeys(row);
}

export async function flagPhoto(tx: Tx, photoId: string, reason: string): Promise<void> {
  await tx.exec("select api.flag_photo($1, $2)", [photoId, reason]);
}

export async function heldPhotos(tx: Tx): Promise<(PhotoItem & { flags: { reason: string; by: string }[] })[]> {
  const rows = await tx.rows<Row>(`${SELECT} where p.visibility = 'held' and p.neighbourhood_id = app.nid() order by p.created_at desc`);
  const out = [];
  for (const r of rows) {
    const flags = await tx.rows<{ reason: string; by: string }>(
      `select f.reason, coalesce(pr.display_name, 'A neighbour') as by from public.photo_flags f
         left join public.profiles pr on pr.user_id = f.flagged_by where f.photo_id = $1 and f.resolved_at is null`,
      [r.id],
    );
    out.push({ ...toItem(r), flags });
  }
  return out;
}

export async function moderatePhoto(tx: Tx, photoId: string, action: "restore" | "remove", reason: string): Promise<string[]> {
  const keys = action === "remove"
    ? await tx.one<StoredKeys>("select object_key, thumb_key, medium_key from public.photos where id = $1", [photoId])
    : null;
  await tx.exec("select api.moderate_photo($1, $2, $3)", [photoId, action, reason]);
  return keys ? storedKeys(keys) : [];
}
