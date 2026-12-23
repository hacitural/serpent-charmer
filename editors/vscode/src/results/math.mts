// Numbers behind the chart: reactivity, interpolation, crossings, fits and axis ticks.

// e, ex: absolute standard deviation of y and of x. i: which bin or generation the point is,
// when X is not in order. tag: what to call the point (a run, a step).
export interface Pt { x: number; y: number; e?: number; ex?: number; i?: number; tag?: string }

const PCM = 1e5;
export const rho = (p: Pt): Pt => ({ ...p, y: PCM * (1 - 1 / p.y), e: p.e === undefined ? undefined : (PCM * p.e) / p.y ** 2 });
const quad = (...e: (number | undefined)[]) => (e.some((x) => x === undefined) ? undefined : Math.hypot(...(e as number[])));

// The error of y with the error of x carried over the slope.
const both = (p: Pt, slope: number) => (p.ex && Number.isFinite(slope) ? Math.hypot(p.e ?? 0, slope * p.ex) : p.e);

// Value of a line at x, straight between its points; undefined outside them.
// NaN points are breaks.
export function at(pts: Pt[], x: number): Pt | undefined {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (a.x === x && Number.isFinite(a.y)) return a;
    if (!b || !(Math.min(a.x, b.x) < x && x < Math.max(a.x, b.x)) || !Number.isFinite(a.y + b.y)) continue;
    const t = (x - a.x) / (b.x - a.x), slope = (b.y - a.y) / (b.x - a.x), ea = both(a, slope), eb = both(b, slope);
    return { x, y: a.y + t * (b.y - a.y), e: quad(ea === undefined ? undefined : (1 - t) * ea, eb === undefined ? undefined : t * eb) };
  }
}

// The highest (or lowest) of the points as they were calculated, nothing guessed between them.
// ties: how many others the errors cannot tell apart from it (difference below 2σ).
export function peak(pts: Pt[], lowest = false): { p: Pt; ties: number } | undefined {
  const all = pts.filter((q) => Number.isFinite(q.x + q.y));
  if (!all.length) return;
  const p = all.reduce((m, q) => ((lowest ? q.y < m.y : q.y > m.y) ? q : m));
  return { p, ties: all.filter((q) => q !== p && Math.abs(q.y - p.y) <= 2 * Math.hypot(q.e ?? 0, p.e ?? 0)).length };
}

// Where a line passes through the height y; e is the uncertainty of x, down: it falls below y there.
export function crossings(pts: Pt[], y: number): { x: number; e?: number; down: boolean }[] {
  const out: { x: number; e?: number; down: boolean }[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (!Number.isFinite(a.y + b.y) || a.y === b.y) continue;
    if (a.y === y ? i > 0 && Number.isFinite(pts[i - 1].y) && pts[i - 1].y !== y : (a.y - y) * (b.y - y) > 0) continue;
    const t = (y - a.y) / (b.y - a.y), slope = (b.y - a.y) / (b.x - a.x);
    const ea = both(a, slope), eb = both(b, slope), e = quad(ea === undefined ? undefined : (1 - t) * ea, eb === undefined ? undefined : t * eb);
    out.push({ x: a.x + t * (b.x - a.x), e: e === undefined || !Number.isFinite(slope) ? undefined : Math.abs(e / slope), down: b.y < a.y });
  }
  return out;
}

