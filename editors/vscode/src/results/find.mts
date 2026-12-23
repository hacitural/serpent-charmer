// Finds the runs behind a file or folder: files that share a name up to
// _res.m, _dep.m, _his0.m or _det0.m belong to one run.

import { readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { RunInfo } from "./model.mts";

export type FoundRun = RunInfo & { sizes: Record<string, number> };
const OUTPUT = /^(.+)_(res|dep|his(\d+)|det(\d+))\.m$/;
const MAX_DEPTH = 5, MAX_RUNS = 80, MAX_FOLDERS = 3000;
export const runOf = (path: string) => { const m = OUTPUT.exec(basename(path)); return m ? join(dirname(path), m[1]) : path; };

// The runs in one folder; only: the full path of one run without its ending.
function inFolder(folder: string, names: string[], only?: string): FoundRun[] {
  const runs = new Map<string, FoundRun>();
  for (const n of names) {
    const m = OUTPUT.exec(n), path = join(folder, n);
    if (!m || (only !== undefined && join(folder, m[1]) !== only)) continue;
    const id = join(folder, m[1]);
    const r = runs.get(id) ?? runs.set(id, { id, folder, name: m[1], files: { his: [], det: [] }, sizes: {} }).get(id)!;
    try { r.sizes[path] = statSync(path).size; } catch { continue; }
    if (m[2] === "res") r.files.res = path; else if (m[2] === "dep") r.files.dep = path;
    else (m[3] !== undefined ? r.files.his : r.files.det).push(path);
  }
  const order = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
  for (const r of runs.values()) { r.files.his.sort(order); r.files.det.sort(order); }
  return [...runs.values()].filter((r) => r.files.res || r.files.dep || r.files.his.length || r.files.det.length);
}

// paths: folders, output files or inputs. cut: there were more than are returned.
export function findRuns(paths: string[]): { runs: FoundRun[]; cut: boolean } {
  const found = new Map<string, FoundRun>();
  let folders = 0, cut = false;
  const walk = (folder: string, depth: number) => {
    if (found.size >= MAX_RUNS || ++folders > MAX_FOLDERS) { cut = true; return; }
    let entries;
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch { return; }
    for (const r of inFolder(folder, entries.filter((e) => !e.isDirectory()).map((e) => e.name))) if (found.size < MAX_RUNS) found.set(r.id, r); else cut = true;
    if (depth < MAX_DEPTH) for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") walk(join(folder, e.name), depth + 1);
  };
  for (const p of paths) {
    let folder = false;
    try { folder = statSync(p).isDirectory(); } catch { /* an input already deleted, or a run's id */ }
    if (folder) { walk(p, 0); continue; }
    const id = runOf(p);
    try { for (const r of inFolder(dirname(id), readdirSync(dirname(id)), id)) found.set(r.id, r); } catch { /* unreadable folder */ }
  }
  return { runs: [...found.values()].sort((a, b) => a.id.localeCompare(b.id, "tr", { numeric: true })), cut };
}
