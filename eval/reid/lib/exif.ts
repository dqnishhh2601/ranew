// Small EXIF reader: capture time, camera make/model and pixel size from the first bytes of a JPEG.
// Used only to group photographs into capture sessions; nothing here is written to tracked files except
// coarse, per-identity session counts.
export interface PhotoMeta { hasExif: boolean; taken: string | null; make: string | null; model: string | null; width: number | null; height: number | null; software: string | null }

export function readJpegMeta(buf: Buffer): PhotoMeta {
  const out: PhotoMeta = { hasExif: false, taken: null, make: null, model: null, width: null, height: null, software: null };
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return out;
  let p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xff) break;
    const marker = buf[p + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) { p += 2; continue; }
    const len = buf.readUInt16BE(p + 2);
    const body = buf.subarray(p + 4, Math.min(buf.length, p + 2 + len));
    if (marker === 0xe1 && body.toString("latin1", 0, 6) === "Exif\0\0") { out.hasExif = true; try { parseTiff(body.subarray(6), out); } catch { /* truncated or malformed EXIF */ } }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && body.length >= 5) { out.height = body.readUInt16BE(1); out.width = body.readUInt16BE(3); }
    if (marker === 0xda) break;
    p += 2 + len;
  }
  return out;
}

function parseTiff(t: Buffer, out: PhotoMeta) {
  const le = t.toString("latin1", 0, 2) === "II";
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ascii = (o: number, n: number) => t.toString("latin1", o, o + n).replace(/\0[\s\S]*$/, "").trim();
  const walk = (ifd: number, depth: number) => {
    if (!ifd || ifd + 2 > t.length || depth > 2) return;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > t.length) return;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      const valueAt = type === 2 && count > 4 ? u32(e + 8) : e + 8;
      if (type === 2 && valueAt + count <= t.length) {
        const s = ascii(valueAt, count);
        if (tag === 0x010f) out.make = s;
        if (tag === 0x0110) out.model = s;
        if (tag === 0x0131) out.software = s;
        if (tag === 0x9003 || (tag === 0x9004 && !out.taken) || (tag === 0x0132 && !out.taken)) { if (/^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(s) && !s.startsWith("0000")) out.taken = s; }
      }
      if (tag === 0x8769) walk(u32(e + 8), depth + 1);
    }
  };
  walk(u32(4), 0);
}
