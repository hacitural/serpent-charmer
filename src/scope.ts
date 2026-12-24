// Finds the files an input is read together with: its includes, and the files
// next to it that include it. Serpent reads them as one input.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve as resolvePath } from "node:path";
import { fromCygwin } from "./cygwin.ts";
import { analyze, type Doc } from "./features.ts";
import type { Index } from "./resolve.ts";
import type { Scope, ScopeFile } from "./names.ts";

const MAX_FILE = 5e6;        // larger files are not read
const MAX_SIBLINGS = 400;    // directory entries looked at for a parent
const PARENTS_FOR = 10_000;  // ms a parent search stays valid
const OUTPUT = /(_(res|det\d*|dep|his\d*|sens\d*|gcu|core\d*)\.m|\.(out|seed|png|jpe?g|pdf|wrk|src|coe|bumat\d*|dep|py|md|zip|gz|csv|h5|log|xsdata|ace|dec|nfy))$/i;
const SERPENT = /\.(sss2?|serp|serpent)$/i;
const MAX_NEARBY = 40;
const INCLUDE = /^[ \t]*include[ \t]+"?([^\s"%]+)/gm;

export class Workspace {
  private readonly docs = new Map<string, { mtime: number; doc: Doc }>();
  private readonly includeNames = new Map<string, { mtime: number; names: string[] }>();
  private readonly parents = new Map<string, { at: number; list: string[] }>();
  private readonly index: Index;
  private readonly open: (path: string) => Doc | undefined;

  // open: the editor's version of a file, when it has the file open.
  constructor(index: Index, open: (path: string) => Doc | undefined) { this.index = index; this.open = open; }

  private read(path: string): Doc | undefined {
    const live = this.open(path);
    if (live) return live;
    try {
      const st = statSync(path);
      if (!st.isFile() || st.size > MAX_FILE) return;
      const hit = this.docs.get(path);
      if (hit && hit.mtime === st.mtimeMs) return hit.doc;
      const doc = analyze(this.index, readFileSync(path, "utf8"));
      this.docs.set(path, { mtime: st.mtimeMs, doc });
      return doc;
    } catch { return; }
  }

  // Adds path and everything it includes; false when something is missing.
  private collect(path: string, doc: Doc, root: string, files: Map<string, ScopeFile>, from?: string): boolean {
    if (files.has(path)) return true;
    files.set(path, { path, doc, from });
    let complete = true;
    for (const c of doc.cards) {
      if (c.keyword !== "include" || !c.values[0]) continue;
      const name = c.values[0].text;
      // Serpent opens the path from where it is run, normally the main input's folder.
      const target = (isAbsolute(name) ? [fromCygwin(name), name] : [root, dirname(path)].map((d) => resolvePath(d, name))).find(existsSync);
      const child = target && this.read(target);
      if (!child) { complete = false; continue; }
      if (!this.collect(target, child, root, files, path)) complete = false;
    }
    return complete;
  }

  private parentsOf(path: string): string[] {
    const hit = this.parents.get(path);
    if (hit && Date.now() - hit.at < PARENTS_FOR) return hit.list;
    const list: string[] = [];
    for (const dir of new Set([dirname(path), dirname(dirname(path))])) {
      let names: string[] = [];
      try { names = readdirSync(dir).filter((n) => !n.startsWith(".") && !OUTPUT.test(n)).slice(0, MAX_SIBLINGS); } catch { /* unreadable folder */ }
      for (const n of names) {
        const p = join(dir, n);
        if (p !== path && this.includesOf(p).some((i) => basename(i) === basename(path) && [dir, dirname(p)].some((d) => resolvePath(d, i) === path))) list.push(p);
      }
    }
    this.parents.set(path, { at: Date.now(), list });
    return list;
  }

  private includesOf(path: string): string[] {
    try {
      const st = statSync(path);
      if (!st.isFile() || st.size > MAX_FILE) return [];
      const hit = this.includeNames.get(path);
      if (hit && hit.mtime === st.mtimeMs) return hit.names;
      const names = [...readFileSync(path, "utf8").matchAll(INCLUDE)].map((m) => m[1]);
      this.includeNames.set(path, { mtime: st.mtimeMs, names });
      return names;
    } catch { return []; }
  }

  // The inputs that include this file, directly or through others; itself when none does.
  mainInputs(path: string): string[] {
    const tops = new Set<string>(), seen = new Set<string>(), queue = [path];
    while (queue.length && seen.size < 50) {
      const p = queue.shift()!;
      if (seen.has(p)) continue;
      seen.add(p);
      const up = this.parentsOf(p);
      if (up.length) queue.push(...up); else tops.add(p);
    }
    return tops.size ? [...tops] : [path];
  }

  // One input alone: the file and what it includes.
  private input(path: string): Scope | undefined {
    const doc = this.read(path);
    if (!doc) return;
    const files = new Map<string, ScopeFile>();
    const complete = this.collect(path, doc, dirname(path), files);
    return { files: [...files.values()], own: files.size, complete };
  }

  // Every input tied to this file through shared includes, each on its own. For
  // rename and references; missing: a file that includes one of them cannot be read.
  inputsAround(path: string): { inputs: Scope[]; missing: boolean } {
    this.parents.clear(); // an input written a moment ago must not be left out
    const inputs = new Map<string, Scope>(), seen = new Set<string>(), queue = [path];
    let missing = false;
    while (queue.length) {
      const p = queue.shift()!;
      if (seen.has(p)) continue;
      seen.add(p);
      for (const main of this.mainInputs(p)) {
        if (inputs.has(main)) continue;
        const s = this.input(main);
        if (!s) { missing = true; continue; }
        inputs.set(main, s);
        queue.push(...s.files.map((f) => f.path));
      }
    }
    return { inputs: [...inputs.values()], missing };
  }

  scope(path: string | undefined, doc: Doc): Scope {
    if (!path) return { files: [{ path: "", doc }], own: 1, complete: !doc.cards.some((c) => c.keyword === "include") };
    const files = new Map<string, ScopeFile>();
    let complete = this.collect(path, doc, dirname(path), files);
    const own = files.size;
    // Up to the main input: a part file is complete only with its parents.
    const queue = [...this.parentsOf(path)]; // a copy: the list is cached
    const done = new Set([path]);
    const tops: string[] = [];
    for (let n = 0; queue.length && n < 50; n++) {
      const p = queue.shift()!;
      if (done.has(p)) continue;
      done.add(p);
      const parent = this.read(p);
      if (!parent) { complete = false; continue; }
      if (!this.collect(p, parent, dirname(p), files)) complete = false;
      const up = this.parentsOf(p);
      if (up.length) queue.push(...up); else tops.push(p);
    }
    const mains = tops.length > 1 ? tops.flatMap((p) => this.input(p) ?? []) : undefined;
    return { files: [...files.values()], own, complete, mains, nearby: this.nearby(path, files) };
  }

  // Part files (no set acelib / pop of their own) next to this one. While an
  // input is being written its parts may not be included anywhere yet.
  private nearby(path: string, files: Map<string, ScopeFile>): ScopeFile[] {
    let names: string[] = [];
    try { names = readdirSync(dirname(path)).filter((n) => SERPENT.test(n)).slice(0, MAX_NEARBY); } catch { /* unreadable folder */ }
    return names.map((n) => join(dirname(path), n)).filter((p) => !files.has(p)).flatMap((p) => {
      const doc = this.read(p);
      return doc && !doc.cards.some((c) => c.keyword === "set acelib" || c.keyword === "set pop") && !this.parentsOf(p).length ? [{ path: p, doc }] : [];
    });
  }
}
