// Looks for the Serpent program on this computer. Needs no VS Code, and never starts
// what it finds: a file is recognised by its name and by what is written in it.

import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { askCygwin, cygwinAbove, cygwinRoots } from "../../../src/cygwin.ts";
import { expandHome, shellWord } from "./serpent-run.mts";

// sss2 is the name Serpent's own Makefile gives; serpent, serpent_openMP, sss2.exe... are common too.
const NAME = /^(sss2?|serpent)[\w.-]*$/i, OTHER_FILE = /\.(py|pl|m|c|h|o|txt|md|sss2?|serp|serpent|inp|png|svg|xml|json|gz|zip)$/i;
export const isSerpentName = (n: string) => NAME.test(n) && !OTHER_FILE.test(n);
const MAX_SIZE = 200_000_000, ELF = 0x7f454c46;

// A program that carries Serpent's own words, or a script that starts one.
export async function looksLikeSerpent(path: string, platform: string = process.platform): Promise<boolean> {
  try {
    const st = await stat(path);
    if (!st.isFile() || st.size < 4 || st.size > MAX_SIZE) return false;
    await access(path, constants.X_OK);
    const b = await readFile(path), magic = b.readUInt32BE(0);
    if (b.toString("latin1", 0, 2) === "#!") return st.size < 100_000 && /serpent|sss2/i.test(b.toString("utf8").replace(/^#.*$/gm, ""));
    const windows = b.toString("latin1", 0, 2) === "MZ", program = platform === "win32" ? windows : windows || magic === ELF || [0xcffaedfe, 0xcafebabe, 0xfeedfacf].includes(magic);
    return program && (b.includes("SERPENT_DATA") || b.includes("serpent.vtt.fi"));
  } catch { return false; }
}

// A program of Linux: Windows cannot start it.
export const isLinuxProgram = async (path: string) => { try { return (await readFile(path)).readUInt32BE(0) === ELF; } catch { return false; } };

// Runs a line in the user's interactive shell, as the run button does. undefined: no answer in time.
function askShell(line: string, shell: string, ms = 5000): Promise<{ code: number | null; out: string } | undefined> {
  return new Promise((done) => {
    // Its own session: an interactive shell must not take over a terminal.
    const p = spawn(shell, ["-ic", line], { stdio: ["ignore", "pipe", "ignore"], detached: true });
    let out = "";
    const timer = setTimeout(() => { try { process.kill(-p.pid!, "SIGKILL"); } catch { /* already gone */ } done(undefined); }, ms);
    p.stdout.on("data", (d) => { out += d; });
    p.on("error", () => { clearTimeout(timer); done(undefined); });
    p.on("close", (code) => { clearTimeout(timer); done({ code, out }); });
  });
}

const canRun = async (path: string) => { try { await access(path, constants.X_OK); return (await stat(path)).isFile(); } catch { return false; } };

// What a command starts, and the Cygwin it has to be started in.
export interface Found { command: string; cygwin?: string }

// The Cygwin a program needs: the one it is in, or any when it was made for Cygwin.
async function cygwinOf(file: string, roots: string[]): Promise<string | undefined> {
  const above = cygwinAbove(file);
  if (above || !roots.length) return above;
  try { return (await readFile(file)).includes("cygwin1.dll") ? roots[0] : undefined; } catch { return; }
}

// On Windows: a file, a program in PATH, or a command Cygwin knows.
export async function findOnWindows(command: string, dir: string, roots = cygwinRoots()): Promise<Found | undefined> {
  const c = expandHome(command), path = /[\\/]/.test(c);
  if (!c) return;
  const names = path || /\.\w+$/.test(c) ? [c] : [c, `${c}.exe`];
  for (const d of path ? [dir] : [dir, ...(process.env.PATH ?? "").split(delimiter)].filter(Boolean)) for (const n of names) {
    const file = resolve(d, n);
    if (await canRun(file)) return { command: file, cygwin: await cygwinOf(file, roots) };
  }
  for (const cygwin of roots) if ((await askCygwin(cygwin, `command -v ${shellWord(c)}`))?.code === 0) return { command: c, cygwin };
}

// Can the command of the setting be started? Unsure (the shell does not answer) counts as yes.
export async function commandExists(command: string, dir: string, platform: string, shell: string): Promise<boolean> {
  const c = expandHome(command);
  if (!c) return false;
  if (platform === "win32") return !!(await findOnWindows(c, dir));
  if (/[\\/]/.test(c)) return canRun(resolve(dir, c));
  const answer = await askShell(`command -v ${shellWord(c)}`, shell); // aliases and functions count too
  return answer === undefined || answer.code === 0;
}

async function programsIn(dir: string): Promise<{ found: string[]; dirs: string[] }> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const found: string[] = [];
    for (const e of entries) if (!e.isDirectory() && isSerpentName(e.name) && await looksLikeSerpent(join(dir, e.name))) found.push(join(dir, e.name));
    return { found, dirs: entries.filter((e) => e.isDirectory() && !e.name.startsWith(".") && !/^(node_modules|__pycache__|proc|sys)$/.test(e.name)).map((e) => join(dir, e.name)) };
  } catch { return { found: [], dirs: [] }; }
}

