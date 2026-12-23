// Reads Serpent's output files: _res.m, _dep.m, _his[n].m and _det[n].m.
// Text in, plain objects out; a file still being written is read as far as it goes.

export interface ResValue { nums: number[]; errs?: number[]; text?: string } // errs: absolute, one per value
export interface ResStep { base: Map<string, ResValue>; universes: Map<string, Map<string, ResValue>> }
export interface Res { steps: ResStep[]; sections: Map<string, string>; perUniverse: Set<string> }

// Serpent prints a value as 1.23456E+00 and its relative error as 0.00123 or 1.2E-05.
const isError = (s: string) => /^\d\.\d{5}$|^\d\.\dE[+-]\d\d$/.test(s);

function values(raw: string): ResValue {
  const quoted = /^'(.*)'$/.exec(raw);
  if (quoted) return { nums: [], text: quoted[1].trim() };
  const words = raw.replace(/[[\]]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2 && words.length % 2 === 0 && words.every((w, i) => i % 2 === 0 || isError(w))) {
    const nums: number[] = [], errs: number[] = [];
    for (let i = 0; i < words.length; i += 2) { const v = Number(words[i]); nums.push(v); errs.push(Math.abs(v) * Number(words[i + 1])); }
    return { nums, errs };
  }
  return { nums: words.map(Number) };
}

export function parseRes(text: string): Res {
  const sections = new Map<string, string>(), perUniverse = new Set<string>();
  const steps: ResStep[] = [];
  let base = new Map<string, ResValue>(), own = new Map<string, ResValue>(), universe: string | undefined, section = "";
  // One block per step and universe; the values before GC_UNIVERSE_NAME repeat in each.
  const close = () => {
    if (!base.size) return;
    const same = (n: string) => String(steps.at(-1)!.base.get(n)?.nums) === String(base.get(n)?.nums);
    const last = steps.at(-1);
    const joins = last && universe !== undefined && last.universes.size > 0 && !last.universes.has(universe) && ["BURN_STEP", "COEF_IDX", "COEF_BRANCH"].every(same);
    if (joins) last.universes.set(universe!, own);
    else steps.push({ base, universes: new Map(universe === undefined ? [] : [[universe, own]]) });
  };
  for (const line of text.split("\n")) {
    if (line.startsWith("if (exist")) { close(); base = new Map(); own = new Map(); universe = undefined; continue; }
    if (line.startsWith("%")) { const m = /^%\s*(.*?)\s*:\s*$/.exec(line); if (m) section = m[1]; continue; }
    const m = /^([A-Za-z]\w*)\s*\(idx,\s*(?:\[[^\]]*\]|\d+)\s*\)\s*=\s*(.*?)\s*;\s*$/.exec(line);
    if (!m) continue;
    const v = values(m[2]);
    if (m[1] === "GC_UNIVERSE_NAME") { universe = v.text ?? String(v.nums[0]); continue; }
    if (!sections.has(m[1])) sections.set(m[1], section);
    if (universe === undefined) base.set(m[1], v); else { own.set(m[1], v); perUniverse.add(m[1]); }
  }
  close();
  return { steps, sections, perUniverse };
}

// ---------- blocks "NAME = [ ... ];" ----------

interface Block { rows: string[] }
function blocks(text: string): Map<string, Block> {
  const out = new Map<string, Block>();
  let cur: Block | undefined;
  for (const line of text.split("\n")) {
    if (cur) { if (/^\s*\]/.test(line)) cur = undefined; else if (line.trim()) cur.rows.push(line); continue; }
    const one = /^(\w+)\s*=\s*\[\s*(.+?)\s*\]\s*;/.exec(line);
    if (one) { out.set(one[1], { rows: [one[2]] }); continue; }
    const open = /^(\w+)\s*=\s*\[\s*$/.exec(line);
    if (open) { cur = { rows: [] }; out.set(open[1], cur); }
  }
  return out;
}
const numbers = (row: string) => row.split("%")[0].trim().split(/\s+/).filter(Boolean).map(Number);

export const DEP_VARS = ["ADENS", "MDENS", "MASS", "A", "H", "SF", "GSRC", "ING_TOX", "INH_TOX"] as const;
export interface Dep {
  names: string[];
  bu: number[]; days: number[];
  materials: Map<string, Set<string>>; // material -> its variables (VOLUME, BURNUP and DEP_VARS)
  row(material: string, variable: string, name?: string): number[] | undefined;
}

