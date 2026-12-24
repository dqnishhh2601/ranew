// A small, independent EXIF reader for tests: finds the GPS IFD in a JPEG and returns latitude/longitude.
// Deliberately not the same code path as the image pipeline, so the test does not check sharp with sharp.
export interface ExifScan { hasExif: boolean; hasGps: boolean; lat: number | null; lon: number | null; hasXmp: boolean; make: string | null }

export function scanJpeg(buf: Buffer): ExifScan {
  const out: ExifScan = { hasExif: false, hasGps: false, lat: null, lon: null, hasXmp: false, make: null };
  if (buf.readUInt16BE(0) !== 0xffd8) return out;
  let p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xff) break;
    const marker = buf[p + 1];
    if (marker === 0xda || marker === 0xd9) break; // start of scan / end of image
    const len = buf.readUInt16BE(p + 2);
    const seg = buf.subarray(p + 4, p + 2 + len);
    if (marker === 0xe1 && seg.subarray(0, 6).toString("latin1") === "Exif\0\0") Object.assign(out, readTiff(seg.subarray(6)), { hasXmp: out.hasXmp });
    if (marker === 0xe1 && seg.subarray(0, 29).toString("latin1").startsWith("http://ns.adobe.com/xap/1.0/")) out.hasXmp = true;
    p += 2 + len;
  }
  return out;
}

function readTiff(t: Buffer): Partial<ExifScan> {
  const le = t.toString("latin1", 0, 2) === "II";
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const entries = (ifd: number) => {
    const n = u16(ifd);
    return Array.from({ length: n }, (_, i) => {
      const o = ifd + 2 + i * 12;
      return { tag: u16(o), type: u16(o + 2), count: u32(o + 4), valueAt: o + 8 };
    });
  };
  const rationals = (e: { count: number; valueAt: number }) => {
    const o = u32(e.valueAt);
    return Array.from({ length: e.count }, (_, i) => u32(o + i * 8) / (u32(o + i * 8 + 4) || 1));
  };
  const ascii = (e: { count: number; valueAt: number }) => t.toString("latin1", e.count <= 4 ? e.valueAt : u32(e.valueAt), (e.count <= 4 ? e.valueAt : u32(e.valueAt)) + e.count).replace(/\0+$/, "");
  const res: Partial<ExifScan> = { hasExif: true, hasGps: false, lat: null, lon: null, make: null };
  const ifd0 = entries(u32(4));
  const make = ifd0.find((e) => e.tag === 0x010f);
  if (make) res.make = ascii(make);
  const gpsPtr = ifd0.find((e) => e.tag === 0x8825);
  if (!gpsPtr) return res;
  const gps = entries(u32(gpsPtr.valueAt));
  const dms = (tag: number, refTag: number) => {
    const e = gps.find((x) => x.tag === tag);
    if (!e) return null;
    const [d, m, s] = rationals(e);
    const ref = gps.find((x) => x.tag === refTag);
    const sign = ref && /[SW]/.test(ascii(ref)) ? -1 : 1;
    return sign * (d + m / 60 + s / 3600);
  };
  res.lat = dms(2, 1);
  res.lon = dms(4, 3);
  res.hasGps = res.lat !== null && res.lon !== null;
  return res;
}
