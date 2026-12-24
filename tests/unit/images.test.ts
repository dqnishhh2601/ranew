// Upload pipeline and private storage. The GPS fixture is a JPEG with a genuine EXIF GPS IFD and an XMP packet
// (scripts/make-gps-fixture.ts); metadata is checked with an independent reader (tests/exif.ts).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, sanitiseImage } from "@/server/images";
import { deleteObject, getObject, listObjects, newKey, putObject } from "@/server/storage";
import { scanJpeg } from "../exif";

const fixture = readFileSync("tests/fixtures/gps-tagged.jpg");
const NEEDLES = ["FixtureCam", "GPS-1", "Fixture Person", "xmpmeta", "GPSLatitude", "Exif\0\0"];
const contains = (buf: Buffer, s: string) => buf.includes(Buffer.from(s, "latin1"));

describe("image sanitising", () => {
  it("the fixture really carries GPS coordinates, camera details and XMP", async () => {
    const scan = scanJpeg(fixture);
    expect(scan).toMatchObject({ hasExif: true, hasGps: true, hasXmp: true, make: "FixtureCam" });
    expect(scan.lat).toBeCloseTo(1.2057, 3);
    expect(scan.lon).toBeCloseTo(103.9053, 3);
    const meta = await sharp(fixture).metadata();
    expect(meta.orientation).toBe(6);
  });

  it("re-encodes and strips EXIF, GPS and XMP from the full image and the thumbnail", async () => {
    const out = await sanitiseImage(fixture);
    for (const [label, buf] of [["full", out.full], ["thumb", out.thumb]] as const) {
      expect(scanJpeg(buf), label).toEqual({ hasExif: false, hasGps: false, lat: null, lon: null, hasXmp: false, make: null });
      const meta = await sharp(buf).metadata();
      expect(meta.exif, label).toBeUndefined();
      expect(meta.xmp, label).toBeUndefined();
      expect(meta.iptc, label).toBeUndefined();
      expect(meta.format, label).toBe("jpeg");
      for (const n of NEEDLES) expect(contains(buf, n), `${label} contains ${JSON.stringify(n)}`).toBe(false);
    }
    // orientation 6 is applied to the pixels (640×480 becomes 480×640) rather than left as a tag
    expect([out.width, out.height]).toEqual([480, 640]);
  });

  it("strips camera metadata from a real photograph too", async () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : /\.jpe?g$/i.test(n) ? [path.join(d, n)] : []));
    const real = existsSync("assets/cats") ? walk("assets/cats").find((f) => scanJpeg(readFileSync(f)).hasExif) : undefined;
    expect(real, "a demo photo that still has camera EXIF").toBeTruthy();
    const out = await sanitiseImage(readFileSync(real!));
    expect(scanJpeg(out.full).hasExif).toBe(false);
    expect(scanJpeg(out.thumb).hasExif).toBe(false);
    expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(1600);
  });

  it("accepts PNG and WebP by content and always returns JPEG", async () => {
    const png = await sharp({ create: { width: 200, height: 120, channels: 4, background: { r: 10, g: 200, b: 30, alpha: 0.5 } } }).png().toBuffer();
    const webp = await sharp({ create: { width: 200, height: 120, channels: 3, background: "#224466" } }).webp().toBuffer();
    for (const input of [png, webp]) expect((await sharp((await sanitiseImage(input)).full).metadata()).format).toBe("jpeg");
  });

  it("rejects what is not a usable photo: wrong type, disguised files, empty, tiny, oversized, animated", async () => {
    const frame = (c: string) => sharp({ create: { width: 100, height: 100, channels: 3, background: c } }).png().toBuffer();
    const animated = await sharp([await frame("#fff"), await frame("#000")], { join: { animated: true } }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    const bad: [string, Buffer][] = [
      ["empty", Buffer.alloc(0)],
      ["text", Buffer.from("just some words, not an image")],
      ["html pretending to be a jpeg", Buffer.from("\xff\xd8\xff<script>alert(1)</script>", "latin1")],
      ["svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><script>alert(1)</script></svg>')],
      ["gif", await sharp({ create: { width: 100, height: 100, channels: 3, background: "#fff" } }).gif().toBuffer()],
      ["tiff", await sharp({ create: { width: 100, height: 100, channels: 3, background: "#fff" } }).tiff().toBuffer()],
      ["tiny", await sharp({ create: { width: 20, height: 20, channels: 3, background: "#fff" } }).jpeg().toBuffer()],
      ["truncated", fixture.subarray(0, 900)],
      ["over the size limit", Buffer.concat([fixture, Buffer.alloc(MAX_UPLOAD_BYTES)])],
      ["animated webp", animated],
    ];
    for (const [label, input] of bad) await expect(sanitiseImage(input), label).rejects.toMatchObject({ code: "invalid" });
  });

  it("refuses a decompression bomb by pixel count rather than by file size", async () => {
    const bomb = await sharp({ create: { width: 9000, height: 9000, channels: 3, background: "#000" } }).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.length).toBeLessThan(MAX_UPLOAD_BYTES); // small file, 81 megapixels
    await expect(sanitiseImage(bomb)).rejects.toMatchObject({ code: "invalid" });
  }, 60_000);
});

describe("private storage", () => {
  it("keys are opaque and random; objects round-trip and delete", async () => {
    const key = newKey("p");
    expect(key).toMatch(/^p\/[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/);
    expect(newKey("p")).not.toBe(key);
    await putObject(key, Buffer.from("abc"));
    expect((await getObject(key))?.toString()).toBe("abc");
    expect((await listObjects()).some((o) => o.key === key)).toBe(true);
    await deleteObject(key);
    expect(await getObject(key)).toBeNull();
  });

  it("refuses keys that are not its own shape (no path traversal, no arbitrary files)", async () => {
    for (const key of ["../../package.json", "p/../../.env", "p/ab/../../../.env", "C:\\Windows\\win.ini", "p/ab/x.jpg", "/etc/passwd", "p/ab/00000000-0000-0000-0000-000000000000.png", ""]) {
      expect(await getObject(key), key).toBeNull();
      await expect(putObject(key, Buffer.from("x")), key).rejects.toThrow();
      await expect(deleteObject(key)).resolves.toBeUndefined();
    }
    expect(existsSync("package.json")).toBe(true);
  });

  it("is outside any publicly served folder", () => {
    const dir = path.resolve(process.env.STORAGE_DIR ?? ".data/storage");
    expect(dir.startsWith(path.resolve("public"))).toBe(false);
    expect(readFileSync(".gitignore", "utf8")).toMatch(/^\/?\.data\/?$/m);
  });
});
