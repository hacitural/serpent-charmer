// The page of the large lattice map. Runs in the webview. Same places, colours
// and letters as the small map in the hover (src/latmap.ts).

import { centre, dark, IMAGE_TITLE, PALETTE, R3, shape, SYMBOLS, symbols } from "../../../../src/latmap.ts";
import type { Lattice } from "../../../../src/lattice.ts";
import { L } from "../../../../src/lang.ts";

declare function acquireVsCodeApi(): { postMessage(m: unknown): void };
const host = acquireVsCodeApi();

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const what = el("span", { className: "what" }), note = el("div", { id: "note", hidden: true }), legend = el("ul", { id: "legend" }), tip = el("div", { id: "tip", hidden: true });
const canvas = el("canvas", { tabIndex: 0 }), area = el("div", { id: "area" }, canvas, tip), pen = canvas.getContext("2d")!;
note.setAttribute("role", "status");
document.body.prepend(
  el("header", {}, what,
    el("button", { textContent: "−", title: L("Uzaklaştır", "Zoom out"), onclick: () => zoom(1 / 1.4) }),
    el("button", { textContent: "+", title: L("Yakınlaştır", "Zoom in"), onclick: () => zoom(1.4) }),
    el("button", { textContent: L("Sığdır", "Fit view"), title: L("Haritanın tamamını göster (çift tık)", "Show the whole map (double-click)"), onclick: () => fit() })),
  note, el("main", {}, area, legend));

interface Cell { u: string; x: number; y: number; i: number; j: number }
let lat: Lattice | undefined, cells: Cell[] = [], colour = new Map<string, string>(), label = new Map<string, string>();
const place = new Map<string, number>(); // which colour and letter a universe has
let box = { x0: 0, x1: 1, y0: 0, y1: 1 };
// scale: pixels of one pitch; ox, oy: where the point 0, 0 of the lattice is on the canvas
let scale = 1, ox = 0, oy = 0, fitted = true;

const PAD = 14;
const best = () => Math.min((canvas.clientWidth - 2 * PAD) / (box.x1 - box.x0), (canvas.clientHeight - 2 * PAD) / (box.y1 - box.y0), 90);

function fit() {
  fitted = true;
  scale = Math.max(best(), 0.5);
  ox = canvas.clientWidth / 2 - (box.x0 + box.x1) / 2 * scale;
  oy = canvas.clientHeight / 2 + (box.y0 + box.y1) / 2 * scale;
  draw();
}

function zoom(by: number, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  const next = Math.min(Math.max(scale * by, Math.min(best(), 90) * 0.5, 0.5), 240);
  ox = x - (x - ox) * next / scale;
  oy = y - (y - oy) * next / scale;
  scale = next;
  fitted = false;
  tip.hidden = true;
  draw();
}

let waiting = false;
function draw() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; paint(); });
}

function paint() {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  pen.clearRect(0, 0, w, h);
  if (!lat) return;
  const corners = shape(lat.type, 0, 0).map(([x, y]) => [x * scale, -y * scale]);
  const longest = Math.max(...[...label.values()].map((t) => t.length)), font = Math.min(scale * 0.45, scale * 1.35 / Math.max(longest, 1), 22);
  pen.strokeStyle = "#000";
  pen.lineWidth = Math.min(scale / 14, 1);
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.font = `${font}px ${getComputedStyle(legend).fontFamily}`;
  for (const c of cells) {
    const x = ox + c.x * scale, y = oy - c.y * scale;
    if (x < -scale || y < -scale || x > w + scale || y > h + scale) continue;
    const col = colour.get(c.u)!;
    pen.beginPath();
    corners.forEach(([dx, dy], k) => (k ? pen.lineTo(x + dx, y + dy) : pen.moveTo(x + dx, y + dy)));
    pen.closePath();
    pen.fillStyle = col;
    pen.fill();
    if (scale > 3) pen.stroke();
    if (font >= 6) { pen.fillStyle = dark(col) ? "#fff" : "#000"; pen.fillText(label.get(c.u)!, x, y); }
  }
}

