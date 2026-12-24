// npm run scan:bundle — look for secrets and server-only strings in everything the browser can download.
// Reads the real values from .env.local / .env.admin.local (never prints them) and checks that none of them,
// and none of a list of server-only markers, appear in .next/static or public/.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const walk = (dir: string): string[] => existsSync(dir) ? readdirSync(dir).flatMap((n) => { const p = path.join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; }) : [];

const secrets: { name: string; value: string }[] = [];
for (const f of [".env.local", ".env.admin.local"]) {
  const p = path.join(ROOT, f);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    const [, name, raw] = m;
    const value = raw.replace(/^["']|["']$/g, "");
    if (/SECRET|PASSWORD|KEY|TOKEN/.test(name) && value.length >= 12) secrets.push({ name, value });
    const pw = /^postgres(?:ql)?:\/\/[^:]+:([^@]+)@/.exec(value)?.[1];
    if (pw && pw.length >= 12) secrets.push({ name: `${name} (password part)`, value: decodeURIComponent(pw) });
  }
}

const markers = [
  "DATABASE_URL", "WORKER_SECRET", "LOCAL_PG_SUPERUSER_PASSWORD", "ranew_owner", "ranew_auth", "app.session_token",
  "security definer", "postgres://", "postgresql://", "BEGIN PRIVATE KEY", "sk-ant-", "sk_live_", "service_role", "scryptSync",
];

const files = [...walk(path.join(ROOT, ".next", "static")), ...walk(path.join(ROOT, "public"))];
if (!files.some((f) => f.includes(`${path.sep}.next${path.sep}static`))) {
  console.error("[scan] no .next/static — run `npm run build` first");
  process.exit(2);
}
let bytes = 0;
const hits: string[] = [];
for (const f of files) {
  const buf = readFileSync(f);
  bytes += buf.length;
  const text = buf.toString("latin1");
  const rel = path.relative(ROOT, f).replaceAll("\\", "/");
  for (const s of secrets) if (text.includes(s.value)) hits.push(`${rel}: contains the value of ${s.name}`);
  for (const m of markers) if (text.includes(m)) hits.push(`${rel}: contains server-only marker "${m}"`);
}
console.log(`[scan] ${files.length} browser-reachable files, ${(bytes / 1024).toFixed(0)} kB; checked ${secrets.length} secret values and ${markers.length} markers`);
if (hits.length) {
  console.error(hits.join("\n"));
  process.exit(1);
}
console.log("[scan] nothing found");
