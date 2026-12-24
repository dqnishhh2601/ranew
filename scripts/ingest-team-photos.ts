// Turns the team's supplied photographs into repository-safe masters.
//   npm run photos:ingest            process originals found in .data/team-originals (matched by content hash)
//   npm run photos:ingest -- --adopt record the hashes of the originals currently in that folder (first run only)
//   npm run photos:ingest -- --check verify the committed masters exist and carry no metadata
// Originals never enter version control. Masters are cropped, have identifying details painted out and are
// re-encoded so no EXIF/GPS/XMP survives. When an original is missing the committed master is kept as-is.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const DIR = path.join(ROOT, "assets", "team");
const MANIFEST = path.join(DIR, "manifest.json");

type Box = { left: number; top: number; width: number; height: number };
type Patch = { what: string; cx: number; cy: number; rx: number; ry: number; clone_dx: number; clone_dy: number };
type Item = {
  id: string; content: string; sha256: string; demo_cat?: string; master?: Box; obscure?: Patch[]; hero?: Box; heroTall?: Box;
  focal?: { avatar: { x: number; y: number; size: number }; card: { x: number; y: number } }; use?: string; review?: string;
};
type Manifest = { note: string; rights: string; originals_dir: string; items: Item[] };

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Paints an elliptical area over with a feathered copy of nearby pixels, so a tag is removed rather than blurred into a smudge. */
async function clonePatch(img: Buffer, p: Patch): Promise<Buffer> {
  const w = p.rx * 2, h = p.ry * 2;
  const left = Math.round(p.cx - p.rx), top = Math.round(p.cy - p.ry);
  const source = await sharp(img).extract({ left: left + p.clone_dx, top: top + p.clone_dy, width: w, height: h }).blur(1.2).png().toBuffer();
  const mask = await sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><ellipse cx="${p.rx}" cy="${p.ry}" rx="${p.rx - 6}" ry="${p.ry - 6}" fill="#fff"/></svg>`),
  ).blur(4).png().toBuffer();
  const patch = await sharp(source).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  return sharp(img).composite([{ input: patch, left, top }]).png().toBuffer();
}

async function main() {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Manifest;
  const mode = process.argv.includes("--adopt") ? "adopt" : process.argv.includes("--check") ? "check" : "ingest";
  const origDir = path.join(ROOT, manifest.originals_dir);
  const originals = new Map<string, Buffer>();
  if (existsSync(origDir)) {
    for (const f of readdirSync(origDir)) {
      const b = readFileSync(path.join(origDir, f));
      originals.set(sha(b), b);
    }
  }

  if (mode === "check") {
    let bad = 0;
    for (const it of manifest.items.filter((i) => i.master)) {
      const file = path.join(DIR, `${it.id}.jpg`);
      if (!existsSync(file)) { console.error(`missing master: assets/team/${it.id}.jpg`); bad++; continue; }
      const m = await sharp(file).metadata();
      if (m.exif || m.xmp || m.iptc) { console.error(`metadata left in assets/team/${it.id}.jpg`); bad++; }
      else console.log(`ok  assets/team/${it.id}.jpg  ${m.width}x${m.height}  no EXIF/XMP/IPTC`);
    }
    // the welcome pictures are public files: they must exist and carry no metadata either
    const entry = path.join(ROOT, "public", "entry");
    const heroes = existsSync(entry) ? readdirSync(entry).filter((f) => /\.(jpg|webp)$/.test(f)).sort() : [];
    if (heroes.length < 8) { console.error(`expected 8 welcome pictures in public/entry, found ${heroes.length}`); bad++; }
    for (const f of heroes) {
      const m = await sharp(path.join(entry, f)).metadata();
      if (m.exif || m.xmp || m.iptc) { console.error(`metadata left in public/entry/${f}`); bad++; }
      else console.log(`ok  public/entry/${f}  ${m.width}x${m.height}  no EXIF/XMP/IPTC`);
    }
    process.exit(bad ? 1 : 0);
  }

  if (mode === "adopt") {
    // First run: the operator has looked at each file and placed them as a, b, c, d in the order of the manifest.
    const files = existsSync(origDir) ? readdirSync(origDir).sort() : [];
    if (files.length !== manifest.items.length) throw new Error(`expected ${manifest.items.length} originals in ${manifest.originals_dir}, found ${files.length}`);
    manifest.items.forEach((it, i) => (it.sha256 = sha(readFileSync(path.join(origDir, files[i])))));
    writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
    console.log("recorded content hashes for", manifest.items.map((i) => i.id).join(", "));
    return;
  }

  mkdirSync(path.join(ROOT, "public", "entry"), { recursive: true });
  const missing: string[] = [];
  for (const it of manifest.items) {
    const original = originals.get(it.sha256);
    if (!original) {
      const kept = it.master && existsSync(path.join(DIR, `${it.id}.jpg`));
      missing.push(`${it.id}: original not found${kept ? " (committed master kept)" : it.master ? " (NO master either — the illustrated fallback is used)" : ""}`);
      continue;
    }
    if (!it.master) continue; // layout reference: nothing is stored
    // rotate() applies any EXIF orientation; nothing from the input's metadata is written back out
    let work: Buffer = await sharp(original, { failOn: "error" }).rotate().png().toBuffer();
    for (const p of it.obscure ?? []) work = await clonePatch(work, p);
    await sharp(work).extract(it.master).jpeg({ quality: 90, mozjpeg: true }).toFile(path.join(DIR, `${it.id}.jpg`));
    console.log(`wrote assets/team/${it.id}.jpg (${it.master.width}x${it.master.height})`);
    if (it.hero) {
      for (const w of [828, 1500]) {
        await sharp(work).extract(it.hero).resize({ width: w, withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true })
          .toFile(path.join(ROOT, "public", "entry", `hero-${w}.jpg`));
        await sharp(work).extract(it.hero).resize({ width: w, withoutEnlargement: true }).webp({ quality: 78 })
          .toFile(path.join(ROOT, "public", "entry", `hero-${w}.webp`));
      }
      console.log("wrote public/entry/hero-{828,1500}.{jpg,webp}");
    }
    if (it.heroTall) {
      // the same photo cut taller, for phones held upright: the welcome picture fills the space above the buttons
      for (const w of [640, 1080]) {
        await sharp(work).extract(it.heroTall).resize({ width: w, withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true })
          .toFile(path.join(ROOT, "public", "entry", `hero-tall-${w}.jpg`));
        await sharp(work).extract(it.heroTall).resize({ width: w, withoutEnlargement: true }).webp({ quality: 78 })
          .toFile(path.join(ROOT, "public", "entry", `hero-tall-${w}.webp`));
      }
      console.log("wrote public/entry/hero-tall-{640,1080}.{jpg,webp}");
    }
  }
  if (missing.length) console.log("not processed:\n  " + missing.join("\n  "));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