// The folders of a Cygwin people put programs in, not those of Cygwin itself.
async function cygwinPlaces(root: string): Promise<string[]> {
  return [...(await programsIn(root)).dirs.filter((d) => !/^(bin|dev|etc|lib|sbin|tmp|usr|var|cygdrive|proc)$/i.test(basename(d))), join(root, "usr", "local")];
}

// The answer, or the other value when it takes too long: a network drive may not answer.
function within<T>(answer: Promise<T>, ms: number, other: T): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([answer, new Promise<T>((r) => { timer = setTimeout(() => r(other), Math.max(ms, 0)); })]).finally(() => clearTimeout(timer));
}

// The drives of a Windows computer.
async function windowsDrives(): Promise<string[]> {
  const all = [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map((l) => `${l}:\\`);
  const there = await Promise.all(all.map((d) => within(access(d).then(() => true, () => false), 1000, false)));
  return all.filter((_, i) => there[i]);
}
// Folders of Windows itself, at the top of a drive.
const WINDOWS_OWN = /^(\$.*|Windows(\.old)?|ProgramData|Recovery|PerfLogs|System Volume Information|Config\.Msi)$/i;

// The folders of PATH, then the home folder and the usual places for programs, level by
// level and only for a few seconds: a large disk must not keep the user waiting.
export async function findSerpent(platform: string, shell: string, stopped: () => boolean = () => false, options: { roots?: string[]; path?: string; ms?: number; depth?: number; cygwins?: string[]; drives?: string[] } = {}): Promise<string[]> {
  const { ms = 6000, depth = 6, cygwins = platform === "win32" ? cygwinRoots() : [], drives = platform === "win32" ? await windowsDrives() : [] } = options;
  let path = options.path;
  if (path === undefined) {
    const answer = platform === "win32" ? undefined : await askShell(`printf '\\n@@%s@@\\n' "$PATH"`, shell);
    path = /@@(.*)@@/.exec(answer?.out ?? "")?.[1] || process.env.PATH || "";
    for (const c of cygwins) path = `${/@@(.*)@@/.exec((await askCygwin(c, `printf '\\n@@%s@@\\n' "$(cygpath -wp "$PATH")"`))?.out ?? "")?.[1] ?? ""}${delimiter}${path}`;
  }
  const out: string[] = [], real = new Set<string>(), seen = new Set<string>();
  const add = async (files: string[]) => {
    for (const f of files) { const r = await realpath(f).catch(() => f); if (!real.has(r)) { real.add(r); out.push(f); } }
  };
  const end = Date.now() + ms, over = () => stopped() || Date.now() > end;
  for (const d of path.split(delimiter).filter(Boolean)) { if (over()) return out; seen.add(d); await add((await programsIn(d)).found); }
  let level = options.roots ?? [...(await Promise.all(cygwins.map(cygwinPlaces))).flat(), homedir(), ...(platform === "win32" ? ["C:\\Serpent", "C:\\Program Files"] : ["/opt", "/usr/local"])];
  // The drives come last and leave out what is searched already.
  const already = new Set([...level, ...cygwins].map((d) => d.toLowerCase()));
  const skip = (d: string) => already.has(d.toLowerCase()) || (drives.includes(dirname(d)) && WINDOWS_OWN.test(basename(d)));
  level = [...level, ...drives];
  const likely = (d: string) => (/serpent|sss/i.test(basename(d)) ? 0 : /^(bin|apps?|codes?|programs?|software|src|opt|tools)$/i.test(basename(d)) ? 1 : 2);
  for (let i = 0; i <= depth && level.length; i++) {
    level.sort((a, b) => likely(a) - likely(b));
    const next: string[] = [];
    for (let k = 0; k < level.length; k += 16) {
      if (over()) return out;
      const none = { found: [], dirs: [] };
      for (const [j, r] of (await Promise.all(level.slice(k, k + 16).map((d) => within(programsIn(d), end - Date.now(), none)))).entries()) {
        if (!seen.has(level[k + j])) await add(r.found);
        next.push(...r.dirs.filter((d) => !skip(d)));
      }
    }
    level = next;
  }
  return out;
}
