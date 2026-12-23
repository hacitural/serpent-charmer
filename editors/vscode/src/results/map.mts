// A detector as a coloured map: the cells of an x–y (x–z, y–z) mesh, a hex mesh
// or the positions of a lattice, each with its value next to the mean of all.

import { centre, dark, shape } from "../../../../src/latmap.ts";
import { L } from "../../../../src/lang.ts";
import type { Theme } from "./chart.mts";
import { format, tickLabels, ticks } from "./math.mts";
import { DET_DIMS, type Det, type DetDim } from "./parse.mts";

export type Plane = "xy" | "xz" | "yz" | "hex" | "lat";
export type Show = "rel" | "value" | "err";
// How the positions of a lattice detector lie; the output file does not say it.
export interface Layout { type: "1" | "2" | "3"; nx: number; ny: number }
// v, e: value and its absolute 1σ. i, j: column and row from 1, the first row at the bottom.
export interface MapCell { i: number; j: number; x: number; y: number; pts: [number, number][]; v: number; e: number; of?: string } // of: its detector, in a joined map
export interface DetMap { plane: Plane; errors: number; frames?: [number, number][][]; cells: MapCell[]; filled: MapCell[]; mean: number; max?: MapCell; min?: MapCell; box: { x0: number; x1: number; y0: number; y1: number } }

const AXES: Record<Plane, [DetDim, DetDim] | [DetDim]> = { xy: ["X", "Y"], xz: ["X", "Z"], yz: ["Y", "Z"], hex: ["X", "Y"], lat: ["LAT"] };
export const PLANE_NAMES: Record<Plane, string> = { xy: L("üstten (x–y)", "from above (x–y)"), xz: L("yandan (x–z)", "from the side (x–z)"), yz: L("yandan (y–z)", "from the side (y–z)"), hex: L("üstten (hex)", "from above (hex)"), lat: L("lattice", "lattice") };

// The maps a detector can be drawn as; none for one that has no two directions in space.
export function planes(d: Det): Plane[] {
  if (d.round) return [];
  const { X, Y, Z, LAT } = d.size, out: Plane[] = [];
  if (X > 1 && Y > 1) out.push(d.centres ? "hex" : "xy");
  if (!d.centres && X > 1 && Z > 1) out.push("xz");
  if (!d.centres && Y > 1 && Z > 1) out.push("yz");
  if (LAT > 3) out.push("lat");
  return out;
}
// The dimensions left over, of which one bin or the sum is drawn.
export const others = (d: Det, plane: Plane): DetDim[] => DET_DIMS.filter((x) => d.size[x] > 1 && !(AXES[plane] as DetDim[]).includes(x));

// The ways n positions make a lattice, the squarest first.
export function layouts(n: number): Layout[] {
  const out: Layout[] = [];
  for (let a = Math.floor(Math.sqrt(n)); a >= 1; a--) if (n % a === 0) { out.push({ type: "1", nx: n / a, ny: a }); if (n / a !== a) out.push({ type: "1", nx: a, ny: n / a }); }
  const [{ nx, ny }] = out;
  return [out[0], ...(nx === ny ? [{ type: "2", nx, ny }, { type: "3", nx, ny }] as Layout[] : []), ...out.slice(1)];
}