export type Transform = "value" | "rho" | "drho" | "diff" | "pct" | "max" | "leth" | "cm";
// Turns values into what is shown. ref: the same quantity of the reference run.
export function transform(kind: Transform, pts: Pt[], ref?: Pt[]): Pt[] {
  if (kind === "rho") return pts.map(rho);
  if (kind === "max") {
    const m = Math.max(...pts.map((p) => p.y).filter(Number.isFinite));
    return pts.map((p) => ({ ...p, y: p.y / m, e: p.e === undefined ? undefined : p.e / m }));
  }
  if (kind !== "drho" && kind !== "diff" && kind !== "pct") return pts;
  if (!ref) return [];
  const byBin = pts[0]?.i === undefined ? undefined : new Map(ref.map((r) => [r.i, r]));
  return pts.flatMap((p): Pt[] => {
    if (!Number.isFinite(p.y)) return [p];
    // A reference with a single point stands for every x.
    const r = byBin ? byBin.get(p.i) : ref.length === 1 ? ref[0] : at(ref, p.x);
    if (!r) return [];
    if (kind === "drho") return [{ ...p, y: PCM * (1 / r.y - 1 / p.y), e: quad(p.e === undefined ? undefined : (PCM * p.e) / p.y ** 2, r.e === undefined ? undefined : (PCM * r.e) / r.y ** 2) }];
    const e = quad(p.e, r.e);
    return kind === "diff" ? [{ ...p, y: p.y - r.y, e }] : [{ ...p, y: 100 * (p.y / r.y - 1), e: p.e === undefined || r.e === undefined ? undefined : 100 * Math.abs(p.y / r.y) * Math.hypot(p.e / p.y, r.e / r.y) }];
  });
}

export interface Fit { coef: number[]; slopeErr?: number; chi2?: number; r2: number; n: number; f(x: number): number }
// Least squares, weighted by 1/e² when every point has an error. coef: c0 + c1 x + c2 x².
export function fit(points: Pt[], degree: 1 | 2): Fit | undefined {
  if (points.some((p) => p.ex)) {
    // An error in x counts as one in y, through the slope of a first fit without it.
    const first = fit(points.map((p) => ({ ...p, ex: undefined })), degree);
    return first && fit(points.map((p) => ({ x: p.x, y: p.y, e: both(p, first.coef[1] + 2 * (first.coef[2] ?? 0) * p.x) })), degree);
  }
  const pts = points.filter((p) => Number.isFinite(p.x + p.y)), n = pts.length, m = degree + 1;
  if (new Set(pts.map((p) => p.x)).size < m) return;
  const weighted = pts.every((p) => p.e !== undefined && p.e > 0);
  // Centred and scaled x keeps the equations well behaved.
  const c = pts.reduce((a, p) => a + p.x, 0) / n, s = Math.max(...pts.map((p) => Math.abs(p.x - c))) || 1;
  const A = Array.from({ length: m }, () => Array<number>(m).fill(0)), B = Array<number>(m).fill(0);
  for (const p of pts) {
    const w = weighted ? 1 / p.e! ** 2 : 1, u = (p.x - c) / s;
    for (let i = 0; i < m; i++) { B[i] += w * p.y * u ** i; for (let j = 0; j < m; j++) A[i][j] += w * u ** (i + j); }
  }
  const inv = invert(A);
  if (!inv) return;
  const q = inv.map((r) => r.reduce((a, v, j) => a + v * B[j], 0));
  const f = (x: number) => q.reduce((a, v, i) => a + v * ((x - c) / s) ** i, 0);
  const mean = pts.reduce((a, p) => a + p.y, 0) / n;
  const ss = pts.reduce((a, p) => a + (p.y - f(p.x)) ** 2, 0), tot = pts.reduce((a, p) => a + (p.y - mean) ** 2, 0);
  const dof = n - m;
  const chi2 = weighted && dof > 0 ? pts.reduce((a, p) => a + ((p.y - f(p.x)) / p.e!) ** 2, 0) / dof : undefined;
  // Points that scatter more than their errors make the slope less certain too.
  const scale = weighted ? Math.max(1, chi2 ?? 1) : dof > 0 ? ss / dof : undefined;
  const a = q[2] ?? 0;
  const coef = degree === 1 ? [q[0] - (q[1] * c) / s, q[1] / s] : [q[0] - (q[1] * c) / s + (a * c * c) / (s * s), q[1] / s - (2 * a * c) / (s * s), a / (s * s)];
  return { coef, slopeErr: degree === 1 && scale !== undefined ? Math.sqrt(inv[1][1] * scale) / s : undefined, chi2, r2: tot ? 1 - ss / tot : 1, n, f };
}

