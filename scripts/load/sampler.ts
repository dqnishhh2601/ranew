// Resident-memory sampler for scripts/load/run.ts. Reads the process table of THIS machine on a timer and keeps,
// per sample, only three numbers: the resident memory of the web server, the AI worker and PostgreSQL. Which
// process is which is decided by the port it listens on (see groupServices in ./lib.ts). Command lines are read
// to tell a launcher from an unrelated process and are dropped at once: nothing but byte counts leaves this file.
//
//   Windows  one long-lived PowerShell: `netstat -ano` for the listeners, Get-CimInstance Win32_Process for
//            ProcessId, ParentProcessId and WorkingSetSize (the working set: resident pages, shared ones included).
//   Linux    /proc/<pid>/stat (parent), /proc/<pid>/status (VmRSS) and `ss -H -ltnp` for the listeners.
//            NOT EXECUTED by its author: no Linux host was available. `ss` shows another user's process ids only
//            to root, so without privileges PostgreSQL falls back to being recognised by its command line.
//
// Both figures count shared memory once per process, so PostgreSQL (one process per connection, all mapping the
// same shared buffers) is overstated. The total is therefore an upper bound.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { groupServices, parseNetstatListeners, parseSsListeners, type MemorySeriesPoint, type Proc, type ServiceDef } from "./lib";

export interface Sampler {
  /** How the figures were taken, for the report. */
  method: string;
  warnings: string[];
  /** Number of samples taken so far. */
  count(): number;
  stop(): Promise<MemorySeriesPoint[]>;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function startSampler(defs: readonly ServiceDef[], everySeconds: number, startedMs: number): Sampler {
  const points: MemorySeriesPoint[] = [];
  const warnings: string[] = [];
  const at = () => Math.round((Date.now() - startedMs) / 100) / 10;
  const record = (procs: Proc[], listeners: Map<number, number[]>) => points.push({ at: at(), services: groupServices(procs, listeners, defs) });
  const ports = defs.map((d) => d.port).filter((p): p is number => p !== null);

  if (process.platform === "win32") {
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      "$f = \"Name='node.exe' OR Name='postgres.exe' OR Name='caddy.exe' OR Name='bun.exe' OR Name='deno.exe' OR Name LIKE 'python%'\"",
      "while ($true) {",
      `  $n = @(netstat -ano | Select-String -Pattern ':(${ports.join("|") || "0"})\\s.*LISTENING' | ForEach-Object { $_.Line.Trim() })`,
      "  $p = @(Get-CimInstance Win32_Process -Filter $f -Property ProcessId,ParentProcessId,Name,WorkingSetSize,CommandLine | ForEach-Object { [pscustomobject]@{ id=[int]$_.ProcessId; pp=[int]$_.ParentProcessId; n=[string]$_.Name; rss=[int64]$_.WorkingSetSize; c=[string]$_.CommandLine } })",
      "  [pscustomobject]@{ listen=$n; procs=$p } | ConvertTo-Json -Compress -Depth 4",
      `  Start-Sleep -Milliseconds ${Math.max(500, Math.round(everySeconds * 1000))}`,
      "}",
    ].join("\n");
    let child: ChildProcess | null = null;
    try {
      child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    } catch (e) {
      warnings.push(`the memory sampler could not start: ${(e as Error).message}`);
    }
    child?.on("error", (e) => warnings.push(`the memory sampler could not start: ${e.message}`));
    let buffer = "";
    child?.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("{")) continue;
        try {
          const j = JSON.parse(line) as { listen: string[] | string | null; procs: { id: number; pp: number; n: string; rss: number; c: string | null }[] | null };
          const listen = j.listen == null ? [] : Array.isArray(j.listen) ? j.listen : [j.listen];
          const procs = (Array.isArray(j.procs) ? j.procs : j.procs ? [j.procs] : []).map((p): Proc => ({ pid: p.id, ppid: p.pp, name: p.n, rssBytes: p.rss, commandLine: p.c ?? "" }));
          record(procs, parseNetstatListeners(listen));
        } catch {
          /* a partial line */
        }
      }
    });
    return {
      method: "Windows working set per process (Get-CimInstance Win32_Process), services found by listening port (netstat -ano)",
      warnings, count: () => points.length,
      stop: async () => { child?.kill(); await sleep(50); return points; },
    };
  }

  if (process.platform === "linux") {
    const read = (file: string) => {
      try {
        return readFileSync(file, "utf8");
      } catch {
        return null;
      }
    };
    let ssWarned = false;
    const take = () => {
      let listeners = new Map<number, number[]>();
      try {
        listeners = parseSsListeners(execFileSync("ss", ["-H", "-ltnp"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }));
      } catch {
        if (!ssWarned) warnings.push("`ss -H -ltnp` could not be run, so services were recognised by command line instead of by port");
        ssWarned = true;
      }
      const procs: Proc[] = [];
      for (const pid of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
        const rss = /^VmRSS:\s+(\d+)\s+kB/m.exec(read(`/proc/${pid}/status`) ?? "");
        const stat = read(`/proc/${pid}/stat`);
        if (!rss || !stat) continue; // a kernel thread, or the process ended between the two reads
        const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
        const name = (read(`/proc/${pid}/comm`) ?? "").trim();
        const commandLine = (read(`/proc/${pid}/cmdline`) ?? "").replace(/\0/g, " ").trim();
        procs.push({ pid: Number(pid), ppid: Number.isFinite(ppid) ? ppid : 0, name, rssBytes: Number(rss[1]) * 1024, commandLine });
      }
      record(procs, listeners);
    };
    const safe = () => { try { take(); } catch { /* a process vanished mid-read */ } };
    safe();
    const timer = setInterval(safe, everySeconds * 1000);
    return {
      method: "Linux VmRSS per process (/proc/<pid>/status), services found by listening port (ss -H -ltnp) or, failing that, by command line",
      warnings, count: () => points.length,
      stop: async () => { clearInterval(timer); safe(); return points; },
    };
  }

  warnings.push(`memory sampling is not implemented for ${process.platform}; run this on Windows or Linux`);
  return { method: "not sampled", warnings, count: () => 0, stop: async () => points };
}