// pick: which bin of a left-over dimension, from 1; 0 or nothing: their sum.
export function mapOf(d: Det, plane: Plane, pick: Partial<Record<DetDim, number>> = {}, layout?: Layout): DetMap {
  const [a, b] = AXES[plane].map((x) => DET_DIMS.indexOf(x)), chosen = others(d, plane).filter((x) => pick[x]).map((x) => [DET_DIMS.indexOf(x), pick[x]!]);
  const sums = new Map<number, { i: number; j: number; v: number; s: number }>(), across = d.size[AXES[plane][0]];
  for (const r of d.bins) {
    if (chosen.some(([k, n]) => r[k] !== n)) continue;
    const i = r[a], j = b === undefined ? 1 : r[b], key = (j - 1) * across + i - 1;
    let c = sums.get(key);
    if (!c) sums.set(key, c = { i, j, v: 0, s: 0 });
    c.v += r[9];
    c.s += (r[9] * r[10]) ** 2;
  }
  const lay = plane === "lat" ? layout ?? layouts(d.size.LAT)[0] : undefined;
  const hex = plane === "hex" ? hexOf(d.centres!) : undefined;
  const edges = (dim: DetDim, n: number) => { const g = d.grids[dim]?.[n - 1]; return g ? [g.lo, g.hi] : [n - 1, n]; };
  const cells = [...sums].map(([key, { i, j, v, s }]): MapCell => {
    const e = Math.sqrt(s);
    if (lay) {
      const p = key % lay.nx, q = Math.floor(key / lay.nx), [x, y] = centre(lay.type, p, q);
      return { i: p + 1, j: q + 1, x, y, pts: shape(lay.type, x, y), v, e };
    }
    if (hex) {
      const [x, y] = d.centres![(j - 1) * across + i - 1] ?? [NaN, NaN];
      return { i, j, x, y, pts: shape(hex.type, 0, 0).map(([p, q]) => [x + p * hex.pitch, y + q * hex.pitch]), v, e };
    }
    const [x0, x1] = edges(AXES[plane][0], i), [y0, y1] = edges(AXES[plane][1]!, j);
    return { i, j, x: (x0 + x1) / 2, y: (y0 + y1) / 2, pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], v, e };
  }).filter((c) => Number.isFinite(c.x + c.y));
  return finish(plane, cells);
}
function finish(plane: Plane, cells: MapCell[], frames?: [number, number][][]): DetMap {
  // Cells with nothing in them (water around the core, guide tubes) do not count in the mean.
  const filled = cells.filter((c) => Number.isFinite(c.v) && c.v !== 0);
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (const c of cells) for (const [x, y] of c.pts) { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y); }
  const by = (better: (p: number, q: number) => boolean) => filled.reduce<MapCell | undefined>((m, c) => (!m || better(c.v, m.v) ? c : m), undefined);
  return { plane, cells, filled, frames, errors: filled.reduce((s, c) => s + c.e ** 2, 0), mean: filled.reduce((s, c) => s + c.v, 0) / filled.length, max: by((p, q) => p > q), min: by((p, q) => p < q), box };
}

// The pitch of a hex mesh is the shortest way between two centres; its direction tells the type.
function hexOf(list: [number, number][]): { type: "2" | "3"; pitch: number } {
  let pitch = Infinity, type: "2" | "3" = "2";
  const [x, y] = list[0];
  for (const [p, q] of list.slice(1)) { const r = Math.hypot(p - x, q - y); if (r < pitch) pitch = r; }
  for (const [p, q] of list.slice(1)) if (Math.hypot(p - x, q - y) < pitch * 1.01) { const turn = Math.abs(Math.atan2(q - y, p - x) * 180 / Math.PI) % 60; type = Math.min(turn, 60 - turn) < 15 ? "2" : "3"; }
  return { type, pitch };
}

// A cell over the mean, with its 1σ: the cell is itself a part of the mean.
export function relative(m: DetMap, c: MapCell): { v: number; e: number } {
  const n = m.filled.length, sum = m.mean * n, all = m.errors;
  return { v: c.v / m.mean, e: n * Math.sqrt((c.e * (sum - c.v)) ** 2 + c.v ** 2 * Math.max(0, all - c.e ** 2)) / sum ** 2 };
}
export const shown = (m: DetMap, c: MapCell, show: Show) => (show === "rel" ? c.v / m.mean : show === "value" ? c.v : 100 * Math.abs(c.e / c.v));

// ---------- detectors side by side ----------

