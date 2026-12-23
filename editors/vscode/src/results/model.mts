// Runs, the quantities they hold, and the points a chart needs.
//
// A quantity is named by a string, so a view can be saved and used on other runs:
//   res|IMP_KEFF|0          value 0 of a _res.m variable
//   res|INF_TOT|1|u12       the same for one group constant universe
//   dep|fuel|ADENS|U235     a _dep.m row (material, variable, nuclide)
//   his|HIS_IMP_KEFF|0|v    a _his.m quantity, v: each generation, m: running mean
//   det|spec                a detector of _det.m
//   run                     the number given to the run (500 ppm, 900 K...)
//   step, gen, bin:E        plain counters and detector axes

import { L } from "../../../../src/lang.ts";
import { transform, type Pt, type Transform } from "./math.mts";
import { DEP_VARS, DET_DIMS, parseDep, parseDet, parseHis, parseRes, type Dep, type Det, type DetDim, type His, type Res, type ResValue } from "./parse.mts";

export interface RunFiles { res?: string; dep?: string; his: string[]; det: string[] }
export interface RunInfo { id: string; folder: string; name: string; files: RunFiles } // id: path without _res.m
export interface Run extends RunInfo { label: string; param?: number; auto: { label: string; param?: number }; visible: boolean; res?: Res; dep?: Dep; his: Map<number, His>; det: Map<number, Map<string, Det>> }

export interface Quantity { id: string; label: string; group: string; unit?: string; about?: string; k?: boolean } // k: a multiplication factor

export interface Panel { ys: string[]; transform: Transform; log: boolean; fit: 0 | 1 | 2; lines: Line[]; range?: [number, number]; text?: Own }
// A name typed by the user for an axis, for as long as the axis shows the same thing (of).
export interface Own { of: string; text: string }
export interface Line { v: number; name: string }
export interface View {
  x: string; perRun: boolean; step: number; // step: from 0, -1 the last one
  sum?: boolean; // two detectors: compare their totals, not bin by bin
  join: boolean; relative: boolean; xLog: boolean; sigma: 0 | 1 | 2;
  lines: Line[]; panels: Panel[]; range?: [number, number]; reference?: string;
  title?: string; text?: Own; // text: of the X axis
  max?: boolean; min?: boolean; // mark the highest and the lowest point
}

// ---------- names ----------

export const RUN = L("Koşu", "Run"), SCAN = L("Parametre taraması", "Parameter scan");

const FAV = L("Sık kullanılan", "Often used");
// name -> label, unit, what it is
const KNOWN: Record<string, [string, string?, string?]> = {
  IMP_KEFF: ["keff (implicit)", , L("keff'in en düşük hatalı tahmini; çoğu zaman bunu kullan.", "The estimate of keff with the smallest error; use this one most of the time.")],
  ANA_KEFF: ["keff (analog)", , L("Doğrudan sayılan nötronlardan keff.", "keff from neutrons counted directly.")],
  COL_KEFF: ["keff (collision)"], ABS_KEFF: ["keff (absorption)"], ABS_KINF: ["kinf (absorption)"],
  INF_KINF: ["kinf (universe)"],
  ADJ_IFP_IMP_BETA_EFF: ["β_eff (IFP)", , L("Adjoint ağırlıklı delayed neutron fraction.", "Adjoint-weighted delayed neutron fraction.")],
  ADJ_NAUCHI_BETA_EFF: ["β_eff (Nauchi)"], ADJ_MEULEKAMP_BETA_EFF: ["β_eff (Meulekamp)"], FWD_ANA_BETA_ZERO: [L("β₀ (fiziksel)", "β₀ (physical)")],
  ADJ_IFP_GEN_TIME: ["Λ generation time (IFP)", "s"], ADJ_NAUCHI_GEN_TIME: ["Λ generation time (Nauchi)", "s"], ADJ_IFP_LIFETIME: ["Prompt lifetime (IFP)", "s"],
  CONVERSION_RATIO: ["Conversion ratio"],
  BURNUP: ["Burnup", "MWd/kgU"], BURN_DAYS: [L("Zaman", "Time"), L("gün", "days")], FIMA: ["FIMA"],
  TOT_POWER: [L("Güç", "Power"), "W"], TOT_POWDENS: [L("Güç yoğunluğu", "Power density"), "kW/g"], TOT_FLUX: [L("Flux (hacim integrali)", "Flux (volume integral)"), "cm/s"],
  TOT_FISSRATE: ["Fission rate", "1/s"], TOT_CAPTRATE: ["Capture rate", "1/s"], TOT_ABSRATE: ["Absorption rate", "1/s"], TOT_LEAKRATE: ["Leakage rate", "1/s"],
  TOT_ACTIVITY: [L("Aktivite", "Activity"), "Bq"], TOT_DECAY_HEAT: ["Decay heat", "W"],
  RUNNING_TIME: [L("Koşu süresi", "Running time"), L("dakika", "minutes")], TRANSPORT_CYCLE_TIME: [L("Transport süresi", "Transport time"), L("dakika", "minutes")],
  NUBAR: [L("ν (fission başına nötron)", "ν (neutrons per fission)")], FISSE: [L("Fission enerjisi", "Fission energy"), "MeV"], ANA_EALF: ["EALF", "MeV"], ANA_AFGE: ["AFGE", "MeV"],
  SIX_FF_ETA: ["η (six-factor)"], SIX_FF_F: ["f (six-factor)"], SIX_FF_P: ["p (six-factor)"], SIX_FF_EPSILON: ["ε (six-factor)"], SIX_FF_LF: ["P_FNL (six-factor)"], SIX_FF_LT: ["P_TNL (six-factor)"],
};
const FAVOURITES = ["IMP_KEFF", "ANA_KEFF", "ABS_KINF", "ADJ_IFP_IMP_BETA_EFF", "ADJ_NAUCHI_BETA_EFF", "ADJ_IFP_GEN_TIME", "CONVERSION_RATIO", "TOT_POWDENS", "TOT_DECAY_HEAT"];
const HIDDEN = new Set(["MICRO_E", "MACRO_E", "MICRO_NG", "MACRO_NG", "OMP_HISTORY_PROFILE", "INF_MICRO_FLX", "B1_MICRO_FLX", "DEBUG", "SEED", "CPU_MHZ"]);
const DEP_NAMES: Record<string, [string, string]> = {
  ADENS: [L("atom yoğunluğu", "atomic density"), "1/(b·cm)"], MDENS: [L("kütle yoğunluğu", "mass density"), "g/cm³"], MASS: [L("kütle", "mass"), "g"], A: [L("aktivite", "activity"), "Bq"], H: ["decay heat", "W"],
  SF: ["spontaneous fission", "1/s"], GSRC: [L("foton kaynağı", "photon source"), "1/s"], ING_TOX: [L("yutma toksisitesi", "ingestion toxicity"), "Sv"], INH_TOX: [L("soluma toksisitesi", "inhalation toxicity"), "Sv"],
  VOLUME: [L("hacim", "volume"), "cm³"], BURNUP: ["burnup", "MWd/kgU"],
};
const HIS_NAMES: Record<string, string> = {
  HIS_IMP_KEFF: "keff (implicit)", HIS_ANA_KEFF: "keff (analog)", HIS_COL_KEFF: "keff (collision)", HIS_ENTR_SPT: L("Shannon entropy (nötron sayısı)", "Shannon entropy (number of neutrons)"), HIS_ENTR_SWG: L("Shannon entropy (ağırlık)", "Shannon entropy (weight)"),
  HIS_MEAN_POP_SIZE: L("Popülasyon", "Population"), HIS_MEAN_POP_WGT: L("Popülasyon ağırlığı", "Population weight"), HIS_TRANSPORT_RUNTIME: L("Transport süresi", "Transport time"), HIS_TRANSPORT_CPU_USAGE: L("CPU kullanımı", "CPU use"), HIS_ITER_VAL: L("İterasyon değeri", "Iteration value"),
};
export const DIM_NAMES: Record<DetDim, [string, string?]> = { E: [L("Enerji", "Energy"), "MeV"], UNI: [L("Universe bini", "Universe bin")], CELL: [L("Cell bini", "Cell bin")], MAT: [L("Malzeme bini", "Material bin")], LAT: [L("Lattice konumu", "Lattice position")], REA: [L("Response bini", "Response bin")], Z: ["z", "cm"], Y: ["y", "cm"], X: ["x", "cm"] };

