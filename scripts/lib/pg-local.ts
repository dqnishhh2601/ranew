// Local PostgreSQL for development and tests, with no Docker: runs the real server binaries that the
// `embedded-postgres` npm package ships for this platform, with the data directory in .data/pg.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, openSync, symlinkSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { ROOT, need, withDatabase } from "./env";

const require = createRequire(import.meta.url);

function nativeDir(): string {
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const pkg = `@embedded-postgres/${platform}-${process.arch}`;
  const candidates = [path.join(ROOT, "node_modules", ...pkg.split("/"), "native")];
  try {
    candidates.push(path.join(path.dirname(require.resolve(pkg)), "..", "native"), path.join(path.dirname(require.resolve(pkg)), "native"));
  } catch {
    /* not resolvable as a module; the direct path above is the normal case */
  }
  const found = candidates.find((d) => existsSync(path.join(d, "bin")));
  if (!found) {
    throw new Error(`No bundled PostgreSQL for ${platform}-${process.arch} (${pkg}). Point DATABASE_URL_* at your own PostgreSQL 16+.`);
  }
  return found;
}

/**
 * Windows PostgreSQL tools fail when their own path nears MAX_PATH (260). When the project lives in a
 * deep folder we reach the binaries through a short directory junction in %TEMP%.
 */
function short(target: string, label: string): string {
  if (process.platform !== "win32" || target.length < 110) return target;
  const id = createHash("sha1").update(target).digest("hex").slice(0, 10);
  const link = path.join(os.tmpdir(), `ranew-${label}-${id}`);
  if (!existsSync(link)) symlinkSync(target, link, "junction");
  return link;
}

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    s.once("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.once("error", () => resolve(false));
    s.setTimeout(1500, () => {
      s.destroy();
      resolve(false);
    });
  });
}

/** The port opens slightly before the server accepts queries (and well before, during crash recovery). */
async function waitUntilReady(deadline: number): Promise<void> {
  for (;;) {
    const c = new pg.Client({ connectionString: withDatabase(need("DATABASE_URL_ADMIN"), "postgres"), connectionTimeoutMillis: 5000 });
    try {
      await c.connect();
      await c.query("select 1");
      await c.end();
      return;
    } catch (e) {
      await c.end().catch(() => {});
      if (Date.now() > deadline) throw new Error(`PostgreSQL is not accepting connections: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

export type LocalPg = { started: boolean; stop: () => Promise<void> };

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/**
 * If our own server was killed outright (a test runner force-stopping its process tree on Windows does this), its
 * worker processes can outlive it and keep the port open without answering. Recognise that case — the pid file names
 * a main process that no longer exists — and stop only the leftover children of that pid. Returns true if it did.
 */
function clearOrphans(dataDir: string): boolean {
  const pidFile = path.join(dataDir, "postmaster.pid");
  if (!existsSync(pidFile)) return false;
  const main = Number(readFileSync(pidFile, "utf8").split("\n")[0]);
  if (!Number.isInteger(main) || main <= 0 || alive(main)) return false;
  if (process.platform === "win32") {
    const found = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `Get-CimInstance Win32_Process -Filter "Name='postgres.exe' AND ParentProcessId=${main}" | ForEach-Object { $_.ProcessId }`], { encoding: "utf8", windowsHide: true });
    for (const pid of (found.stdout ?? "").split(/\s+/).map(Number).filter((n) => Number.isInteger(n) && n > 0)) {
      spawnSync("taskkill", ["/PID", String(pid), "/F"], { windowsHide: true });
    }
  }
  // elsewhere the children notice the main process is gone and exit by themselves
  return true;
}

export async function startLocalPostgres(): Promise<LocalPg> {
  const port = Number(need("LOCAL_PG_PORT"));
  if ((await portOpen(port)) && clearOrphans(path.join(ROOT, ".data", "pg"))) {
    console.log("[postgres] cleared leftover processes from a server that was killed; starting it again");
    for (let i = 0; i < 50 && (await portOpen(port)); i++) await new Promise((r) => setTimeout(r, 200));
  }
  if (await portOpen(port)) {
    // Someone else started it (another script, or a previous run). It may still be recovering after an
    // unclean stop, so wait until it answers before handing it back.
    await waitUntilReady(Date.now() + 120_000);
    return { started: false, stop: async () => {} };
  }

  const dataReal = path.join(ROOT, ".data", "pg");
  mkdirSync(path.join(ROOT, ".data"), { recursive: true });
  const bin = path.join(short(nativeDir(), "pgbin"), "bin");
  const exe = (name: string) => path.join(bin, process.platform === "win32" ? `${name}.exe` : name);

  if (!existsSync(path.join(dataReal, "PG_VERSION"))) {
    mkdirSync(dataReal, { recursive: true });
    const pwFile = path.join(os.tmpdir(), `ranew-pw-${process.pid}`);
    writeFileSync(pwFile, need("LOCAL_PG_SUPERUSER_PASSWORD"), { mode: 0o600 });
    const init = spawnSync(
      exe("initdb"),
      ["-D", dataReal, "-U", "postgres", `--pwfile=${pwFile}`, "-A", "scram-sha-256", "-E", "UTF8",
       "--locale-provider=builtin", "--builtin-locale=C.UTF-8", "--locale=C"],
      { encoding: "utf8" },
    );
    rmSync(pwFile, { force: true });
    if (init.status !== 0) throw new Error(`initdb failed: ${init.stderr || init.stdout}`);
  }
  const data = dataReal; // PostgreSQL refuses a junction as its data directory, so this stays the real path
  const logFd = openSync(path.join(ROOT, ".data", "postgres.log"), "a");
  const child = spawn(
    exe("postgres"),
    ["-D", data, "-p", String(port), "-c", "listen_addresses=127.0.0.1", "-c", "max_connections=80",
     "-c", "timezone=UTC", "-c", "log_min_messages=warning"],
    { stdio: ["ignore", logFd, logFd], detached: false, windowsHide: true },
  );
  child.on("error", (e) => console.error("[postgres]", e.message));

  const deadline = Date.now() + 120_000; // crash recovery after an unclean stop can take a while on a busy machine
  while (!(await portOpen(port))) {
    if (child.exitCode !== null) {
      const tail = readFileSync(path.join(ROOT, ".data", "postgres.log"), "utf8").split("\n").slice(-8).join("\n");
      throw new Error(`PostgreSQL exited during start-up:\n${tail}`);
    }
    if (Date.now() > deadline) throw new Error("PostgreSQL did not start within 2 minutes");
    await new Promise((r) => setTimeout(r, 200));
  }

  await waitUntilReady(deadline);

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    spawnSync(exe("pg_ctl"), ["stop", "-D", data, "-m", "fast", "-w"], { encoding: "utf8" });
  };
  return { started: true, stop };
}
