// A lattice drawn as text for the hover: one symbol per universe, laid out
// the way Serpent places the elements (checked with Serpent's geometry
// plotter, 2026-12-20):
//   1 square: first row at the bottom, x to the right.
//   2 X-type hex: x to the right; each next row half a pitch further right, above.
//   3 Y-type hex: along a row y grows; each next row to the right, half a pitch up.
//     Drawn turned 90° clockwise, so the first row is on top and each next row
//     half a cell further right; true "up" points right.

import { L } from "./lang.ts";
import type { CardNode } from "./parser.ts";

const MAX = 60; // wider lattices do not fit a hover
export const MOST = 500; // elements along one side of the large map
const LIMIT = 80_000; // VS Code cuts hover text at 100 000 characters; room for the rest of the hover
// VS Code's hover box is 250 px high; with its title the picture has to stay under this to be seen whole.
const HEIGHT = 190, WIDTH = 360, BOX_WIDTH = 480;
const CELL = 8; // a cell is not drawn smaller than this just to fit the box
export const SYMBOLS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const TITLE: Record<string, () => string> = {
  "1": () => L("kare, ilk satır altta", "square, first row at the bottom"),
  "2": () => L("X-type hex, ilk satır altta", "X-type hex, first row at the bottom"),
  "3": () => L("Y-type hex, 90° saat yönünde döndürülmüş: ilk satır üstte, gerçek yukarı sağda", "Y-type hex, turned 90° clockwise: first row on top, true up points right"),
};

export const TITLES = Object.keys(TITLE);
export const IMAGE_TITLE: Record<string, () => string> = { "1": () => L("kare", "square"), "2": () => "X-type hex", "3": () => "Y-type hex" };

// Distinct colours, as in a Serpent plot each universe gets its own.
export const PALETTE = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#bfef45", "#fabed4", "#469990",
  "#dcbeff", "#9a6324", "#fffac8", "#800000", "#aaffc3", "#808000", "#ffd8b1", "#000075", "#ffe119", "#a9a9a9"];
export const R3 = Math.sqrt(3);

// The lattice as Serpent places it, x right and y up, one pitch = 1.
export function centre(type: string, i: number, j: number): [number, number] {
  if (type === "1") return [i, j];
  if (type === "2") return [i + j / 2, j * R3 / 2];
  return [j * R3 / 2, i + j / 2];
}

export function shape(type: string, x: number, y: number): [number, number][] {
  if (type === "1") return [[x - 0.5, y - 0.5], [x + 0.5, y - 0.5], [x + 0.5, y + 0.5], [x - 0.5, y + 0.5]];
  const r = 1 / R3, start = type === "2" ? 30 : 0; // X-type: pointed top; Y-type: flat top
  return Array.from({ length: 6 }, (_, k) => { const a = (start + 60 * k) * Math.PI / 180; return [x + r * Math.cos(a), y + r * Math.sin(a)] as [number, number]; });
}

export const dark = (c: string) => { const v = parseInt(c.slice(1), 16); return 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255) < 140; };

// A letter for each universe, in the order they appear, and how many there are of it.
export function symbols(type: string, unis: string[]) {
  // In a hex lattice the two far corners lie outside the hexagon: what fills them is the filler.
  const filler = type !== "1" && unis[0] === unis.at(-1) ? unis[0] : undefined;
  const sym = new Map<string, string>(), count = new Map<string, number>();
  for (const u of unis) {
    count.set(u, (count.get(u) ?? 0) + 1);
    if (!sym.has(u)) sym.set(u, u === filler ? "·" : SYMBOLS[sym.size - (filler && sym.has(filler) ? 1 : 0)] ?? "?");
  }
  return { sym, count, filler };
}

