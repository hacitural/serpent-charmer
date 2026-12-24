// Reads the cross section directory files (.xsdata) an input uses: which
// nuclides and thermal scattering tables exist, and at what temperature.
// One line per table: alias name type ZA isomer mass temperature(K) binary path

import { readFileSync, readdirSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { askCygwin, cygwinRoots, fromCygwin } from "./cygwin.ts";
import type { Scope } from "./names.ts";

export interface Table { id: string; za: number; isomer: number; kelvin: number; therm: boolean }
interface File { mtime: number; byId: Map<string, Table>; byNuclide: Map<string, Table[]> }

const MAX_FILE = 50_000_000;

export function parseXsdata(text: string): Table[] {
  const out: Table[] = [];
  for (const line of text.split("\n")) {
    const f = line.trim().split(/\s+/);
    if (f.length < 9 || !/^\d+$/.test(f[2]) || !Number.isFinite(Number(f[6]))) continue;
    out.push({ id: f[0], za: Number(f[3]), isomer: Number(f[4]), kelvin: Number(f[6]), therm: f[2] === "3" });
  }
  return out;
}

// The evaluation a file holds, told by its name; the file name itself when not known.
const EVALUATIONS: [RegExp, string][] = [
  [/endf_?b?_?(7|vii)[._]?1/i, "ENDF/B-VII.1"], [/endf_?b?_?(8|viii)/i, "ENDF/B-VIII"], [/endf_?b?_?(7|vii)/i, "ENDF/B-VII"], [/endf_?b?_?68/i, "ENDF/B-VI.8"],
  [/jeff?_?311/i, "JEFF-3.1.1"], [/jeff_?31/i, "JEFF-3.1"], [/jeff_?33/i, "JEFF-3.3"], [/jef_?22/i, "JEF-2.2"],
];
export function libraryName(path: string): string {
  const file = path.split(/[\\/]/).pop()!;
  const known = EVALUATIONS.find(([r]) => r.test(file))?.[1];
  return known ? `${known}, ${file}` : file;
}

// What one input sees: its directory files together.
export class Library {
  readonly files: string[];  // paths read, in order
  private readonly parts: File[];
  // exact: every file was found where the input says, not only by its name in
  // SERPENT_DATA. complete: every file the input names was found.
  readonly exact: boolean;
  readonly complete: boolean;
  constructor(files: string[], parts: File[], exact = true, complete = true) { this.files = files; this.parts = parts; this.exact = exact; this.complete = complete; }

  // from: the file the table is in.
  find(id: string): (Table & { from: string }) | undefined {
    for (const [i, p] of this.parts.entries()) { const t = p.byId.get(id); if (t) return { ...t, from: this.files[i] }; }
  }

  // The same nuclide (or the same thermal table) at every temperature, coldest first,
  // per file; a table is listed only in the first file that has it.
  siblings(id: string): { from: string; tables: Table[] }[] {
    const name = id.split(".")[0];
    const seen = new Set<string>();
    return this.parts.map((p, i) => {
      const tables = (p.byNuclide.get(name) ?? []).filter((t) => !seen.has(t.id) && seen.add(t.id));
      return { from: this.files[i], tables: tables.sort((a, b) => a.kelvin - b.kelvin) };
    }).filter((g) => g.tables.length > 0);
  }
}

export class Libraries {
  private readonly cache = new Map<string, File>();
  private data = process.env.SERPENT_DATA;
  private acelib = process.env.SERPENT_ACELIB;
  readonly ready: Promise<void>;

  constructor() { this.ready = this.data || this.acelib ? Promise.resolve() : this.askShell(); }

  // An editor opened from the desktop menu does not have what the shell's
  // start-up file sets, so the user's shell is asked once; on Windows, Cygwin's.
  private askShell(): Promise<void> {
    const line = `printf '\\n@@%s@@%s@@\\n' "$SERPENT_DATA" "$SERPENT_ACELIB"`;
    const take = (out = "") => {
      const m = /@@(.*)@@(.*)@@/.exec(out);
      this.data = m?.[1] ? fromCygwin(m[1]) : undefined;
      this.acelib = m?.[2] ? fromCygwin(m[2]) : undefined;
    };
    if (process.platform === "win32") {
      const root = cygwinRoots()[0];
      return root ? askCygwin(root, line).then((a) => take(a?.out)) : Promise.resolve();
    }
    return new Promise((done) => {
      // Its own session: an interactive shell must not take over the editor's terminal.
      const p = spawn(process.env.SHELL || "/bin/sh", ["-ic", line], { stdio: ["ignore", "pipe", "ignore"], detached: true });
      let out = "";
      const timer = setTimeout(() => { try { process.kill(-p.pid!, "SIGKILL"); } catch { /* already gone */ } done(); }, 5000);
      p.stdout.on("data", (d) => { out += d; });
      p.on("error", () => { clearTimeout(timer); done(); });
      p.on("close", () => {
        clearTimeout(timer);
        take(out);
        done();
      });
    });
  }

  private load(path: string): File | undefined {
    try {
      const st = statSync(path);
      if (!st.isFile() || st.size > MAX_FILE) return;
      const hit = this.cache.get(path);
      if (hit && hit.mtime === st.mtimeMs) return hit;
      const file: File = { mtime: st.mtimeMs, byId: new Map(), byNuclide: new Map() };
      for (const t of parseXsdata(readFileSync(path, "utf8"))) {
        if (!file.byId.has(t.id)) file.byId.set(t.id, t);
        const name = t.id.split(".")[0];
        const list = file.byNuclide.get(name);
        if (list) list.push(t); else file.byNuclide.set(name, [t]);
      }
      this.cache.set(path, file);
      return file;
    } catch { return; }
  }

  // Where Serpent would find the file; then the same file name in SERPENT_DATA,
  // for inputs that carry the path of another computer.
  private candidates(name: string, from: string): string[] {
    const out = [isAbsolute(name) ? fromCygwin(name) : resolve(from, name)];
    if (this.data) out.push(join(this.data, name), join(this.data, basename(name)));
    return out;
  }

  // The libraries of "set acelib" in the input; without one, the default ones.
  of(scope: Scope): Library | undefined {
    const wanted = scope.files.flatMap((f) => f.doc.cards.filter((c) => c.keyword === "set acelib").flatMap((c) => c.values.map((v) => this.candidates(v.text, dirname(f.path)))));
    if (!wanted.length && this.acelib) wanted.push(this.candidates(this.acelib, "/"));
    if (!wanted.length && this.data) {
      try { for (const n of readdirSync(this.data).sort()) if (n.endsWith(".xsdata")) wanted.push([join(this.data, n)]); } catch { /* unreadable folder */ }
    }
    const files: string[] = [], parts: File[] = [];
    let exact = true, complete = true;
    for (const list of wanted) {
      const k = list.findIndex((path) => { const part = this.load(path); if (part) { files.push(path); parts.push(part); } return !!part; });
      if (k < 0) complete = false;
      if (k > 0) exact = false;
    }
    return parts.length ? new Library(files, parts, exact, complete) : undefined;
  }
}
