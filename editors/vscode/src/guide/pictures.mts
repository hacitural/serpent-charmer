// Pictures of the guide and of the first-steps page, drawn as SVG in the colours of
// the reader's theme. The first-steps page of VS Code drops style="...", so colours are
// plain attributes. Every character is CH wide, so marks stay under their word.

import { L } from "../../../../src/lang.ts";

const CH = 8, W = 560;
const v = (name: string, fallback: string) => `var(--vscode-${name},${fallback})`;
const FG = v("editor-foreground", "#888"), DIM = v("descriptionForeground", "#888"), KEY = v("textLink-foreground", "#3794ff");
const ERR = v("editorError-foreground", "#f14c4c"), BOX = v("editorWidget-background", "#8882"), EDGE = v("editorWidget-border", "#8886"), BG = v("editor-background", "transparent"), SELECT = v("editor-selectionBackground", "#3794ff44");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

type Part = [text: string, colour?: string];
const code = (x: number, y: number, ...parts: Part[]) => parts.map(([t, colour]) => {
  const lead = t.length - t.trimStart().length, word = t.trim(), at = x + lead * CH;
  x += t.length * CH;
  return word && `<text x="${at}" y="${y}" textLength="${word.length * CH}" lengthAdjust="spacingAndGlyphs" fill="${colour ?? FG}" font-size="13" font-family="${v("editor-font-family", "monospace")}">${esc(word)}</text>`;
}).join("");
const say = (x: number, y: number, t: string, colour = FG, more = "") => `<text x="${x}" y="${y}" fill="${colour}" font-size="13" font-family="${v("font-family", "sans-serif")}" ${more}>${esc(t)}</text>`;
const box = (x: number, y: number, w: number, h: number, fill = BOX, edge = EDGE) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${fill}" stroke="${edge}"/>`;
const mark = (x: number, y: number, w: number, fill: string) => `<rect x="${x}" y="${y}" width="${w}" height="18" rx="3" fill="${fill}"/>`;
const wave = (x: number, y: number, n: number) => `<path d="M${x} ${y}${"q2 -3 4 0t4 0".repeat(n)}" fill="none" stroke="${ERR}" stroke-width="1.3"/>`;
const svg = (h: number, label: string, ...body: string[]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(label)}">${box(0.5, 0.5, W - 1, h - 1, BG)}${body.join("")}</svg>`;

export const pictures = (): Record<string, string> => ({
  yazma: svg(182, L("mat card'ında yoğunluğun üstünde bekleyince çıkan açıklama", "The description shown when the mouse rests on the density of a mat card"),
    code(18, 30, ["mat ", KEY], ["fuel "], ["DENS: ", DIM], ["-10.4 "], ["tmp ", KEY], ["TEMP: ", DIM], ["900"]),
    mark(18 + 15 * CH - 3, 16, 5 * CH + 6, SELECT),
    code(34, 52, ["92235.09c  0.03"]),
    box(130, 64, 412, 104),
    say(144, 86, L("DENS · -10.4 → 10.4 g/cm³ (kütle yoğunluğu)", "DENS · -10.4 → 10.4 g/cm³ (mass density)"), FG, 'font-weight="600"'),
    say(144, 110, L("Eksi işaretini unutma: artı yazılan sayı g/cm³ değil", "Do not forget the minus sign: a positive number is")), say(144, 128, L("atom/(b·cm) sayılır.", "read as atoms/(b·cm), not g/cm³.")),
    say(144, 154, "Serpent wiki", KEY)),
  sablon: svg(150, L("Listeden surface tipi seçince boşluklu şablon gelir", "Choosing a surface type from the list brings a template with blanks"),
    code(18, 30, ["surf ", KEY], ["box "], ["sq", FG]),
    box(90, 40, 200, 50), mark(92, 43, 196, SELECT), code(100, 57, ["sqc"]), say(150, 57, L("kare prizma", "square prism"), DIM), code(100, 80, ["cyl"]), say(150, 80, L("silindir", "cylinder"), DIM),
    say(310, 70, L("seçince ↓", "when chosen ↓"), DIM),
    mark(18 + 13 * CH - 2, 108, 4 * CH + 4, SELECT),
    code(18, 122, ["surf ", KEY], ["box "], ["sqc ", KEY], ["<x0> <y0> <d>"]),
    say(310, 122, L("Alt+→ sıradaki boşluk", "Alt+→ next blank"), DIM)),
  hatalar: svg(158, L("Yanlış yazılan malzeme adı ve düzeltme önerisi", "A misspelled material name and the suggested fix"),
    code(18, 30, ["pin ", KEY], ["1"]), code(18, 52, ["fule"], [" 0.40"]), wave(18, 57, 4), code(18, 74, ["water"]),
    box(90, 62, 452, 30), say(102, 82, L("fule adlı malzeme tanımlı değil. Şunu mu demek istedin: fuel?", "The material fule is not defined. Did you mean fuel?")),
    box(90, 100, 230, 48), mark(92, 103, 226, SELECT), say(102, 117, L("fuel yap", "Change to fuel")), say(102, 139, L("fule için mat card'ı ekle", "Add a mat card for fule")),
    say(334, 117, "Ctrl+.", DIM)),
  calistir: svg(150, L("Sağ üstteki çalıştırma düğmesi ve menüsü", "The run button at the top right and its menu"),
    code(18, 30, ["set ", KEY], ["pop ", KEY], ["5000 100 20"]),
    box(430, 10, 112, 26), `<path d="M446 16l11 7-11 7z" fill="${KEY}"/>`, say(464, 28, "▾   ▦   ⋯", DIM),
    box(296, 42, 246, 74), say(308, 62, L("Çalıştır", "Run")), say(528, 62, "F5", DIM, 'text-anchor="end"'), say(308, 84, L("Geometriyi Çiz (-plot)", "Plot Geometry (-plot)")), say(528, 84, "Alt+F5", DIM, 'text-anchor="end"'), say(308, 106, L("Input'u Kontrol Et (-norun)", "Check Input (-norun)")), say(528, 106, "Ctrl+F5", DIM, 'text-anchor="end"'),
    `<path d="M0 126H${W}" stroke="${EDGE}"/>`, say(542, 143, "omp 8", FG, 'text-anchor="end"'), say(488, 143, L("thread sayısı →", "thread count →"), DIM, 'text-anchor="end"')),
  sonuclar: svg(190, L("Bor taraması: keff eğrisi, keff = 1 çizgisi ve kesişim", "Boron scan: the keff curve, the line keff = 1 and where they cross"),
    say(18, 26, "keff", DIM), say(542, 180, L("Bor (ppm)", "Boron (ppm)"), DIM, 'text-anchor="end"'),
    `<path d="M50 14V160H542" fill="none" stroke="${EDGE}"/>`,
    `<path d="M50 100H542M344 100V160" fill="none" stroke="${DIM}" stroke-dasharray="6 5"/>`,
    `<path d="M80 34L212 66L344 100L476 132" fill="none" stroke="${KEY}" stroke-width="2"/>`,
    ...[[80, 34], [212, 66], [344, 100], [476, 132]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${KEY}"/>`),
    say(542, 93, "keff = 1", FG, 'text-anchor="end"'), say(352, 154, L("kritik bor", "critical boron"))),
});