// Small enough for VS Code, which cuts hover text at 100 000 characters: one
// shape drawn once and reused, cells grouped by colour, short numbers.
function svg(type: string, nx: number, ny: number, unis: string[], sym: Map<string, string>, count: Map<string, number>, filler: string | undefined, letters: boolean): string {
  const cells = unis.map((u, n) => ({ u, c: centre(type, n % nx, Math.floor(n / nx)) })).filter((e) => e.u !== filler);
  const pts = cells.flatMap((e) => shape(type, ...e.c));
  const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
  const pad = 6, fit = (h: number) => Math.min(WIDTH / (maxX - minX), h / (maxY - minY), 40);
  const scale = Math.max(fit(HEIGHT), Math.min(fit(WIDTH), CELL));
  const W = (maxX - minX) * scale, H = (maxY - minY) * scale;
  const n = (v: number) => String(Math.round(v * 10) / 10);
  const X = (x: number) => n(pad + (x - minX) * scale), Y = (y: number) => n(pad + (maxY - y) * scale);
  const names = [...sym.keys()].filter((u) => u !== filler);
  const colour = new Map(names.map((u, k) => [u, PALETTE[k % PALETTE.length]]));
  const font = Math.min(scale * 0.5, 14), lettered = letters && font >= 6;
  const cell = shape(type, 0, 0).map((p) => `${n(p[0] * scale)},${n(-p[1] * scale)}`).join(" ");
  const out = [`<defs><polygon id="h" points="${cell}" stroke="#000" stroke-width="0.6"/></defs>`];
  for (const u of names) {
    const mine = cells.filter((e) => e.u === u), col = colour.get(u)!;
    out.push(`<g fill="${col}">${mine.map((e) => `<use href="#h" x="${X(e.c[0])}" y="${Y(e.c[1])}"/>`).join("")}</g>`);
    if (lettered)
      out.push(`<g fill="${dark(col) ? "#fff" : "#000"}" font-size="${n(font)}" text-anchor="middle" dominant-baseline="central">${mine.map((e) => `<text x="${X(e.c[0])}" y="${Y(e.c[1])}">${sym.get(u)}</text>`).join("")}</g>`);
  }
  const lx = pad * 2 + W, row = 16;
  // The legend goes into more columns when it is longer than the map, as far as the box is wide.
  const legendW = 22 + 7.5 * Math.max(...names.map((u) => u.length + String(count.get(u)).length + 6));
  const columns = Math.max(1, Math.min(Math.ceil(names.length * row / Math.max(H, HEIGHT)), Math.floor((BOX_WIDTH - lx) / legendW)));
  const perColumn = Math.ceil(names.length / columns);
  names.forEach((u, k) => {
    const y = pad + (k % perColumn) * row, x = lx + Math.floor(k / perColumn) * legendW;
    out.push(`<rect x="${n(x)}" y="${y}" width="12" height="12" fill="${colour.get(u)}" stroke="#000" stroke-width="0.6"/>`,
      `<text x="${n(x + 18)}" y="${y + 6}" font-size="12" dominant-baseline="central">${lettered ? `${sym.get(u)}  ` : ""}${esc(u)} (${count.get(u)})</text>`);
  });
  const width = Math.ceil(lx + columns * legendW + pad), height = Math.ceil(Math.max(H, perColumn * row) + pad * 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" font-family="monospace"><rect width="${width}" height="${height}" fill="#fff"/>${out.join("")}</svg>`;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Set by the server: the editor shows a picture in the hover (VS Code; Kate through Qt, checked with QTextBrowser).
let images = false;
export const useImages = (on: boolean) => { images = on; };

// The command that opens the large map; the server gives the file only to an editor that has it.
const link = (name: string, uri?: string) => uri
  ? ` · [${L("Büyüt", "Enlarge")}](command:serpent.lattice?${encodeURIComponent(JSON.stringify([uri, name])).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))})`
  : "";

// uri: the file of the lattice, when the editor can open the large map.
export function latticeMap(card: CardNode, image = images, uri?: string): string | undefined {
  if (card.keyword !== "lat") return;
  const v = card.values.map((t) => t.text);
  const type = v[1];
  if (!TITLE[type]) return;
  const nx = Number(v[4]), ny = Number(v[5]);
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 1 || ny < 1) return;
  const unis = v.slice(7);
  if (unis.length !== nx * ny) return;
  if (nx > MAX || ny > MAX) return uri && nx <= MOST && ny <= MOST ? `**${L("Harita", "Map")}** · ${nx}×${ny}, ${IMAGE_TITLE[type]()}${link(v[0], uri)}` : undefined;
  const { sym, count, filler } = symbols(type, unis);
  if (image) {
    // Without letters if the picture is too long; the text map if even that is.
    for (const letters of [true, false]) {
      const data = Buffer.from(svg(type, nx, ny, unis, sym, count, filler, letters)).toString("base64");
      if (data.length < LIMIT) return `**${L("Harita", "Map")}** · ${nx}×${ny}, ${IMAGE_TITLE[type]()}${link(v[0], uri)}\n\n![${L("Harita", "Map")}](data:image/svg+xml;base64,${data})`;
    }
  }
  const rows = Array.from({ length: ny }, (_, j) => unis.slice(j * nx, (j + 1) * nx).map((u) => sym.get(u)!).join(" "));
  const lines =
    type === "1" ? rows.reverse()
    : type === "2" ? rows.map((r, j) => " ".repeat(j) + r).reverse()
    : rows.map((r, j) => " ".repeat(j) + r);
  const legend = [...sym].map(([u, s]) => `${s} ${u} (${count.get(u)})`);
  return `**${L("Harita", "Map")}** · ${nx}×${ny}, ${TITLE[type]()}${link(v[0], uri)}\n\n\`\`\`text\n${lines.map((l) => l.trimEnd()).join("\n")}\n\n${legend.join("\n")}\n\`\`\``;
}