function invert(M: number[][]): number[][] | undefined {
  const n = M.length, a = M.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(a[k][i]) > Math.abs(a[p][i])) p = k;
    if (Math.abs(a[p][i]) < 1e-300) return;
    [a[i], a[p]] = [a[p], a[i]];
    const d = a[i][i];
    a[i] = a[i].map((v) => v / d);
    for (let k = 0; k < n; k++) if (k !== i) { const t = a[k][i]; a[k] = a[k].map((v, j) => v - t * a[i][j]); }
  }
  return a.map((r) => r.slice(n));
}

// ---------- axes and numbers ----------

export function ticks(lo: number, hi: number, count: number, log = false): number[] {
  if (log) {
    const a = Math.ceil(Math.log10(lo) - 1e-9), b = Math.floor(Math.log10(hi) + 1e-9), step = Math.max(1, Math.ceil((b - a + 1) / count));
    const out: number[] = [];
    for (let d = a; d <= b; d += step) out.push(10 ** d);
    if (out.length >= 2) return out;
    const fine: number[] = [];
    for (let d = a - 1; d <= b + 1; d++) for (const k of [1, 2, 5]) { const v = k * 10 ** d; if (v >= lo && v <= hi) fine.push(v); }
    return fine.length >= 2 ? fine : ticks(lo, hi, count);
  }
  const raw = (hi - lo) / Math.max(1, count), mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw * 0.999)!;
  const out: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}

const UP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const power = (m: string, e: number) => `${m === "1" ? "" : m === "-1" ? "−" : `${m}×`}10${e < 0 ? "⁻" : ""}${[...String(Math.abs(e))].map((d) => UP[Number(d)]).join("")}`;
// digits: significant digits; trailing zeros are dropped.
export function format(v: number, digits = 6): string {
  if (!Number.isFinite(v)) return "–";
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-3) { const [m, e] = v.toExponential(Math.max(0, digits - 1)).split("e"); return power(m.includes(".") ? m.replace(/\.?0+$/, "") : m, Number(e)).replace("-", "−"); }
  return String(Number(v.toPrecision(digits))).replace("-", "−");
}
// Every label of an axis in one style, with just enough decimals to tell them apart.
export function tickLabels(list: number[], log = false): string[] {
  const top = Math.max(...list.map(Math.abs));
  if (log || list.length < 2) return list.map((v) => format(v, 3));
  const step = Math.min(...list.slice(1).map((v, i) => Math.abs(v - list[i])));
  if (top >= 1e6 || top < 1e-3) {
    const e = Math.floor(Math.log10(top)), dec = Math.max(0, Math.min(6, e - Math.floor(Math.log10(step) + 1e-9) + (Number.isInteger(Number((step / 10 ** Math.floor(Math.log10(step) + 1e-9)).toFixed(6))) ? 0 : 1)));
    return list.map((v) => (v === 0 ? "0" : power((v / 10 ** e).toFixed(dec), e).replace("-", "−")));
  }
  const dec = Math.max(0, String(Number(step.toPrecision(6))).split(".")[1]?.length ?? 0);
  return list.map((v) => v.toFixed(dec).replace("-", "−"));
}
// "1.02809 ± 0.00008": the error with two digits, the value to the same place.
export function withError(v: number, e?: number): string {
  if (e === undefined || !(e > 0) || !Number.isFinite(e)) return format(v);
  const a = Math.max(Math.abs(v), e);
  if (a >= 1e6 || a < 1e-3) { const k = Math.floor(Math.log10(a)), d = 10 ** k; return `(${withError(v / d, e / d)})×${power("1", k)}`; }
  const dec = Math.max(0, Math.min(10, 1 - Math.floor(Math.log10(e))));
  return `${v.toFixed(dec)} ± ${e.toFixed(dec)}`.replace("-", "−");
}