// What value i of a variable is.
function part(name: string, i: number, n: number): string {
  if (n === 1) return "";
  if (/BETA|_LAMBDA$/.test(name)) return i ? `, ${L("grup", "group")} ${i}` : L(", toplam", ", total");
  if (n === 3 && /KEFF|GEN_TIME|LIFETIME|SLOW_TIME|THERM_TIME/.test(name)) return ["", ", prompt", ", delayed"][i];
  if (n === 3 && /^TOT_/.test(name)) return [L(", toplam", ", total"), L(", yanan malzemeler", ", burned materials"), L(", yanmayan malzemeler", ", other materials")][i];
  if (name === "BURNUP") return ["", L(", gerçekleşen", ", actual")][i] ?? ` [${i + 1}]`;
  if (/_(FISS|CAPT)$/.test(name) && n === 2 && !/^(INF|B1)_/.test(name)) return [" (rate)", L(" (payı)", " (fraction)")][i];
  if (/^(INF|B1)_SP?\d$/.test(name)) { const g = Math.round(Math.sqrt(n)); if (g * g === n) return `, g${Math.floor(i / g) + 1}→g${(i % g) + 1}`; }
  if (/^(INF|B1)_/.test(name)) return `, g${i + 1}`;
  return ` [${i + 1}]`;
}
const isK = (name: string) => /K(EFF|INF)$/.test(name);
const nameOf = (n: string) => KNOWN[n]?.[0] ?? n;

// ---------- catalogue ----------