type Rect = { x0: number; x1: number; y0: number; y1: number };
const rectOf = (d: Det): Rect => ({ x0: d.grids.X![0].lo, x1: d.grids.X!.at(-1)!.hi, y0: d.grids.Y![0].lo, y1: d.grids.Y!.at(-1)!.hi });
const corners = (r: Rect): [number, number][] => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
const found = new WeakMap<Map<string, Det>, string[][]>();
// Meshes that were written one by one for each assembly and together cover the core: cells of
// the same size, the same other bins, none over another. A second set over the same place
// (flux next to power) becomes a group of its own.
export function groups(dets: Map<string, Det>): string[][] {
  const old = found.get(dets);
  if (old) return old;
  const sets: { key: string; size: number; names: string[]; rects: Rect[] }[] = [];
  for (const [n, d] of dets) {
    if (planes(d)[0] !== "xy" || d.grids.X?.length !== d.size.X || d.grids.Y?.length !== d.size.Y) continue;
    const r = rectOf(d), w = (r.x1 - r.x0) / d.size.X, h = (r.y1 - r.y0) / d.size.Y, z = d.grids.Z ?? [], tol = 0.02 * Math.min(w, h);
    const key = [w.toPrecision(3), h.toPrecision(3), ...others(d, "xy").map((x) => `${x}${d.size[x]}`), z[0]?.lo, z.at(-1)?.hi].join();
    const free = (s: (typeof sets)[number]) => s.rects.every((o) => r.x0 > o.x1 - tol || r.x1 < o.x0 + tol || r.y0 > o.y1 - tol || r.y1 < o.y0 + tol);
    let s = sets.find((o) => o.key === key && free(o));
    if (!s) sets.push(s = { key, size: 0, names: [], rects: [] });
    s.names.push(n);
    s.rects.push(r);
  }
  const out = sets.filter((s) => s.names.length > 1).map((s) => s.names);
  found.set(dets, out);
  return out;
}
// Every cell of a group at its place, or (whole) one cell for each of its detectors.
export function joined(dets: Map<string, Det>, names: string[], pick: Partial<Record<DetDim, number>>, whole: boolean): DetMap {
  const list = names.map((n) => ({ n, d: dets.get(n)! })), parts = list.map(({ d }) => mapOf(d, "xy", pick));
  const frames = list.map(({ d }) => corners(rectOf(d)));
  if (!whole) return finish("xy", parts.flatMap((m, k) => m.cells.map((c) => ({ ...c, of: names[k] }))), frames);
  return finish("xy", parts.map((m, k): MapCell => {
    const r = rectOf(list[k].d);
    return { i: 1, j: 1, x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, pts: corners(r), v: m.filled.reduce((s, c) => s + c.v, 0), e: Math.sqrt(m.errors), of: names[k] };
  }));
}

// The detector to open with: the one that covers the most (the core before one assembly of it).
export function widest(dets: Map<string, Det>): string | undefined {
  let best: string | undefined, top = -1;
  for (const [n, d] of dets) {
    const [p] = planes(d);
    if (!p) continue;
    const g = d.grids, span = (k: "X" | "Y") => (g[k]?.length ? g[k]!.at(-1)!.hi - g[k]![0].lo : 0), area = p === "xy" ? span("X") * span("Y") : 0;
    if (area > top * 1.0001) { top = area; best = n; }
  }
  return best;
}

// ---------- drawing ----------