function load(next: Lattice) {
  const same = lat && lat.type === next.type && lat.nx === next.nx && lat.ny === next.ny;
  lat = next;
  const { sym, count, filler } = symbols(next.type, next.unis), names = [...sym.keys()].filter((u) => u !== filler);
  // At first as in the small map; after that each universe keeps its own while the input changes.
  for (const u of place.keys()) if (!names.includes(u)) place.delete(u);
  for (const u of names) if (!place.has(u)) { const used = new Set(place.values()); let k = 0; while (used.has(k)) k++; place.set(u, k); }
  names.sort((a, b) => place.get(a)! - place.get(b)!);
  const letter = (u: string) => SYMBOLS[place.get(u)!] ?? "?";
  colour = new Map(names.map((u) => [u, PALETTE[place.get(u)! % PALETTE.length]]));
  // The names themselves when they are short, else the letters of the small map.
  const short = names.every((u) => u.length <= 4);
  label = new Map(names.map((u) => [u, short ? u : letter(u)]));
  cells = [];
  box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const hx = next.type === "1" ? 0.5 : next.type === "2" ? 0.5 : 1 / R3, hy = next.type === "2" ? 1 / R3 : 0.5;
  next.unis.forEach((u, n) => {
    if (u === filler) return;
    const i = n % next.nx, j = Math.floor(n / next.nx), [x, y] = centre(next.type, i, j);
    cells.push({ u, x, y, i, j });
    box = { x0: Math.min(box.x0, x - hx), x1: Math.max(box.x1, x + hx), y0: Math.min(box.y0, y - hy), y1: Math.max(box.y1, y + hy) };
  });
  if (!cells.length) box = { x0: 0, x1: 1, y0: 0, y1: 1 };
  what.textContent = `${next.name} · ${next.nx}×${next.ny}, ${IMAGE_TITLE[next.type]()}`;
  canvas.setAttribute("aria-label", `${L("Harita", "Map")}: ${what.textContent}`);
  canvas.setAttribute("role", "img");
  legend.replaceChildren(...names.map((u) => {
    const swatch = el("canvas", { width: 13, height: 13 }), p = swatch.getContext("2d")!;
    p.fillStyle = colour.get(u)!; p.fillRect(0, 0, 13, 13); p.strokeRect(0.5, 0.5, 12, 12);
    return el("li", {}, swatch, short ? u : `${letter(u)}  ${u}`, el("span", { className: "n", textContent: `(${count.get(u)})` }));
  }));
  if (same && !fitted) draw(); else fit();
}

window.addEventListener("message", ({ data }: MessageEvent<{ lattice: Lattice | null }>) => {
  const next = data.lattice;
  tip.hidden = true;
  if (next?.unis.length) { note.hidden = true; return load(next); }
  // While the input is being changed, the last map that could be drawn stays.
  const last = lat ? L(" Son çizilebilen hali duruyor.", " The last map that could be drawn is shown.") : "";
  note.textContent = (next
    ? L(`Eleman sayısı tutmuyor: ${next.nx}×${next.ny} = ${next.nx * next.ny} olmalı, input'ta ${next.given} var.`, `The number of elements does not match: ${next.nx}×${next.ny} = ${next.nx * next.ny} are needed, the input has ${next.given}.`)
    : L("Lattice input'ta bulunamadı ya da çizilemiyor.", "The lattice was not found in the input, or cannot be drawn.")) + last;
  note.hidden = false;
});

// ---------- mouse and keys ----------

function cellAt(px: number, py: number): Cell | undefined {
  let near: Cell | undefined, d = Infinity;
  const x = (px - ox) / scale, y = (oy - py) / scale;
  for (const c of cells) { const e = (c.x - x) ** 2 + (c.y - y) ** 2; if (e < d) { d = e; near = c; } }
  if (!near || !lat) return;
  // The nearest centre is the element, unless the mouse is outside the lattice.
  const dx = Math.abs(near.x - x), dy = Math.abs(near.y - y);
  if (lat.type === "1") return dx <= 0.5 && dy <= 0.5 ? near : undefined;
  const [a, b] = lat.type === "2" ? [dx, dy] : [dy, dx]; // a: across the flats
  return a <= 0.5 && a / 2 + b * R3 / 2 <= 0.5 ? near : undefined;
}

let from: { x: number; y: number } | undefined;
canvas.addEventListener("pointerdown", (e) => { if (e.button) return; from = { x: e.offsetX, y: e.offsetY }; canvas.setPointerCapture(e.pointerId); canvas.classList.add("drag"); tip.hidden = true; });
canvas.addEventListener("pointermove", (e) => {
  if (from) {
    ox += e.offsetX - from.x; oy += e.offsetY - from.y;
    if (e.offsetX !== from.x || e.offsetY !== from.y) fitted = false;
    from = { x: e.offsetX, y: e.offsetY };
    return draw();
  }
  const c = cellAt(e.offsetX, e.offsetY);
  tip.hidden = !c;
  if (!c) return;
  // Counted as the input is written: the first line of elements is row 1.
  tip.textContent = `${c.u} · ${L(`input'ta satır ${c.j + 1}, sütun ${c.i + 1}`, `row ${c.j + 1}, column ${c.i + 1} in the input`)}`;
  tip.style.left = `${Math.max(0, Math.min(e.offsetX + 14, area.clientWidth - tip.offsetWidth - 4))}px`;
  tip.style.top = `${e.offsetY + 18 + tip.offsetHeight > area.clientHeight ? e.offsetY - tip.offsetHeight - 8 : e.offsetY + 18}px`;
});
const drop = () => { from = undefined; canvas.classList.remove("drag"); };
canvas.addEventListener("pointerup", drop);
canvas.addEventListener("pointercancel", drop);
canvas.addEventListener("pointerleave", () => { tip.hidden = true; });
canvas.addEventListener("dblclick", fit);
canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.offsetX, e.offsetY); }, { passive: false });
canvas.addEventListener("keydown", (e) => {
  const step = 40, move: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "+" || e.key === "=") zoom(1.4);
  else if (e.key === "-") zoom(1 / 1.4);
  else if (e.key === "0") fit();
  else if (move[e.key]) { ox += move[e.key][0]; oy += move[e.key][1]; fitted = false; draw(); }
  else return;
  e.preventDefault();
});
new ResizeObserver(() => (fitted ? fit() : draw())).observe(area);
host.postMessage("ready");
