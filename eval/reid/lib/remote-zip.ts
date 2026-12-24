// Minimal reader for a remote ZIP/ZIP64 archive over HTTP range requests, so that a subset of a large
// public archive can be fetched without downloading all of it. Read-only; no credentials are sent.
import { constants, inflateRawSync } from "node:zlib";

export interface ZipEntry {
  name: string;
  method: number;
  crc32: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
  /** Archive "last modified" stamp (DOS local time, 2 s resolution), as YYYY-MM-DDTHH:MM:SS with no zone. */
  modified: string;
}

async function range(url: string, start: number, end: number, tries = 4): Promise<Buffer> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(120_000) });
      if (res.status !== 206) throw new Error(`range request returned HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length !== end - start + 1) throw new Error(`short read ${buf.length} of ${end - start + 1}`);
      return buf;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw last;
}

export async function remoteSize(url: string): Promise<number> {
  const res = await fetch(url, { headers: { Range: "bytes=0-0" }, signal: AbortSignal.timeout(60_000) });
  const m = /\/(\d+)$/.exec(res.headers.get("content-range") ?? "");
  await res.arrayBuffer();
  if (!m) throw new Error("server did not answer the range probe with a total size");
  return Number(m[1]);
}

const dosStamp = (date: number, time: number) => {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(((date >> 9) & 0x7f) + 1980, 4)}-${p((date >> 5) & 0xf)}-${p(date & 0x1f)}T${p((time >> 11) & 0x1f)}:${p((time >> 5) & 0x3f)}:${p((time & 0x1f) * 2)}`;
};

export async function readCentralDirectory(url: string): Promise<{ archiveBytes: number; entries: ZipEntry[] }> {
  const total = await remoteSize(url);
  const tailLen = Math.min(total, 128 * 1024);
  const tail = await range(url, total - tailLen, total - 1);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("end of central directory not found");
  let count = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdOffset = tail.readUInt32LE(eocd + 16);
  const loc = eocd - 20;
  if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
    const z64Offset = Number(tail.readBigUInt64LE(loc + 8));
    const z = z64Offset >= total - tailLen ? tail.subarray(z64Offset - (total - tailLen)) : await range(url, z64Offset, z64Offset + 55);
    if (z.readUInt32LE(0) !== 0x06064b50) throw new Error("zip64 end record not found");
    count = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOffset = Number(z.readBigUInt64LE(48));
  }
  const cd = await range(url, cdOffset, cdOffset + cdSize - 1);
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error(`bad central header at entry ${i}`);
    const method = cd.readUInt16LE(p + 10), time = cd.readUInt16LE(p + 12), date = cd.readUInt16LE(p + 14), crc32 = cd.readUInt32LE(p + 16);
    let compressedSize = cd.readUInt32LE(p + 20), size = cd.readUInt32LE(p + 24), localHeaderOffset = cd.readUInt32LE(p + 42);
    const nameLen = cd.readUInt16LE(p + 28), extraLen = cd.readUInt16LE(p + 30), commentLen = cd.readUInt16LE(p + 32);
    const name = cd.toString("utf8", p + 46, p + 46 + nameLen);
    let x = p + 46 + nameLen;
    const xEnd = x + extraLen;
    while (x + 4 <= xEnd) {
      const id = cd.readUInt16LE(x), len = cd.readUInt16LE(x + 2);
      if (id === 0x0001) {
        let q = x + 4;
        if (size === 0xffffffff) { size = Number(cd.readBigUInt64LE(q)); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = Number(cd.readBigUInt64LE(q)); q += 8; }
        if (localHeaderOffset === 0xffffffff) { localHeaderOffset = Number(cd.readBigUInt64LE(q)); q += 8; }
      }
      x += 4 + len;
    }
    entries.push({ name, method, crc32, compressedSize, size, localHeaderOffset, modified: dosStamp(date, time) });
    p = xEnd + commentLen;
  }
  return { archiveBytes: total, entries };
}

/** Fetch and decompress one entry. `slack` covers the local header, whose extra field can differ from the central one. */
export async function fetchEntry(url: string, e: ZipEntry, slack = 4096): Promise<Buffer> {
  const nameBytes = Buffer.byteLength(e.name, "utf8");
  const buf = await range(url, e.localHeaderOffset, e.localHeaderOffset + 30 + nameBytes + slack + e.compressedSize - 1).catch(async () =>
    // the last entries of the archive may have less than `slack` bytes after them
    range(url, e.localHeaderOffset, e.localHeaderOffset + 30 + nameBytes + 128 + e.compressedSize - 1));
  if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error(`bad local header for ${e.name}`);
  const start = 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28);
  const body = buf.subarray(start, start + e.compressedSize);
  if (body.length !== e.compressedSize) throw new Error(`truncated body for ${e.name}`);
  if (e.method === 0) return Buffer.from(body);
  if (e.method === 8) return inflateRawSync(body);
  throw new Error(`unsupported compression method ${e.method} for ${e.name}`);
}

/** Fetch only the first `bytes` of an entry (enough for a JPEG's metadata), tolerating the truncated stream. */
export async function fetchEntryHead(url: string, e: ZipEntry, bytes = 72 * 1024): Promise<Buffer> {
  const nameBytes = Buffer.byteLength(e.name, "utf8");
  const want = Math.min(e.compressedSize, bytes);
  const buf = await range(url, e.localHeaderOffset, e.localHeaderOffset + 30 + nameBytes + 128 + want - 1);
  if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error(`bad local header for ${e.name}`);
  const start = 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28);
  const body = buf.subarray(start, start + want);
  if (e.method === 0) return Buffer.from(body);
  return inflateRawSync(body, { finishFlush: constants.Z_SYNC_FLUSH });
}