// Every quantity of the given runs, favourites first.
export function catalogue(runs: Run[]): Quantity[] {
  const out = new Map<string, Quantity>();
  const add = (q: Quantity) => { if (!out.has(q.id)) out.set(q.id, q); };
  const res: [string, number, string | undefined, string][] = [];
  for (const run of runs) {
    if (!run.res) continue;
    const { steps, sections } = run.res;
    const seen = new Set<string>();
    for (const s of steps) {
      const scan = (vars: Map<string, ResValue>, uni?: string) => {
        for (const [name, v] of vars) {
          if (HIDDEN.has(name)) continue;
          v.nums.forEach((x, i) => {
            const id = `res|${name}|${i}${uni === undefined ? "" : `|${uni}`}`;
            // Values that are zero everywhere (B1 when it is off) only fill the list.
            if (x !== 0 && Number.isFinite(x) && !seen.has(id)) { seen.add(id); res.push([name, i, uni, sections.get(name) ?? ""]); }
          });
        }
      };
      scan(s.base);
      for (const [u, vars] of s.universes) scan(vars, u);
    }
  }
  const sizeOf = (name: string, uni?: string) => {
    for (const r of runs) for (const s of r.res?.steps ?? []) { const v = (uni === undefined ? s.base : s.universes.get(uni))?.get(name); if (v) return v.nums.length; }
    return 1;
  };
  const resItem = ([name, i, uni, section]: (typeof res)[number], group?: string) => add({
    id: `res|${name}|${i}${uni === undefined ? "" : `|${uni}`}`, label: `${nameOf(name)}${part(name, i, sizeOf(name, uni))}${uni === undefined ? "" : ` · u ${uni}`}`,
    group: group ?? (uni === undefined ? section : `Group constants: ${section}`), unit: KNOWN[name]?.[1], about: [KNOWN[name] ? name : "", KNOWN[name]?.[2] ?? ""].filter(Boolean).join(" · "), k: isK(name) && (i === 0 || name !== "ANA_KEFF"),
  });
  for (const f of FAVOURITES) for (const r of res) if (r[0] === f && r[1] === 0) resItem(r, FAV);
  for (const run of runs) for (const h of run.his.values()) for (const [name, v] of h.vars) for (let i = 0; i < v.triples; i++) {
    if (v.rows.every((r) => r[1 + 3 * i] === 0)) continue;
    const what = /ENTR/.test(name) ? ["", ", x", ", y", ", z"][i] ?? ` [${i + 1}]` : part(name, i, v.triples);
    const base = `${HIS_NAMES[name] ?? name}${what}`;
    add({ id: `his|${name}|${i}|v`, label: base, group: L("Generation geçmişi (_his)", "Generation history (_his)"), k: isK(name) });
    add({ id: `his|${name}|${i}|m`, label: `${base}${L(", kümülatif ortalama", ", cumulative mean")}`, group: L("Generation geçmişi (_his)", "Generation history (_his)"), k: isK(name) });
  }
  for (const run of runs) for (const dets of run.det.values()) for (const [name, d] of dets) {
    const dims = DET_DIMS.filter((x) => d.size[x] > 1).map((x) => `${DIM_NAMES[x][0]}: ${d.size[x]}`).join(", ");
    add({ id: `det|${name}`, label: name, group: L("Detector'lar (_det)", "Detectors (_det)"), about: dims || L("tek bin", "single bin") });
  }
  for (const r of res) resItem(r);
  for (const run of runs) {
    if (!run.dep) continue;
    for (const [mat, vars] of run.dep.materials) {
      const m = mat === "TOT" ? L("Toplam", "Total") : mat, group = `Burnup: ${m} (_dep)`;
      for (const v of vars) {
        const [label, unit] = DEP_NAMES[v] ?? [v, undefined];
        if (v === "VOLUME" || v === "BURNUP") add({ id: `dep|${mat}|${v}`, label: `${m} ${label}`, group, unit });
        else for (const n of run.dep.names) if (n !== "lost") add({ id: `dep|${mat}|${v}|${n}`, label: `${n === "total" ? L("toplam", "total") : n} ${label} · ${m}`, group, unit });
      }
    }
  }
  return [...out.values()];
}

// Axes that are not in the catalogue have a name too.
export function quantity(list: Map<string, Quantity>, id: string): Quantity {
  const bin = id.startsWith("bin:") ? DIM_NAMES[id.slice(4) as DetDim] : undefined;
  const label = id === "gen" ? "Generation" : id === "step" ? L("Burnup adımı", "Burnup step") : id === "run" ? RUN : bin ? bin[0] : id.split("|").slice(1).join(" ");
  return list.get(id) ?? { id, label, group: "", unit: bin?.[1] };
}

// ---------- axes ----------

// What one point of the chart is: a burnup step, a run, a generation, a bin of one
// detector against its own axis (det), or the same bin of two detectors (bins).
export type Domain = "steps" | "runs" | "gen" | "det" | "bins";
const isDet = (id: string) => id.startsWith("det|"), isHis = (id: string) => id.startsWith("his|"), isBin = (id: string) => id.startsWith("bin:");
const bins = (runs: Run[], id: string) => { for (const r of runs) for (const m of r.det.values()) { const d = m.get(id.slice(4)); if (d) return d.bins.length; } return 0; };
export function domainOf(view: View, runs: Run[]): Domain {
  const { x } = view, ys = view.panels.flatMap((p) => p.ys);
  if (x === "gen" || (isHis(x) && !view.perRun)) return "gen";
  if (isBin(x) || (isDet(x) && ys.some(isBin))) return "det";
  if (x === "run" || view.perRun) return "runs";
  return isDet(x) && !view.sum && bins(runs, x) > 1 && ys.some((y) => isDet(y) && bins(runs, y) > 1) ? "bins" : "steps";
}
// The quantities that go straight with the X axis chosen; they are listed first.
export const fits = (domain: Domain, id: string) => (domain === "gen" ? isHis(id) : domain === "det" || domain === "bins" ? isDet(id) : !isHis(id));
// The bins of this detector are added up in the chart.
export const summed = (view: View, id: string, runs: Run[]) => isDet(id) && ["steps", "runs"].includes(domainOf(view, runs)) && bins(runs, id) > 1;
export function axisLabel(x: string, list: Map<string, Quantity>, paramName: string): string {
  if (x === "run") return paramName;
  const q = quantity(list, x);
  return q.unit ? `${q.label} (${q.unit})` : q.label;
}

// ---------- points ----------

// All bins of a detector together.
const totals = new WeakMap<Det, { v: number; e: number }>();
function total(d: Det): { v: number; e: number } {
  let t = totals.get(d);
  if (!t) totals.set(d, t = { v: d.bins.reduce((a, b) => a + b[9], 0), e: Math.sqrt(d.bins.reduce((a, b) => a + (b[9] * b[10]) ** 2, 0)) });
  return t;
}

