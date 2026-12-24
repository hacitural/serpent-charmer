// Cygwin, the usual way to run Serpent on Windows. A program made for it starts only
// inside it: its DLLs are found, and the start-up files (.bashrc) are read, by Cygwin's
// own bash. This file finds Cygwin and runs lines in that bash.

import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

export const isCygwin = (root: string) => ["bash.exe", "cygwin1.dll"].every((f) => existsSync(join(root, "bin", f)));

// The folders Cygwin is installed in: where its setup program says, then the usual places.
let known: string[] = [], asked = -Infinity;
export function cygwinRoots(): string[] {
  // None found: looked for again after a while, it may be installed meanwhile.
  if (process.platform !== "win32" || known.length || Date.now() - asked < 20_000) return known;
  asked = Date.now();
  const reg = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe"), out: string[] = [];
  for (const hive of ["HKLM", "HKCU"]) try {
    const text = execFileSync(reg, ["query", `${hive}\\SOFTWARE\\Cygwin\\setup`, "/v", "rootdir"], { encoding: "utf8", windowsHide: true, timeout: 3000, stdio: ["ignore", "pipe", "ignore"] });
    const root = /rootdir\s+REG_SZ\s+(.+)/.exec(text)?.[1].trim();
    if (root) out.push(join(root));
  } catch { /* not installed for everyone, or not for this user */ }
  return known = [...new Set([...out, "C:\\cygwin64", "C:\\cygwin"])].filter(isCygwin);
}

// The Cygwin a file is in.
export function cygwinAbove(file: string): string | undefined {
  for (let d = dirname(file); d !== dirname(d); d = dirname(d)) if (isCygwin(d)) return d;
}

// The line travels in a variable: Windows and Cygwin do not agree on how quotes in arguments are read.
export const cygwinBash = (root: string, line: string): { program: string; args: string[]; env: Record<string, string> } =>
  ({ program: join(root, "bin", "bash.exe"), args: ["-lic", 'eval "$SERPENT_CHARMER_LINE"'], env: { SERPENT_CHARMER_LINE: line } });

// Runs a line and gives what it writes. undefined: no answer in time.
export function askCygwin(root: string, line: string, ms = 8000): Promise<{ code: number | null; out: string } | undefined> {
  return new Promise((done) => {
    const { program, args, env } = cygwinBash(root, line);
    const p = spawn(program, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let out = "";
    const timer = setTimeout(() => { p.kill(); done(undefined); }, ms);
    p.stdout.on("data", (d) => { out += d; });
    p.on("error", () => { clearTimeout(timer); done(undefined); });
    p.on("close", (code) => { clearTimeout(timer); done({ code, out }); });
  });
}

// A path as Cygwin writes it (/codes/data, /cygdrive/c/data), as Windows knows it.
export function fromCygwin(path: string, root?: string): string {
  if (!/^\/(?!\/)/.test(path) || !(root ??= cygwinRoots()[0])) return path;
  const drive = /^\/cygdrive\/([a-z])(?=\/|$)(.*)/i.exec(path);
  return drive ? `${drive[1].toUpperCase()}:${drive[2] || "/"}` : join(root, path.replace(/^\/usr(?=\/(bin|lib)(\/|$))/, ""));
}
