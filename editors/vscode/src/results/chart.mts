// Draws the stacked charts as one SVG text. The same code draws the screen and
// the exported picture; only the theme and the size differ.

import { L } from "../../../../src/lang.ts";
import { format, tickLabels, ticks, type Fit, type Pt } from "./math.mts";

export interface Theme { surface: string; ink: string; muted: string; grid: string; axis: string; series: string[]; other: string }
// Eight hues in a fixed order that stays readable for colour-blind readers; a ninth line is grey.
export const LIGHT: Theme = { surface: "#ffffff", ink: "#191919", muted: "#666666", grid: "#e7e7e7", axis: "#c2c2c2", other: "#8a8a8a", series: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"] };
export const DARK: Theme = { surface: "#191919", ink: "#efefef", muted: "#9c9c9c", grid: "#303030", axis: "#474747", other: "#7c7c7c", series: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"] };

// How the lines look: the user's choice, the same for every chart.
export interface Look { points: "auto" | "all" | "none"; dot: number; line: number; grid: "y" | "xy" | "none"; legend: boolean }
export const LOOK: Look = { points: "auto", dot: 4, line: 2, grid: "xy", legend: true };
const MAX_DOTS = 20000; // above this even "all" falls back to "auto", or the page would freeze

export interface DrawSeries { key: string; label: string; slot: number; pts: Pt[]; fit?: Fit; scatter?: boolean }
export interface DrawLine { v: number; name: string; fixed?: boolean }
export interface DrawPanel { title: string; series: DrawSeries[]; log: boolean; lines: DrawLine[]; range?: [number, number]; empty?: string; marks?: Mark[] } // title: stands along the Y axis
// A point worth pointing at; side: where its text goes.
export interface Mark { x: number; y: number; slot: number; text: string; side: "above" | "below" | "left" | "right" }
export interface Spec { panels: DrawPanel[]; xLabel: string; xLog: boolean; sigma: 0 | 1 | 2; xRange?: [number, number]; xLines: DrawLine[]; look?: Look; legend?: boolean; title?: string; hint?: string } // hint: stands where a title could be, on the screen only
export interface Scale { lo: number; hi: number; log: boolean; a: number; b: number } // value lo..hi on pixels a..b
export interface Drawn { svg: string; x: Scale; panels: { y: Scale; top: number; bottom: number }[]; left: number; right: number; width: number; height: number }

const f = (v: number, s: Scale) => (s.log ? Math.log10(v) : v);
export const toPx = (s: Scale, v: number) => s.a + ((f(v, s) - f(s.lo, s)) / (f(s.hi, s) - f(s.lo, s))) * (s.b - s.a);
export function toValue(s: Scale, px: number): number {
  const v = f(s.lo, s) + ((px - s.a) / (s.b - s.a)) * (f(s.hi, s) - f(s.lo, s));
  return s.log ? 10 ** v : v;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => v.toFixed(1);
const FONT = `system-ui, -apple-system, 'Segoe UI', sans-serif`;
const textWidth = (s: string, size = 11) => [...s].length * size * 0.56;
// Lines of at most this width, broken between words.
function wrap(s: string, width: number, size: number): string[] {
  const out: string[] = [];
  for (const w of s.split(/\s+/).filter(Boolean)) { const last = out.at(-1); if (last !== undefined && textWidth(`${last} ${w}`, size) <= width) out[out.length - 1] = `${last} ${w}`; else out.push(w); }
  return out;
}

function extent(values: number[], log: boolean, pad: number): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (Number.isFinite(v) && (!log || v > 0)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo > hi) return log ? [1, 10] : [0, 1];
  if (log) { const r = Math.max(Math.log10(hi / lo), 0.1) * pad; return [lo / 10 ** r, hi * 10 ** r]; }
  const d = hi - lo || Math.abs(hi) * 0.01 || 1;
  return [lo - d * pad, hi + d * pad];
}

export function draw(spec: Spec, theme: Theme, width: number, height: number, hidden?: string): Drawn {
  const look = spec.look ?? LOOK;
  const all = spec.panels.flatMap((p) => p.series.flatMap((s) => s.pts));
  const [xlo, xhi] = spec.xRange ?? extent([...all.flatMap((p) => (spec.sigma && p.ex && Number.isFinite(p.ex) && all.length <= 400 ? [p.x - spec.sigma * p.ex, p.x, p.x + spec.sigma * p.ex] : [p.x])), ...spec.xLines.filter((l) => !l.fixed).map((l) => l.v)], spec.xLog, 0.025);
  const inX = (x: number) => x >= xlo && x <= xhi;
  // Heights: title, then per panel its caption (and legend) above the plot.
  // A panel with the same lines as the one above it needs no second legend.
  const lines = (p: DrawPanel) => p.series.map((s) => `${s.slot} ${s.label}`).join("\n");
  const rowsOf = (p: DrawPanel): DrawSeries[][] => {
    const above = spec.panels[spec.panels.indexOf(p) - 1];
    if (!spec.legend || !look.legend || p.series.length < 2 || (above && lines(above) === lines(p))) return [];
    const rows: DrawSeries[][] = [[]];
    let used = 0;
    for (const s of p.series) { const w = textWidth(s.label) + 34; if (used + w > width - 90 && rows.at(-1)!.length) { rows.push([]); used = 0; } rows.at(-1)!.push(s); used += w; }
    return rows;
  };
  const head = spec.panels.map((p) => 10 + rowsOf(p).length * 17), titles = wrap(spec.title || spec.hint || "", width - 40, 14), titleH = titles.length ? 12 + titles.length * 18 : 4, foot = 42, gap = 14;
  const plotH = Math.max(60, (height - titleH - foot - head.reduce((a, b) => a + b, 0) - gap * (spec.panels.length - 1)) / spec.panels.length);

  const ys = spec.panels.map((p) => {
    const [lo, hi] = p.range ?? extent([
      ...p.series.flatMap((s) => s.pts.filter((q) => inX(q.x)).flatMap((q) => (spec.sigma && q.e && Number.isFinite(q.e) ? [q.y - spec.sigma * q.e, q.y + spec.sigma * q.e, q.y] : [q.y]))),
      ...p.lines.map((l) => l.v),
    ], p.log, 0.07);
    const tk = ticks(lo, hi, Math.max(2, Math.round(plotH / 42)), p.log);
    return { lo, hi, tk, labels: tickLabels(tk, p.log) };
  });
  const names = spec.panels.map((p) => wrap(p.title, plotH + 10, 12)), side = Math.max(0, ...names.map((l) => l.length)) * 15;
  const left = side + Math.max(46, ...ys.flatMap((y) => y.labels.map((l) => textWidth(l) + 16))), right = width - 18;
  const x: Scale = { lo: xlo, hi: xhi, log: spec.xLog, a: left, b: right };
  const xt = ticks(xlo, xhi, Math.max(2, Math.round((right - left) / 90)), spec.xLog).filter(inX), xl = tickLabels(xt, spec.xLog);

  const o: string[] = [`<rect width="${width}" height="${height}" fill="${theme.surface}"/>`];
  const text = (px: number, py: number, s: string, a = "start", color = theme.muted, extra = "") => `<text x="${n(px)}" y="${n(py)}" text-anchor="${a}" fill="${color}" ${extra}>${esc(s)}</text>`;
  titles.forEach((l, i) => o.push(text((left + right) / 2, 20 + i * 18, l, "middle", spec.title ? theme.ink : theme.muted, `data-text="title" font-size="14" ${spec.title ? `font-weight="600"` : `opacity="0.7"`}`)));
  const panels: Drawn["panels"] = [];
  let top = titleH;
  spec.panels.forEach((p, pi) => {
    rowsOf(p).forEach((row, ri) => {
      let lx = left;
      for (const s of row) {
        const ly = top + 6 + ri * 17 + 4, c = theme.series[s.slot] ?? theme.other;
        o.push(`<line x1="${n(lx)}" x2="${n(lx + 16)}" y1="${n(ly)}" y2="${n(ly)}" stroke="${c}" stroke-width="${look.line + 0.5}"/>`, text(lx + 21, ly + 4, s.label));
        lx += textWidth(s.label) + 34;
      }
    });
    const t = top + head[pi], b = t + plotH, y: Scale = { lo: ys[pi].lo, hi: ys[pi].hi, log: p.log, a: b, b: t }, clip = `clip${pi}`;
    panels.push({ y, top: t, bottom: b });
    names[pi].forEach((l, i) => { const px = 14 + i * 15, py = (t + b) / 2; o.push(text(px, py, l, "middle", theme.ink, `data-text="y:${pi}" font-size="12" transform="rotate(-90 ${n(px)} ${n(py)})"`)); });
    o.push(`<clipPath id="${clip}"><rect x="${n(left)}" y="${n(t)}" width="${n(right - left)}" height="${n(plotH)}"/></clipPath>`);
    ys[pi].tk.forEach((v, i) => { const py = toPx(y, v); if (look.grid !== "none") o.push(`<line x1="${n(left)}" x2="${n(right)}" y1="${n(py)}" y2="${n(py)}" stroke="${theme.grid}"/>`); o.push(text(left - 7, py + 4, ys[pi].labels[i], "end", theme.muted, `style="font-variant-numeric:tabular-nums"`)); });
    if (look.grid === "xy") for (const v of xt) o.push(`<line x1="${n(toPx(x, v))}" x2="${n(toPx(x, v))}" y1="${n(t)}" y2="${n(b)}" stroke="${theme.grid}"/>`);
    for (const v of xt) o.push(`<line x1="${n(toPx(x, v))}" x2="${n(toPx(x, v))}" y1="${n(b)}" y2="${n(b + 4)}" stroke="${theme.axis}"/>`);
    o.push(`<line x1="${n(left)}" x2="${n(right)}" y1="${n(b)}" y2="${n(b)}" stroke="${theme.axis}"/>`);

    // Reference lines under the data, with their names on top of everything.
    const over: string[] = [], dash = `stroke="${theme.muted}" stroke-width="1.5" stroke-dasharray="6 4"`;
    const tag = (px: number, py: number, s: string, a: string) => `<text x="${n(px)}" y="${n(py)}" text-anchor="${a}" fill="${theme.ink}" stroke="${theme.surface}" stroke-width="3" paint-order="stroke">${esc(s)}</text>`;
    p.lines.forEach((l, i) => {
      if (p.log && l.v <= 0) return;
      const py = toPx(y, l.v);
      if (py < t - 0.5 || py > b + 0.5) return;
      o.push(`<g data-line="y:${pi}:${i}"><line x1="${n(left)}" x2="${n(right)}" y1="${n(py)}" y2="${n(py)}" ${dash}/><line class="grip" x1="${n(left)}" x2="${n(right)}" y1="${n(py)}" y2="${n(py)}" stroke="transparent" stroke-width="13" style="cursor:ns-resize"/></g>`);
      over.push(tag(right - 4, py < t + 16 ? py + 13 : py - 5, `${l.name ? `${l.name}: ` : ""}${format(l.v)}`, "end"));
    });
    spec.xLines.forEach((l, i) => {
      if (!inX(l.v)) return;
      const px = toPx(x, l.v), end = px > right - 90;
      o.push(`<g ${l.fixed ? "" : `data-line="x:${i}"`}><line x1="${n(px)}" x2="${n(px)}" y1="${n(t)}" y2="${n(b)}" ${dash}/>${l.fixed ? "" : `<line class="grip" x1="${n(px)}" x2="${n(px)}" y1="${n(t)}" y2="${n(b)}" stroke="transparent" stroke-width="13" style="cursor:ew-resize"/>`}</g>`);
      if (pi === 0) over.push(tag(end ? px - 5 : px + 5, t + 13 + (i % 3) * 14, l.fixed ? l.name : `${l.name ? `${l.name}: ` : ""}${format(l.v)}`, end ? "end" : "start"));
    });

    o.push(`<g clip-path="url(#${clip})">`);
    for (const s of p.series) {
      if (s.key === hidden) continue;
      const c = theme.series[s.slot] ?? theme.other, ok = (q: Pt) => Number.isFinite(q.x + q.y) && (!p.log || q.y > 0) && (!spec.xLog || q.x > 0);
      let d = "", pen = false;
      for (const q of s.pts) { if (!ok(q)) { pen = false; continue; } d += `${pen ? "L" : "M"}${n(toPx(x, q.x))} ${n(toPx(y, q.y))}`; pen = true; }
      const visible = s.pts.filter((q) => ok(q) && inX(q.x)), marks = visible.length * p.series.length <= 400 && (s.scatter || visible.length < (right - left) / 7);
      // marks: there is room for one mark per point. A single point has no line, so it always gets its dot.
      const dots = visible.length < 2 || (s.scatter && visible.length * p.series.length <= MAX_DOTS) || (look.points === "auto" ? marks : look.points === "all" && visible.length * p.series.length <= MAX_DOTS);
      const err = (q: Pt, k: number) => { const v = q.y + k * spec.sigma * q.e!; return toPx(y, p.log ? Math.max(v, y.lo) : v); };
      const band = spec.sigma > 0 && !marks && !s.scatter && s.pts.some((q) => q.e);
      o.push(`<g data-key="${esc(s.key)}">`);
      if (band) {
        // Too many points for bars: the error as a wash around the line.
        let run: Pt[] = [];
        const flush = () => { if (run.length > 1) o.push(`<path d="M${run.map((q) => `${n(toPx(x, q.x))} ${n(err(q, 1))}`).join("L")}L${[...run].reverse().map((q) => `${n(toPx(x, q.x))} ${n(err(q, -1))}`).join("L")}Z" fill="${c}" opacity="0.18"/>`); run = []; };
        for (const q of s.pts) if (ok(q) && Number.isFinite(q.e)) run.push(q); else flush();
        flush();
      }
      // With a fitted line the points stand alone: the fit is the line.
      if (!s.scatter && (!s.fit || !dots)) o.push(`<path d="${d}" fill="none" stroke="${c}" stroke-width="${look.line}" stroke-linejoin="round" stroke-linecap="round"/>`);
      if (s.fit) {
        const xs = s.pts.filter(ok).map((q) => q.x).filter(inX), lo = Math.min(...xs), hi = Math.max(...xs);
        const path = Array.from({ length: 61 }, (_, i) => { const v = lo + ((hi - lo) * i) / 60; return `${n(toPx(x, v))} ${n(toPx(y, s.fit!.f(v)))}`; });
        if (hi > lo) o.push(`<path d="M${path.join("L")}" fill="none" stroke="${c}" stroke-width="${look.line}" ${dots ? "" : `stroke-dasharray="2 3"`}/>`);
      }
      if (marks || dots) for (const q of visible) {
        const px = n(toPx(x, q.x));
        if (marks && spec.sigma && q.e) { const a = err(q, 1), z = err(q, -1); if (Math.abs(a - z) > 1) o.push(`<path d="M${px} ${n(a)}V${n(z)}M${n(+px - 3)} ${n(a)}h6M${n(+px - 3)} ${n(z)}h6" stroke="${c}" stroke-width="1.5" fill="none"/>`); }
        if (marks && spec.sigma && q.ex) {
          const py = n(toPx(y, q.y)), a = toPx(x, spec.xLog ? Math.max(q.x - spec.sigma * q.ex, xlo) : q.x - spec.sigma * q.ex), z = toPx(x, q.x + spec.sigma * q.ex);
          if (z - a > 1) o.push(`<path d="M${n(a)} ${py}H${n(z)}M${n(a)} ${n(+py - 3)}v6M${n(z)} ${n(+py - 3)}v6" stroke="${c}" stroke-width="1.5" fill="none"/>`);
        }
        if (dots) o.push(`<circle cx="${px}" cy="${n(toPx(y, q.y))}" r="${look.dot}" fill="${c}" stroke="${theme.surface}" stroke-width="${look.dot / 2}"/>`);
      }
      o.push("</g>");
    }
    for (const m of p.marks ?? []) {
      if (!inX(m.x) || (p.log && m.y <= 0)) continue;
      const px = toPx(x, m.x), py = toPx(y, m.y), w = textWidth(m.text);
      if (py < t - 1 || py > b + 1) continue;
      over.push(`<circle cx="${n(px)}" cy="${n(py)}" r="${look.dot + 3}" fill="none" stroke="${theme.ink}" stroke-width="1.5"/>`);
      // Inside the plot, and off the line it belongs to.
      const mid = Math.max(left + w / 2 + 3, Math.min(right - w / 2 - 3, px)), up = py - look.dot - 8, down = py + look.dot + 16;
      if (m.side === "above" || m.side === "below") over.push(m.side === "above" ? (up - 10 > t ? tag(mid, up, m.text, "middle") : tag(mid, down, m.text, "middle")) : down < b ? tag(mid, down, m.text, "middle") : tag(mid, up, m.text, "middle"));
      else { const toLeft = m.side === "left" ? px - w - 8 > left : px + w + 8 > right; over.push(tag(toLeft ? px - 8 : px + 8, down < b ? down : up, m.text, toLeft ? "end" : "start")); }
    }
    o.push("</g>", ...over);
    if (!p.series.length) o.push(text((left + right) / 2, (t + b) / 2, p.empty ?? L("Bu seçimle çizilecek veri yok", "No data to draw with this choice"), "middle"));
    top = b + gap;
  });
  const bottom = panels.at(-1)!.bottom;
  xt.forEach((v, i) => o.push(text(toPx(x, v), bottom + 17, xl[i], "middle", theme.muted, `style="font-variant-numeric:tabular-nums"`)));
  o.push(text((left + right) / 2, bottom + 35, spec.xLabel, "middle", theme.ink, `data-text="x" font-size="12"`));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}" font-size="11">${o.join("")}</svg>`;
  return { svg, x, panels, left, right, width, height };
}