// One value per burnup step.
function stepValues(run: Run, id: string): { v: number; e?: number }[] | undefined {
  const [kind, a, b, c] = id.split("|");
  if (kind === "det") {
    // One _det file per burnup step; a missing file leaves a gap.
    const dets = [...run.det].filter(([, m]) => m.has(id.slice(4)));
    if (!dets.length) return;
    const out = Array.from({ length: Math.max(...run.det.keys()) + 1 }, (): { v: number; e?: number } => ({ v: NaN }));
    for (const [n, m] of dets) out[n] = total(m.get(id.slice(4))!);
    return out;
  }
  if (id === "step") return (run.res?.steps ?? run.dep?.bu ?? []).map((_, i) => ({ v: i }));
  if (kind === "res") {
    const list = run.res?.steps.map((s) => (c === undefined ? s.base : s.universes.get(c))?.get(a));
    if (!list?.some((x) => x?.nums[Number(b)] !== undefined)) {
      // Without a _res.m the two burnup axes are also in _dep.m.
      if (!run.res && run.dep && b === "0" && (a === "BURNUP" || a === "BURN_DAYS")) return (a === "BURNUP" ? run.dep.bu : run.dep.days).map((v) => ({ v }));
      return;
    }
    return list.map((x) => ({ v: x?.nums[Number(b)] ?? NaN, e: x?.errs?.[Number(b)] }));
  }
  if (kind === "dep") return run.dep?.row(a, b, c)?.map((v) => ({ v }));
}

// Points, or why there are none; fix: a change of the view that would draw them.
export interface Fix { x?: string; sum?: boolean; perRun?: boolean }
interface Found { pts: Pt[]; why?: string; fix?: Fix }
const none = (why: string, fix?: Fix): Found => ({ pts: [], why, fix });
const plain = (id: string) => quantity(new Map(), id).label;

// Why a run has no value of a quantity where every point is a step or a run.
function missing(run: Run, id: string): Found {
  if (isHis(id) || id === "gen") return none(L("her generation için bir değeri var, burnup adımı ya da koşu için yok", "it has a value for each generation, not for a burnup step or a run"), { x: "gen" });
  if (isBin(id)) return none(L("bu bir detector ekseni; karşısına bir detector gerekir", "this is a detector axis; it needs a detector on the other axis"));
  if (id === "run") return none(L("her koşu için tek değeri var", "it has one value for each run"), { perRun: true });
  if (isDet(id)) return none(run.files.det.length ? L("bu detector bu koşuda yok", "this run has no such detector") : L("bu koşunun _det dosyası yok", "this run has no _det file"));
  if (id.startsWith("dep|") && !run.dep) return none(L("bu koşunun _dep.m dosyası yok", "this run has no _dep.m file"));
  return none(!run.res && !run.dep ? L("bu koşunun _res.m dosyası yok", "this run has no _res.m file") : L("bu koşunun çıktısında yok", "it is not in the output of this run"));
}

function stepPoints(run: Run, x: string, y: string): Found {
  const ys = y === "run" ? undefined : stepValues(run, y);
  let xs = stepValues(run, x);
  if (!ys) return missing(run, y);
  if (!xs) return missing(run, x);
  if (xs.length !== ys.length && run.dep) {
    // _res.m has more entries (branches): use the axis of _dep.m for its own rows.
    const own = x === "res|BURNUP|0" ? run.dep.bu : x === "res|BURN_DAYS|0" ? run.dep.days : undefined;
    if (own?.length === ys.length) xs = own.map((v) => ({ v }));
  }
  if (xs.length !== ys.length) return none(L(`adım sayıları tutmuyor: X'te ${xs.length}, Y'de ${ys.length} adım var`, `the numbers of steps do not match: ${xs.length} on X, ${ys.length} on Y`), { perRun: true });
  // Against burnup or time the place on X already says which step it is.
  const named = !["step", "res|BURNUP|0", "res|BURN_DAYS|0"].includes(x) && ys.length > 1;
  const pts = ys.map((p, i): Pt => ({ x: xs[i].v, y: p.v, e: p.e, ...(xs[i].e ? { ex: xs[i].e } : {}), ...(named ? { tag: L(`adım ${i}`, `step ${i}`) } : {}) })).filter((p) => Number.isFinite(p.x + p.y));
  const lost = ys.length - pts.length;
  return { pts, why: lost ? L(`${ys.length} adımın ${lost} tanesinde değer yok`, `${lost} of ${ys.length} steps have no value`) : undefined };
}

const pick = <T,>(list: T[], step: number) => list[step < 0 ? list.length - 1 : Math.min(step, list.length - 1)];

function genPoints(run: Run, x: string, y: string, step: number): Found {
  if (x === y && x === "gen") return none(L("iki eksende de generation var", "both axes are the generation"));
  for (const id of [x, y]) if (id !== "gen" && !isHis(id)) return none(L(`${id === y ? "" : "X'teki büyüklüğün "}her generation için değeri yok`, `${id === y ? "it" : "the quantity on X"} has no value for each generation`), run.res && id === y && isHis(x) ? undefined : { x: byDefault(run) });
  const h = run.his.get(pick([...run.his.keys()].sort((a, b) => a - b), step));
  if (!h) return none(L("bu koşunun _his dosyası yok", "this run has no _his file"));
  const read = (id: string): { v: number; e?: number }[] | undefined => {
    const [, name, i, how] = id.split("|"), k = 1 + 3 * Number(i);
    return h.vars.get(name)?.rows.map((r) => (how === "m" ? { v: r[k + 1], e: Math.abs(r[k + 1]) * r[k + 2] } : { v: r[k] }));
  };
  const xs = x === "gen" ? undefined : read(x), ys = y === "gen" ? undefined : read(y), n = (ys ?? xs)?.length;
  if ((x !== "gen" && !xs) || (y !== "gen" && !ys) || n === undefined) return none(L("bu koşunun _his dosyasında yok", "it is not in the _his file of this run"));
  if (xs && ys && xs.length !== ys.length) return none(L(`generation sayıları tutmuyor: X'te ${xs.length}, Y'de ${ys.length}`, `the numbers of generations do not match: ${xs.length} on X, ${ys.length} on Y`));
  const mean = [x, y].some((id) => id.endsWith("|m"));
  return { pts: Array.from({ length: n }).flatMap((_, i): Pt[] => {
    const a = xs?.[i], b = ys?.[i], p: Pt = { x: a ? a.v : i + 1, y: b ? b.v : i + 1, ...(b?.e === undefined ? {} : { e: b.e }), ...(a?.e ? { ex: a.e } : {}), ...(a && b ? { i, tag: `generation ${i + 1}` } : {}) };
    // The running mean starts over with the active generations: a break in the line.
    return mean && i === h.inactive && i > 0 ? [{ ...p, x: a ? p.x : i + 0.5, y: NaN }, p] : [p];
  }) };
}
const byDefault = (run: Run) => ((run.res?.steps.length ?? 0) > 1 ? "res|BURNUP|0" : "step");

