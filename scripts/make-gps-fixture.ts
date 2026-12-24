// Writes tests/fixtures/gps-tagged.jpg: a small JPEG carrying a real EXIF GPS IFD (a made-up point in the sea
// off Singapore), camera make/model, an orientation flag and an XMP packet that repeats the coordinates.
// Also reports whether any downloaded demo photo still carries camera GPS data.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { scanJpeg } from "../tests/exif";

const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="1,12.345N" exif:GPSLongitude="103,54.321E" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>Fixture Person</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
const base = sharp({ create: { width: 640, height: 480, channels: 3, background: "#c98a4b" } })
  .composite([{ input: Buffer.from('<svg width="640" height="480"><circle cx="320" cy="240" r="120" fill="#3b2a20"/><rect x="40" y="40" width="90" height="60" fill="#f6ead8"/></svg>') }]);
const jpeg = await base
  .withMetadata({ orientation: 6 })
  .withExif({
    IFD0: { Make: "FixtureCam", Model: "GPS-1", Artist: "Fixture Person" },
    IFD3: { GPSLatitudeRef: "N", GPSLatitude: "1/1 12/1 2070/100", GPSLongitudeRef: "E", GPSLongitude: "103/1 54/1 1926/100", GPSAltitude: "12/1" },
  })
  .withXmp(xmp)
  .jpeg({ quality: 85 })
  .toBuffer();
writeFileSync("tests/fixtures/gps-tagged.jpg", jpeg);
console.log("fixture:", jpeg.length, "bytes", JSON.stringify(scanJpeg(jpeg)));

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : /\.jpe?g$/i.test(n) ? [path.join(d, n)] : []));
const withGps = walk("assets/cats").filter((f) => { try { return scanJpeg(readFileSync(f)).hasGps; } catch { return false; } });
const withExif = walk("assets/cats").filter((f) => { try { return scanJpeg(readFileSync(f)).hasExif; } catch { return false; } });
console.log("demo photos with EXIF:", withExif.length, "with GPS:", withGps.length, withGps.slice(0, 5).join(", "));
