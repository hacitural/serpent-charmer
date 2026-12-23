// Checks against the user's cross section library: tables that are not in it,
// and tables hotter than the material they are used in. Says nothing when the
// library cannot be read.

import type { CardNode, Token } from "./parser.ts";
import type { Resolved, Slot } from "./resolve.ts";
import type { Doc, Fix, Problem } from "./features.ts";
import { isPlaceholder } from "./template.ts";
import { libraryName, type Library, type Table } from "./library.ts";
import { L } from "./lang.ts";

const num = (x: number) => String(Number(x.toPrecision(6)));
const EPS = 0.01; // K; libraries write 293.6, inputs 293.6

// The temperature a material is given: tmp, tms, or the lower end of tft.
export function materialTemp(card: CardNode, r: Resolved): { key: string; kelvin: number } | undefined {
  if (card.keyword !== "mat") return undefined;
  let out: { key: string; kelvin: number } | undefined;
  r.slots.forEach((s, i) => {
    const v = r.slots[i + 1];
    if (s.kind !== "option-key" || !["tmp", "tms", "tft"].includes(s.token.text) || v?.kind !== "option-param") return;
    const kelvin = Number(v.token.text);
    if (Number.isFinite(kelvin)) out = { key: s.token.text, kelvin };
  });
  return out;
}

// A value that names a table of the library: a nuclide with its library id, or a therm table.
export const tableParam = (card: CardNode, p?: Slot["param"]) =>
  p?.type === "nuclide" || (/^therm(stoch)?$/.test(card.keyword) && /^LIB/.test(p?.name ?? "")) || (card.keyword === "branch" && /^SAB[LH]/.test(p?.name ?? ""));
export function tableSlot(card: CardNode, s: Slot): boolean {
  const t = s.token.text;
  return !isPlaceholder(t) && /^[^.\s]+\.\w+$/.test(t) && tableParam(card, s.param);
}

const ending = (t: Table, name: string) => `${t.id.slice(name.length)} ${num(t.kelvin)} K`;
const swap = (t: Token, table: Table): Fix => ({ title: `${L(`${table.id} yap`, `Change to ${table.id}`)} (${num(table.kelvin)} K)`, edits: [{ start: t.start, end: t.end, text: table.id }] });

export function libraryCheck(doc: Doc, lib?: Library): Problem[] {
  if (!lib) return [];
  const out: Problem[] = [];
  const where = lib.files.map((f) => libraryName(f)).join("; ");
  // The input's path is another computer's: the same file name was read here instead.
  const elsewhere = lib.exact ? "" : L(" (input'taki kütüphane yolu bu bilgisayarda yok, SERPENT_DATA'daki aynı adlı dosyaya bakıldı)", " (the library path in the input is not on this computer; the file of the same name in SERPENT_DATA was used)");
  doc.cards.forEach((card, i) => {
    const r = doc.resolved[i];
    if (!r.entry) return;
    const temp = materialTemp(card, r);
    for (const s of r.slots) {
      if (!tableSlot(card, s)) continue;
      const t = s.token, name = t.text.split(".")[0];
      const others = lib.siblings(t.text).flatMap((g) => g.tables).sort((a, b) => a.kelvin - b.kelvin);
      const table = lib.find(t.text);
      if (!table) {
        // A file that could not be read may have it.
        if (!lib.complete) continue;
        const usable = others.filter((o) => !temp || o.kelvin <= temp.kelvin + EPS);
        const found = others.map((o) => ending(o, name)).join(", ");
        const have = others.length ? L(` Kütüphanede ${name}: ${found}.`, ` The library has ${name}: ${found}.`) : L(` Kütüphanede hiç ${name} yok.`, ` The library has no ${name} at all.`);
        out.push({ start: t.start, end: t.end, message: `${L(`${t.text} kütüphanede yok`, `${t.text} is not in the library`)} (${where}).${have}${elsewhere}`, severity: lib.exact ? "error" : "warning", fixes: usable.slice(-3).reverse().map((o) => swap(t, o)) });
        continue;
      }
      // Serpent only broadens upwards: the table must not be hotter than the material.
      if (temp && s.param?.type === "nuclide" && table.kelvin > temp.kelvin + EPS) {
        const best = others.filter((o) => o.kelvin <= temp.kelvin + EPS).at(-1);
        const what = temp.key === "tft" ? `${L("tft alt sınırı", "lower limit of tft")} ${num(temp.kelvin)} K` : `${temp.key} ${num(temp.kelvin)} K`;
        out.push({ start: t.start, end: t.end, message: L(`${t.text} ${num(table.kelvin)} K'lik tablo; malzemenin sıcaklığı (${what}) bundan düşük olamaz, Serpent durur.${best ? ` Uygun olan: ${best.id} (${num(best.kelvin)} K).` : ""}`,
          `${t.text} is a ${num(table.kelvin)} K table; the material temperature (${what}) cannot be lower than that, Serpent stops.${best ? ` Suitable: ${best.id} (${num(best.kelvin)} K).` : ""}`), severity: "error", fixes: best ? [swap(t, best)] : [] });
      }
    }
    // therm NAME TEMP LIB1 LIB2: no extrapolation.
    const at = r.slots.find((s) => s.param?.name === "TEMP" && /^therm(stoch)?$/.test(card.keyword));
    const kelvin = Number(at?.token.text);
    if (at && kelvin > 0) {
      const temps = r.slots.filter((s) => tableSlot(card, s)).map((s) => lib.find(s.token.text)?.kelvin);
      if (temps.length >= 2 && temps.every((k) => k !== undefined)) {
        const lo = Math.min(...(temps as number[])), hi = Math.max(...(temps as number[]));
        if (kelvin < lo - EPS || kelvin > hi + EPS)
          out.push({ start: at.token.start, end: at.token.end, message: L(`${num(kelvin)} K tabloların arasında değil (${num(lo)}–${num(hi)} K); Serpent extrapolasyon yapmaz.`, `${num(kelvin)} K is not between the tables (${num(lo)}–${num(hi)} K); Serpent does not extrapolate.`), severity: "error" });
      }
    }
  });
  return out;
}