const dimsOf = (d: Det) => DET_DIMS.filter((x) => d.size[x] > 1).map((x) => `${DIM_NAMES[x][0]} ${d.size[x]}`).join(" × ") || L("tek bin", "single bin");
const detAt = (run: Run, id: string, step: number) => run.det.get(pick([...run.det.keys()].sort((a, b) => a - b), step))?.get(id.slice(4));

// Why the bins of two detectors are not the same ones; nothing when they are.
function binsApart(a: Det, b: Det): string | undefined {
  if (a.bins.length !== b.bins.length || DET_DIMS.some((d) => a.size[d] !== b.size[d])) return L(`bin'ler tutmuyor: X'te ${dimsOf(a)}, Y'de ${dimsOf(b)}`, `the bins do not match: ${dimsOf(a)} on X, ${dimsOf(b)} on Y`);
  const near = (p: number, q: number) => Math.abs(p - q) <= 1e-4 * Math.max(Math.abs(p), Math.abs(q));
  for (const d of ["E", "X", "Y", "Z"] as const) {
    const g = a.grids[d], h = b.grids[d];
    if (a.size[d] > 1 && g && h && g.some((c, i) => !h[i] || !near(c.lo, h[i].lo) || !near(c.hi, h[i].hi))) return L(`bin sayısı aynı ama ${DIM_NAMES[d][0]} sınırları farklı`, `the number of bins is the same, but the limits of ${DIM_NAMES[d][0]} differ`);
  }
}

// The same bin of two detectors.
function binPoints(run: Run, x: string, y: string, step: number): Found {
  if (!isDet(y)) return none(L("bin başına değeri yok; X'teki detector'ın toplamıyla çizilebilir", "it has no value for each bin; it can be drawn against the total of the detector on X"), { sum: true });
  const a = detAt(run, x, step), b = detAt(run, y, step);
  if (!a || !b) return missing(run, a ? y : x);
  const apart = binsApart(a, b);
  if (apart) return none(apart, { sum: true });
  const key = (r: number[]) => r.slice(0, 9).join(), of = new Map(a.bins.map((r) => [key(r), r]));
  return { pts: b.bins.flatMap((r, i): Pt[] => {
    const q = of.get(key(r));
    return q ? [{ x: q[9], y: r[9], e: r[9] * r[10], ex: q[9] * q[10], i, tag: DET_DIMS.filter((d) => b.size[d] > 1).map((d) => `${DIM_NAMES[d][0]} ${r[DET_DIMS.indexOf(d)]}`).join(", ") }] : [];
  }).sort((p, q) => p.x - q.x) };
}

function detPoints(run: Run, x: string, y: string, step: number, per?: Transform): Found {
  if (isDet(x) && isBin(y)) { const f = detPoints(run, y, x, step); return { ...f, pts: f.pts.map((p) => ({ x: p.y, y: p.x, ex: p.e })) }; }
  if (!isDet(y)) return none(isBin(y) ? L("iki eksende de detector bin'leri var; birine bir detector seç", "both axes are detector bins; choose a detector for one of them") : L("detector değil, X'teki eksende değeri yok", "it is not a detector and has no values along the X axis"), isBin(y) ? undefined : { x: byDefault(run) });
  const det = detAt(run, y, step);
  const dim = x.slice(4) as DetDim, col = DET_DIMS.indexOf(dim);
  if (!det) return missing(run, y);
  if (det.size[dim] < 2 && dim !== "E") { const own = DET_DIMS.find((d) => det.size[d] > 1); return none(L(`${plain(x)} ekseninde bin'i yok (${dimsOf(det)})`, `it has no bins along ${plain(x)} (${dimsOf(det)})`), { x: own ? `bin:${own}` : byDefault(run) }); }
  // The other dimensions are summed.
  const sum = new Map<number, [number, number]>();
  for (const b of det.bins) {
    const s = sum.get(b[col]) ?? sum.set(b[col], [0, 0]).get(b[col])!;
    s[0] += b[9]; s[1] += (b[9] * b[10]) ** 2;
  }
  const g = det.grids[dim];
  return { pts: [...sum].sort((a, b) => a[0] - b[0]).map(([i, [v, var2]]) => {
    const bin = g?.[i - 1], w = per === "leth" && bin && bin.lo > 0 ? Math.log(bin.hi / bin.lo) : per === "cm" && bin && dim !== "E" ? bin.hi - bin.lo : 1;
    return { x: bin ? (dim === "E" && bin.lo > 0 ? Math.sqrt(bin.lo * bin.hi) : bin.mid) : i, y: v / w, e: Math.sqrt(var2) / w };
  }) };
}

