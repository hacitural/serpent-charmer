// The parts of the run buttons that do not need VS Code.

import { homedir } from "node:os";
import { cygwinBash } from "../../../src/cygwin.ts";

export type Mode = "run" | "plot" | "check";

export function runArgs(input: string, mode: Mode, omp: number, extra: string[]): string[] {
  const flag = { run: [], plot: ["-plot"], check: ["-norun"] }[mode];
  return [...(omp > 0 ? ["-omp", String(Math.floor(omp))] : []), ...extra, ...flag, input];
}

// The command is quoted for the shell, so the home folder is written out here.
export const expandHome = (command: string) => command.trim().replace(/^(?:~|\$HOME|\$\{HOME\})(?=[\\/])/, () => homedir());
export const shellWord = (s: string) => (/^[\w./:=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

// The program to start. VS Code opened from the desktop menu does not have what
// the shell's start-up file sets (PATH, SERPENT_DATA), so on Linux and macOS the
// command goes through the user's interactive shell, as if typed in a terminal.
// enter: a folder the shell has to go to first.
export function launch(command: string, args: string[], platform: string, shell: string | undefined, enter?: string): [string, string[]] {
  command = expandHome(command);
  if (platform === "win32") return [command, args];
  return [shell || "/bin/sh", ["-ic", (enter ? `cd ${shellWord(enter)} && ` : "") + [command, ...args].map(shellWord).join(" ")]];
}

// The same on Windows, for a Serpent made for Cygwin. cygpath: both paths may be written either way.
export function launchCygwin(root: string, command: string, args: string[], dir: string) {
  const path = (p: string) => `"$(cygpath -u ${shellWord(p)})"`;
  return cygwinBash(root, `cd ${path(dir)} && ${[/[\\/]/.test(command) ? path(command) : shellWord(command), ...args.map(shellWord)].join(" ")}`);
}

// Geometry plots of an input, in order: main_geom1.png, main_geom2.png...
export function plotFiles(names: string[], input: string): string[] {
  const number = (n: string) => (n.startsWith(`${input}_geom`) ? Number(/^(\d+)(?:_bstep\d+)?\.png$/.exec(n.slice(input.length + 5))?.[1] ?? NaN) : NaN);
  return names.filter((n) => number(n) > 0).sort((a, b) => number(a) - number(b));
}

// Analog keff of the last step, "1.00123 ± 0.00045"; Serpent gives the error as a fraction.
export function readKeff(res: string): string | undefined {
  const m = [...res.matchAll(/^ANA_KEFF\s.*=\s*\[\s*(\S+)\s+(\S+)/gm)].at(-1);
  if (!m) return;
  const k = Number(m[1]), rel = Number(m[2]);
  return Number.isFinite(k) && Number.isFinite(rel) ? `${k.toFixed(5)} ± ${(k * rel).toFixed(5)}` : undefined;
}