export function parseDep(text: string): Dep {
  const b = blocks(text);
  const names = (b.get("NAMES")?.rows ?? []).map((r) => r.replace(/'/g, "").trim());
  const materials = new Map<string, Set<string>>();
  const key = new RegExp(`^(?:MAT_(.+)|(TOT))_(VOLUME|BURNUP|${DEP_VARS.join("|")})$`);
  // Longest variable first: ING_TOX before a material called "x_ING".
  for (const k of b.keys()) {
    const m = key.exec(k);
    if (!m) continue;
    const mat = m[1] ?? "TOT";
    (materials.get(mat) ?? materials.set(mat, new Set()).get(mat)!).add(m[3]);
  }
  return {
    names, materials,
    bu: numbers(b.get("BU")?.rows[0] ?? ""), days: numbers(b.get("DAYS")?.rows[0] ?? ""),
    row(material, variable, name) {
      const rows = b.get(`${material === "TOT" ? "TOT" : `MAT_${material}`}_${variable}`)?.rows;
      const i = name === undefined ? 0 : names.indexOf(name);
      return rows && i >= 0 && rows[i] !== undefined ? numbers(rows[i]) : undefined;
    },
  };
}

export interface His { inactive: number; vars: Map<string, { rows: number[][]; triples: number }> }
// Each row: generation, then (value, running mean, relative error of the mean) for each quantity.
export function parseHis(text: string): His {
  const vars: His["vars"] = new Map();
  let inactive = 0;
  let cur: { rows: number[][]; triples: number } | undefined;
  for (const line of text.split("\n")) {
    const open = /^(\w+)\s*=\s*\[/.exec(line);
    if (open) { cur = { rows: [], triples: 0 }; if (open[1].startsWith("HIS_")) vars.set(open[1], cur); continue; }
    if (!cur) continue;
    if (/^\s*\]/.test(line)) { cur = undefined; continue; }
    if (/^\s*%.*active/i.test(line)) { inactive = cur.rows.length; continue; }
    const n = numbers(line);
    if (n.length < 2) continue;
    cur.rows.push(n);
    cur.triples = Math.max(cur.triples, Math.floor((n.length - 1) / 3));
  }
  return { inactive, vars };
}

export const DET_DIMS = ["E", "UNI", "CELL", "MAT", "LAT", "REA", "Z", "Y", "X"] as const;
export type DetDim = (typeof DET_DIMS)[number];
export interface Det {
  bins: number[][];      // one row per bin: an index per DET_DIMS, value, relative error
  size: Record<DetDim, number>;
  grids: Partial<Record<DetDim, { lo: number; hi: number; mid: number }[]>>;
  centres?: [number, number][]; // of a hex mesh, in the order of its bins
  round?: boolean;              // cylindrical or spherical mesh: X, Y, Z are not x, y, z
}

export function parseDet(text: string): Map<string, Det> {
  const b = blocks(text), out = new Map<string, Det>();
  for (const [k, block] of b) {
    if (!k.startsWith("DET")) continue;
    const rows = block.rows.map(numbers);
    if (!rows.length || rows[0].length < 12) continue; // a grid (3 columns) or mesh coordinates (2)
    const off = rows[0].length - 11;                   // columns before the energy bin
    const bins = rows.map((r) => r.slice(off));
    const size = {} as Det["size"];
    DET_DIMS.forEach((d, i) => { size[d] = bins.reduce((a, r) => Math.max(a, r[i]), 1); });
    const grids: Det["grids"] = {};
    for (const d of ["E", "X", "Y", "Z"] as const) {
      const g = b.get(k + d)?.rows.map(numbers);
      if (g?.length && g[0].length === 3) grids[d] = g.map(([lo, hi, mid]) => ({ lo, hi, mid }));
    }
    const centres = b.get(`${k}COORD`)?.rows.map(numbers).filter((r) => r.length === 2) as [number, number][] | undefined;
    out.set(k.slice(3), { bins, size, grids, ...(centres?.length ? { centres } : {}), ...(b.has(`${k}R`) || b.has(`${k}PHI`) ? { round: true } : {}) });
  }
  return stacked(out);
}

// dz makes equal bins only, so a profile over uneven heights is written as one detector per
// height (ax01, ax02...). Those that differ in the last number of the name and in z, with none
// over another, are also given as one detector with bins along z, before the first of them.
function stacked(dets: Map<string, Det>): Map<string, Det> {
  const sets = new Map<string, { name: string; d: Det; z: { lo: number; hi: number; mid: number } }[]>();
  for (const [name, d] of dets) {
    const z = d.grids.Z?.[0];
    if (d.bins.length !== 1 || d.round || !z || !/\d/.test(name) || Math.max(Math.abs(z.lo), Math.abs(z.hi)) > 1e30) continue;
    const key = JSON.stringify([name.replace(/\d+(?=\D*$)/, "#"), d.grids.E, d.grids.X, d.grids.Y]);
    (sets.get(key) ?? sets.set(key, []).get(key)!).push({ name, d, z });
  }
  const before = new Map<string, [string, Det]>();
  for (const s of sets.values()) {
    const first = s[0].name;
    s.sort((a, b) => a.z.lo - b.z.lo);
    if (s.length < 3 || s.some((p, i) => i > 0 && p.z.lo < s[i - 1].z.hi - 1e-3 * (p.z.hi - p.z.lo))) continue;
    const at = DET_DIMS.indexOf("Z"), bins = s.map((p, i) => p.d.bins[0].map((v, c) => (c === at ? i + 1 : v)));
    before.set(first, [`${s[0].name} … ${s.at(-1)!.name}`, { bins, size: { ...s[0].d.size, Z: s.length }, grids: { ...s[0].d.grids, Z: s.map((p) => p.z) } }]);
  }
  return before.size ? new Map([...dets].flatMap(([n, d]) => (before.has(n) ? [before.get(n)!, [n, d] as [string, Det]] : [[n, d] as [string, Det]]))) : dets;
}