function raw(run: Run, view: View, domain: Domain, y: string, per?: Transform): Found {
  const { x, step } = view;
  if (domain === "gen") return genPoints(run, x, y, step);
  if (domain === "det") return detPoints(run, x, y, step, per);
  if (domain === "bins") return binPoints(run, x, y, step);
  if (domain === "runs") {
    const one = (id: string) => { if (id === "run") return run.param === undefined ? undefined : { v: run.param, e: undefined }; const v = stepValues(run, id); return v?.length ? pick(v, step) : undefined; };
    const a = one(x), b = one(y);
    if (!a || !b) { const id = b ? x : y; return id === "run" ? none(L("soldaki listede bu koşunun değeri boş", "this run has no value in the list on the left")) : missing(run, id); }
    return Number.isFinite(a.v + b.v) ? { pts: [{ x: a.v, y: b.v, e: b.e, ...(a.e ? { ex: a.e } : {}), tag: run.label }] } : none(L("bu adımda değeri yok", "it has no value at this step"));
  }
  const found = stepPoints(run, x, y), first = found.pts[0]?.x;
  return view.relative && found.pts.length ? { ...found, pts: found.pts.map((p) => ({ ...p, x: p.x - first })) } : found;
}

export interface Series { key: string; run?: Run; y: string; pts: Pt[]; scatter?: boolean } // no run: points of many runs in one line; scatter: points in no order
export interface Issue { y: string; runs: string[]; why: string; fix?: Fix }
// issues: what could not be drawn, and why, is added to it.
export function series(view: View, panel: Panel, runs: Run[], issues: Issue[] = []): Series[] {
  const shown = runs.filter((r) => r.visible), domain = domainOf(view, runs);
  const ref = runs.find((r) => r.id === view.reference);
  return panel.ys.flatMap((y): Series[] => {
    const refPts = ref ? raw(ref, view, domain, y).pts : undefined;
    const tell = (run: Run, why: string, fix?: Fix) => {
      const same = issues.find((i) => i.y === y && i.why === why);
      if (same) same.runs.push(run.label); else issues.push({ y, runs: [run.label], why, fix });
    };
    const t = (run: Run) => {
      const found = raw(run, view, domain, y, panel.transform), pts = transform(panel.transform, found.pts, refPts);
      if (found.why) tell(run, found.why, found.fix);
      else if (!found.pts.length) tell(run, L("çizilecek değer yok", "there is no value to draw"));
      else if (!pts.length) tell(run, L("referans koşunun bu X değerlerinde sonucu yok, fark alınamıyor", "the reference run has no result at these X values, so there is no difference to take"));
      // The reference differs from itself by exactly nothing.
      return run === ref && ["drho", "diff", "pct"].includes(panel.transform) ? pts.map((p) => ({ ...p, e: undefined })) : pts;
    };
    if (domain === "runs") return [{ key: `*|${y}`, y, pts: shown.flatMap(t).sort((a, b) => a.x - b.x) }];
    if (view.join && domain === "steps") {
      const parts = shown.map(t).filter((p) => p.length).sort((a, b) => a[0].x - b[0].x);
      return [{ key: `*|${y}`, y, pts: parts.flatMap((p, i) => (i ? [{ x: p[0].x, y: NaN }, ...p] : p)) }];
    }
    return shown.map((run) => { const pts = t(run); return { key: `${run.id}|${y}`, run, y, pts, ...(pts[0]?.i === undefined ? {} : { scatter: true }) }; });
  }).filter((s) => s.pts.length);
}

// Generations before this one are inactive; drawn as a line when all runs agree.
export function activeStart(view: View, runs: Run[]): number | undefined {
  if (view.x !== "gen") return;
  const all = new Set(runs.filter((r) => r.visible && r.his.size).map((r) => [...r.his.values()][0].inactive));
  const n = [...all][0];
  return all.size === 1 && n > 0 ? n + 0.5 : undefined;
}

// ---------- runs ----------

const NUMBER = /(^|[^\w.,]|[A-Za-z_]-?|_)([-+]?\d+(?:[.,]\d+)?)(?:\s*|_)([A-Za-z%°µ]*)/;
// Names the runs by the parts of their paths that differ, and reads the number a
// scan is named after (Boron worth/500 ppm, T-1500, cycle07).
export function nameRuns(infos: RunInfo[]): { labels: string[]; params: (number | undefined)[]; paramName: string } {
  const paths = infos.map((r) => [...r.folder.split(/[\\/]/).filter(Boolean), r.name]);
  const depth = Math.max(0, ...paths.map((p) => p.length));
  // Aligned from the end: the file name with the file name, its folder with the folder.
  const differ = Array.from({ length: depth }, (_, k) => k).filter((k) => new Set(paths.map((p) => p.at(-1 - k))).size > 1).reverse();
  const labels = infos.map((r, i) => (infos.length === 1 || !differ.length ? r.name : differ.map((k) => paths[i].at(-1 - k)).filter(Boolean).join(" / ")));
  const none = { labels, params: infos.map(() => undefined), paramName: RUN };
  if (infos.length < 2) return none;
  // The innermost part in which every run has its own number.
  for (const k of [...differ].reverse()) {
    const found = paths.map((p) => NUMBER.exec(p.at(-1 - k) ?? ""));
    if (!found.every(Boolean)) continue;
    const params = found.map((m) => Math.abs(Number(m![2].replace(",", "."))) * (/^-/.test(m![2]) && !/[A-Za-z_]$/.test(m![1]) ? -1 : 1));
    if (new Set(params).size !== params.length) continue;
    const units = new Set(found.map((m) => m![3]));
    const before = new Set(paths.map((p, i) => (p.at(-1 - k) ?? "").slice(0, found[i]!.index + found[i]![1].length).replace(/[-_\s]+$/, "")));
    const unit = units.size === 1 ? [...units][0] : "", word = before.size === 1 ? [...before][0] : "";
    return { labels, params, paramName: { ppm: L("Bor (ppm)", "Boron (ppm)"), K: L("Sıcaklık (K)", "Temperature (K)"), pcm: L("Reaktivite (pcm)", "Reactivity (pcm)"), cm: L("Konum (cm)", "Position (cm)") }[unit] ?? (word || unit || RUN) };
  }
  return none;
}