// One hue from light to dark: values in orange, errors in blue so the two are not mixed up.
const WARM = ["#fdf0e6", "#fbd3b4", "#f7ab78", "#ec7f3f", "#cb571d", "#963b10", "#5e2408"], COOL = ["#eef4fc", "#c5dbf6", "#92bdee", "#5a99e2", "#2f73c4", "#1c4f90", "#0f2f5a"];
const STEPS = 64;
function ramp(stops: string[], t: number): string {
  const p = Math.max(0, Math.min(1, t)) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(p)), rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const a = rgb(stops[k]), b = rgb(stops[k + 1]);
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * (p - k)).toString(16).padStart(2, "0")).join("")}`;
}
export interface DrawnMap { svg: string; width: number; height: number; cellAt(px: number, py: number): MapCell | undefined; toPx(c: MapCell): [number, number][] }
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n1 = (v: number) => String(Math.round(v * 10) / 10);

export function drawMap(m: DetMap, show: Show, t: Theme, width: number, height: number, title: string): DrawnMap {
  const left = m.plane === "lat" ? 12 : 58, right = 84, top = 34, bottom = m.plane === "lat" ? 12 : 44, { box } = m;
  const W = box.x1 - box.x0, H = box.y1 - box.y0, room = { w: width - left - right, h: height - top - bottom };
  // True shape, but a tall thin side view is stretched so its cells can be read.
  let sx = Math.min(room.w / W, room.h / H), sy = sx;
  if ((m.plane === "xz" || m.plane === "yz") && W * sx < room.w * 0.5) sx = room.w * 0.5 / W;
  if ((m.plane === "xz" || m.plane === "yz") && H * sy < room.h * 0.5) sy = room.h * 0.5 / H;
  const x = (v: number) => left + (v - box.x0) * sx, y = (v: number) => top + (box.y1 - v) * sy;
  const x1 = x(box.x1), y1 = y(box.y0), full = Math.ceil(x1 + right), tall = Math.ceil(y1 + bottom);
  const values = m.filled.map((c) => shown(m, c, show)), lo = values.reduce((a, b) => Math.min(a, b), Infinity), hi = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const stops = show === "err" ? COOL : WARM, range = hi - lo > 1e-6 * Math.max(Math.abs(hi), Math.abs(lo)); // false: all cells the same but for rounding
  const part = (v: number) => (range ? (v - lo) / (hi - lo) : 0.4);
  const outline = (c: MapCell) => c.pts.map(([p, q]) => `${n1(x(p))},${n1(y(q))}`);
  const out = [`<rect width="${full}" height="${tall}" fill="${t.surface}"/>`, `<text x="${left}" y="20" font-size="13" font-weight="600" fill="${t.ink}">${esc(title)}</text>`];

  // Cells of one colour are one path, so a fine mesh of many thousand cells stays light.
  const paths = new Map<number, string[]>(), empty: string[] = [];
  for (const c of m.cells) {
    const d = `M${outline(c).join("L")}Z`, v = shown(m, c, show);
    if (c.v === 0 || !Number.isFinite(v)) { empty.push(d); continue; }
    const k = Math.round(part(v) * STEPS);
    (paths.get(k) ?? paths.set(k, []).get(k)!).push(d);
  }
  const one = m.cells[0], wide = one ? (Math.max(...one.pts.map((p) => p[0])) - Math.min(...one.pts.map((p) => p[0]))) * sx : 0, high = one ? (Math.max(...one.pts.map((p) => p[1])) - Math.min(...one.pts.map((p) => p[1]))) * sy : 0;
  const line = Math.min(wide, high) > 6 ? 1 : 0;
  if (empty.length && line) out.push(`<path d="${empty.join("")}" fill="none" stroke="${t.grid}"/>`);
  for (const [k, d] of paths) { const col = ramp(stops, k / STEPS); out.push(`<path d="${d.join("")}" fill="${col}" stroke="${line ? t.surface : col}" stroke-width="${line || 0.5}"/>`); }

  // Where one assembly ends and the next begins.
  if (m.frames) out.push(`<path d="${m.frames.map((f) => `M${f.map(([p, q]) => `${n1(x(p))},${n1(y(q))}`).join("L")}Z`).join("")}" fill="none" stroke="${t.muted}"/>`);

  // Numbers in the cells, when they fit.
  const text = (v: number) => (show === "rel" ? v.toFixed(3) : show === "err" ? v.toFixed(2) : format(v, 3)), longest = Math.max(1, ...(m.filled.length <= 4000 ? values.map((v) => text(v).length) : [99]));
  const font = Math.min(high * 0.42, wide * 0.92 / (longest * 0.6), 15);
  if (font >= 6.5) {
    const under = show !== "err" && font >= 11 && high >= font * 3; // room for the error under the value
    for (const c of m.filled) {
      const v = shown(m, c, show), ink = dark(ramp(stops, Math.round(part(v) * STEPS) / STEPS)) ? "#fff" : "#191919", cy = y(c.y);
      out.push(`<text x="${n1(x(c.x))}" y="${n1(under ? cy - font * 0.4 : cy)}" font-size="${n1(font)}" fill="${ink}" text-anchor="middle" dominant-baseline="central">${text(v)}</text>`);
      if (under) out.push(`<text x="${n1(x(c.x))}" y="${n1(cy + font * 0.75)}" font-size="${n1(font * 0.72)}" fill="${ink}" text-anchor="middle" dominant-baseline="central">±${(100 * Math.abs(c.e / c.v)).toFixed(1)}%</text>`);
    }
  }
  if (m.max && show !== "err") out.push(`<path d="M${outline(m.max).join("L")}Z" fill="none" stroke="${t.surface}" stroke-width="5"/><path d="M${outline(m.max).join("L")}Z" fill="none" stroke="${t.ink}" stroke-width="2"/>`);

  if (m.plane !== "lat") {
    const [p, q] = m.plane === "xz" ? ["x", "z"] : m.plane === "yz" ? ["y", "z"] : ["x", "y"];
    const across = ticks(box.x0, box.x1, Math.max(2, Math.min(8, W * sx / 60))), up = ticks(box.y0, box.y1, Math.max(2, Math.min(8, H * sy / 45)));
    tickLabels(across).forEach((s, i) => out.push(`<path d="M${n1(x(across[i]))},${n1(y1 + 2)}v4" stroke="${t.axis}"/><text x="${n1(x(across[i]))}" y="${n1(y1 + 18)}" font-size="11" fill="${t.muted}" text-anchor="middle">${s}</text>`));
    tickLabels(up).forEach((s, i) => out.push(`<path d="M${left - 2},${n1(y(up[i]))}h-4" stroke="${t.axis}"/><text x="${left - 9}" y="${n1(y(up[i]))}" font-size="11" fill="${t.muted}" text-anchor="end" dominant-baseline="central">${s}</text>`));
    out.push(`<text x="${n1((left + x1) / 2)}" y="${n1(y1 + 36)}" font-size="12" fill="${t.muted}" text-anchor="middle">${p} (cm)</text>`, `<text transform="translate(13 ${n1((top + y1) / 2)}) rotate(-90)" font-size="12" fill="${t.muted}" text-anchor="middle">${q} (cm)</text>`);
  }

  // What the colours mean.
  if (values.length && range) {
    const bx = x1 + 16, bh = Math.min(y1 - top, 260), rows = 40, marks = ticks(lo, hi, 5);
    for (let k = 0; k < rows; k++) out.push(`<rect x="${n1(bx)}" y="${n1(top + bh * k / rows)}" width="11" height="${n1(bh / rows + 0.6)}" fill="${ramp(stops, 1 - (k + 0.5) / rows)}"/>`);
    tickLabels(marks).forEach((s, i) => out.push(`<text x="${n1(bx + 16)}" y="${n1(top + bh * (1 - part(marks[i])))}" font-size="11" fill="${t.muted}" dominant-baseline="central">${s}${show === "err" ? "%" : ""}</text>`));
  }
  const px = (c: MapCell) => c.pts.map(([p, q]): [number, number] => [x(p), y(q)]);
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${full}" height="${tall}" viewBox="0 0 ${full} ${tall}" font-family="system-ui, sans-serif">${out.join("")}</svg>`, width: full, height: tall, toPx: px,
    cellAt(a, b) {
      const p = box.x0 + (a - left) / sx, q = box.y1 - (b - top) / sy;
      // Every cell is convex, its corners in order: inside is on the same side of all edges.
      return m.cells.find((c) => c.pts.every(([u, v], i) => { const [u2, v2] = c.pts[(i + 1) % c.pts.length]; return (u2 - u) * (q - v) - (v2 - v) * (p - u) >= 0; }));
    },
  };
}