export function load(run: Run, file: string, text: string): void {
  const n = Number(/(\d+)\.m$/.exec(file)?.[1] ?? 0);
  if (file === run.files.res) run.res = parseRes(text);
  else if (file === run.files.dep) run.dep = parseDep(text);
  else if (run.files.his.includes(file)) run.his.set(n, parseHis(text));
  else if (run.files.det.includes(file)) run.det.set(n, parseDet(text));
}

// ---------- ready views ----------

// Cycles that follow each other: every run starts at the burnup where the one before it ended.
export function consecutive(runs: Run[]): boolean {
  const ends = runs.map((r) => stepValues(r, "res|BURNUP|0")?.map((p) => p.v).filter(Number.isFinite) ?? []).filter((b) => b.length > 1).map((b) => [b[0], b.at(-1)!]).sort((a, b) => a[0] - b[0]);
  return ends.length > 1 && ends.every((e, i) => !i || Math.abs(e[0] - ends[i - 1][1]) < 0.02 * (e[1] - e[0]));
}

const panel = (ys: string[], p: Partial<Panel> = {}): Panel => ({ ys, transform: "value", log: false, fit: 0, lines: [], ...p });
const view = (x: string, panels: Panel[], v: Partial<View> = {}): View => ({ x, perRun: false, step: -1, join: false, relative: false, xLog: false, sigma: 1, lines: [], panels, ...v });
// group: the heading it stands under in the list.
export interface Preset { name: string; about: string; view: View; group: string }
export function presets(runs: Run[], list: Map<string, Quantity>): Preset[] {
  const out: Preset[] = [], has = (id: string) => list.has(id), first = (...ids: string[]) => ids.find(has);
  const add = (group: string, name: string, about: string, v: View) => out.push({ group, name, about, view: v });
  const REACT = L("Reaktivite", "Reactivity"), FUEL = L("Yakıt ve burnup", "Fuel and burnup"), DETS = L("Detector'lar", "Detectors"), CHECK = L("Kontrol", "Checks");
  const k = first("res|IMP_KEFF|0", "res|ANA_KEFF|0"), beta = first("res|ADJ_IFP_IMP_BETA_EFF|0", "res|ADJ_NAUCHI_BETA_EFF|0", "res|ADJ_MEULEKAMP_BETA_EFF|0"), life = first("res|ADJ_IFP_GEN_TIME|0", "res|ADJ_NAUCHI_GEN_TIME|0");
  const BU = "res|BURNUP|0", burnt = runs.some((r) => (r.res?.steps.length ?? 0) > 1 && has(BU));
  const scan = runs.filter((r) => r.param !== undefined).length > 1;
  const reference = runs[0]?.id, joined: Partial<View> = { join: consecutive(runs) };
  // What the runs are drawn against: burnup, or the value that tells them apart.
  const x = burnt ? BU : scan ? "run" : undefined, how = burnt ? joined : {};
  const by = burnt ? "burnup" : L("tarama", "scan");
  const one: Line = { v: 1, name: L("kritik", "critical") }, zero: Line = { v: 0, name: L("kritik", "critical") };
  if (k && burnt) {
    add(REACT, "keff – burnup", L("keff'in burnup ile değişimi; çizgi keff = 1'i nerede kestiğini söyler.", "keff against burnup; the line tells where it crosses keff = 1."), view(BU, [panel([k], { lines: [one] }), ...(beta ? [panel([beta])] : [])], joined));
    add(REACT, L("Reaktivite – burnup", "Reactivity – burnup"), L("ρ, pcm olarak. 0'ı kestiği burnup, cycle'ın bittiği yerdir.", "ρ in pcm. The burnup where it crosses 0 is where the cycle ends."), view(BU, [panel([k], { transform: "rho", lines: [zero] })], joined));
    if (runs.length > 1) add(REACT, L("Cycle'lar üst üste", "Cycles on top of each other"), L("Her koşu kendi başından sayılır.", "Each run is counted from its own start."), view(BU, [panel([k], { lines: [one] })], { relative: true }));
  }
  if (k && scan) add(REACT, SCAN, L("Her koşudan bir nokta. Altta reaktivite ve doğrunun eğimi (ör. pcm/ppm, pcm/K).", "One point per run. Below, the reactivity and the slope of the line (e.g. pcm/ppm, pcm/K)."), view("run", [panel([k]), panel([k], { transform: "rho", fit: 1 })]));
  if (k && runs.length > 1) add(REACT, L("Referansa göre Δρ", "Δρ from the reference"), L("Her koşunun referans koşudan reaktivite farkı, pcm.", "Reactivity difference of each run from the reference run, pcm."), view(burnt ? BU : scan ? "run" : "step", [panel([k], { transform: "drho", lines: [{ v: 0, name: L("referans", "reference") }] })], { reference, relative: burnt && consecutive(runs) }));
  if (x && beta && life) add(REACT, `β_eff, Λ – ${by}`, L("Kinetik parametreler: üstte delayed neutron fraction, altta generation time.", "Kinetic parameters: the delayed neutron fraction above, the generation time below."), view(x, [panel([beta]), panel([life])], how));
  const six = ["ETA", "F", "P", "EPSILON"].map((n) => `res|SIX_FF_${n}|0`).filter(has);
  if (x && six.length > 1) add(REACT, `${L("Six-factor çarpanları", "Six factors")} – ${by}`, L("η, f, p, ε: keff'in neden değiştiğini gösterir, ör. borla f düşer.", "η, f, p, ε: they show why keff changes, e.g. boron lowers f."), view(x, [panel(six)], how));

  if (burnt) {
    const mass = ["U235", "Pu239", "Pu240", "Pu241"].map((n) => `dep|TOT|MASS|${n}`).filter(has);
    if (mass.length) add(FUEL, L("Uranyum ve plütonyum kütlesi", "Uranium and plutonium mass"), L("U-235 tükenirken plütonyumun birikmesi, bütün yanan malzemelerin toplamı.", "U-235 being used up while plutonium builds up, in all burned materials together."), view(BU, [panel(mass)], joined));
    const poison = ["Xe135", "Sm149"].map((n) => ["ADENS", "MASS"].map((v) => `dep|TOT|${v}|${n}`).find(has)).filter((id) => id !== undefined);
    if (poison.length) add(FUEL, L("Xe-135 ve Sm-149", "Xe-135 and Sm-149"), L("Zehirlerin birikmesi; ilk adımlardaki ani artış keff'in baştaki düşüşünü açıklar.", "Build-up of the poisons; the quick rise in the first steps explains the early drop of keff."), view(BU, poison.map((id) => panel([id])), joined));
    if (has("res|CONVERSION_RATIO|0")) add(FUEL, L("Conversion ratio – burnup", "Conversion ratio – burnup"), L("1'in üstünde yeni fisil madde tükenenden çok üretiliyor.", "Above 1, more fissile material is made than used."), view(BU, [panel(["res|CONVERSION_RATIO|0"])], joined));
    const heat = ["res|TOT_DECAY_HEAT|0", "res|TOT_ACTIVITY|0"].filter(has);
    if (heat.length) add(FUEL, L("Decay heat ve aktivite", "Decay heat and activity"), L("Burnup ile birikmesi.", "Their build-up with burnup."), view(BU, heat.map((id) => panel([id])), joined));
  }

  // Detectors, by how they are divided into bins.
  const dets = new Map<string, Det>();
  for (const r of runs) for (const m of r.det.values()) for (const [n, d] of m) if (!dets.has(n)) dets.set(n, d);
  const divided = (dim: DetDim, least: number) => [...dets].filter(([, d]) => d.size[dim] >= least).map(([n]) => `det|${n}`);
  const along = (dim: DetDim, name: string, about: string) => { const on = divided(dim, 3); if (on.length) add(DETS, name, about, view(`bin:${dim}`, [panel([on[0]], { transform: "max" })])); };
  const spec = divided("E", 11);
  if (spec.length) add(DETS, L("Spektrum", "Spectrum"), L("Enerji detector'ı, letarji başına.", "Energy detector, per unit lethargy."), view("bin:E", [panel([spec[0]], { transform: "leth" })], { xLog: true }));
  // Bins of different heights are only comparable per cm.
  const high = divided("Z", 3)[0], tall = (dets.get(high?.slice(4) ?? "")?.grids.Z ?? []).map((g) => g.hi - g.lo);
  if (high && Math.max(...tall) > 1.01 * Math.min(...tall)) add(DETS, L("Eksenel dağılım (z)", "Axial distribution (z)"), L("z boyunca dağılım, cm başına; bin'lerin boyu farklı. Başka detector için Y'den seç.", "Distribution along z, per cm, as the bins differ in height. Choose another detector on Y."), view("bin:Z", [panel([high], { transform: "cm" })]));
  else along("Z", L("Eksenel dağılım (z)", "Axial distribution (z)"), L("z boyunca dağılım, en büyüğü 1. Başka detector için Y'den seç.", "Distribution along z, maximum = 1. Choose another detector on Y."));
  along("X", L("x boyunca dağılım", "Distribution along x"), L("x boyunca dağılım, en büyüğü 1.", "Distribution along x, maximum = 1."));
  along("LAT", L("Lattice konumlarına göre dağılım", "Distribution over the lattice"), L("Her konumun değeri, en büyüğü 1; ör. pin güçleri.", "The value at every position, maximum = 1; e.g. pin powers."));
  const same = [...dets].flatMap(([n, d], i, all) => { const o = d.bins.length > 2 ? all.slice(i + 1).find(([, e]) => !binsApart(d, e)) : undefined; return o ? [[`det|${n}`, `det|${o[0]}`]] : []; })[0];
  if (same) add(DETS, L("İki detector, bin bin", "Two detectors, bin by bin"), L("Her nokta aynı bin; noktalar bir doğruya yakınsa iki detector birlikte değişiyor.", "Every point is the same bin; points close to a line mean the two detectors change together."), view(same[0], [panel([same[1]])]));
  if (dets.size && burnt && runs.some((r) => r.det.size > 1)) add(DETS, L("Detector – burnup", "Detector – burnup"), L("Detector'ın toplamının burnup ile değişimi. Başka detector için Y'den seç.", "Total of the detector against burnup. Choose another detector on Y."), view(BU, [panel([`det|${[...dets.keys()][0]}`])], joined));

  if (runs.some((r) => r.files.his.length)) add(CHECK, L("Yakınsama", "Convergence"), L("Üstte keff'in kümülatif ortalaması, altta entropy. Entropy, aktif generation'lar başlamadan düzleşmeli.", "Above, the cumulative mean of keff; below, the entropy. The entropy should level off before the active generations start."), view("gen", [panel(["his|HIS_IMP_KEFF|0|m"]), panel(["his|HIS_ENTR_SPT|0|v"])]));
  if (k === "res|IMP_KEFF|0" && has("res|ANA_KEFF|0") && x) add(CHECK, L("keff: implicit ve analog", "keff: implicit and analog"), L("İki tahmin hata çubukları içinde aynı olmalı.", "The two estimates should agree within their error bars."), view(x, [panel(["res|IMP_KEFF|0", "res|ANA_KEFF|0"])], { ...how, sigma: 2 }));
  if (!out.length && k) add(REACT, "keff", L("Adım adım keff.", "keff step by step."), view("step", [panel([k])]));
  return out;
}
