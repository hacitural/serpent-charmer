// Says what a written value does, in a few words: "-10.4" -> "10.4 g/cm³".

import { isNumber, type CardNode } from "./parser.ts";
import type { Text } from "./data.ts";
import { inLang, L, unitOf } from "./lang.ts";
import type { Resolved, Slot } from "./resolve.ts";
import { isPlaceholder } from "./template.ts";
import { libraryName, type Library, type Table } from "./library.ts";

const ELEMENTS = ("n H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe "
  + "Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm").split(" ");

// Rounds away 0.30000000000000004; keeps what was written otherwise.
const num = (x: number) => String(Number(x.toPrecision(6)));

export const means = (m: { text: Text }, value: number) => inLang(m.text).replace("{}", num(Math.abs(value)));

// 92235.09c -> "U-235 (92×1000 + 235), ..."; 922350 is the form without cross sections.
export function nuclide(text: string, table?: Table & { from: string }): string | undefined {
  const [id, lib] = text.split(".");
  const library = lib ? `, ${L("kütüphane", "library")} ${lib}${table ? ` (${num(table.kelvin)} K; ${libraryName(table.from)})` : ""}` : "";
  if (/^[A-Z][a-z]?-\d{1,3}m?$/.test(id)) return lib ? `${id}${library}` : undefined;
  const el = (z: number) => (z > 0 ? ELEMENTS[z] : undefined);
  const zai = /^(\d{1,3})(\d{3})([01])$/.exec(id);
  if (zai && !lib) {
    const z = Number(zai[1]), a = Number(zai[2]);
    if (el(z) && a >= z && a <= 3 * z + 1) return `${el(z)}-${a}${zai[3] === "1" ? "m" : ""} (${z}×10000 + ${a}×10 + ${zai[3]})`;
  }
  const m = /^(\d{1,3})(\d{3})$/.exec(id);
  if (!m) return undefined;
  const z = Number(m[1]), a = Number(m[2]), name = el(z);
  if (!name) return undefined;
  if (a === 0) return `${L("doğal", "natural")} ${name} (${z}×1000)${library}`;
  // The library says it outright; otherwise the number has to tell.
  if (table?.isomer) return `${name}-${table.za % 1000}m, metastable${library}`;
  if (a < 300) return `${name}-${a} (${z}×1000 + ${a})${library}`;
  // Metastable: only the last two digits are those of the real mass number.
  const real = [0, 100, 200].map((h) => h + (a % 100)).sort((p, q) => Math.abs(p - 2.4 * z) - Math.abs(q - 2.4 * z))[0];
  return `${name}-${real}m, metastable${library}`;
}

// The two sides of a surface, as used in a cell. Only where the side is certain.
export function sideOf(type: string, sign: string): string | undefined {
  const axis = /^p([xyz])$/.exec(type)?.[1];
  if (axis) return axis === "z" ? (sign ? L("altı", "below") : L("üstü", "above")) : sign ? L(`küçük ${axis} tarafı`, `side of smaller ${axis}`) : L(`büyük ${axis} tarafı`, `side of larger ${axis}`);
  if (["plane", "quadratic", "mplane", "x", "y", "z", "inf"].includes(type)) return undefined;
  return sign ? L("içi", "inside") : L("dışı", "outside");
}

// Numbers written after a surface type.
export function sizesAfter(r: Resolved, slot: Slot): string[] {
  const out: string[] = [];
  for (let i = r.slots.indexOf(slot) + 1; i < r.slots.length && r.slots[i].kind === "surf-param"; i++) out.push(r.slots[i].token.text);
  return out;
}

// A line about the card as a whole.
export function cardFact(card: CardNode, r: Resolved): string | undefined {
  if (card.keyword !== "set pop") return undefined;
  const [npg, ngen, nskip] = r.slots.map((s) => Number(s.token.text));
  if (!(npg > 0 && ngen > 0)) return undefined;
  const total = String(npg * ngen).replace(/\B(?=(\d{3})+$)/g, " ");
  return L(`Seninki: ${npg} × ${ngen} = **${total} aktif nötron**${nskip >= 0 ? `, önce ${nskip} generation atılır` : ""}`,
    `Yours: ${npg} × ${ngen} = **${total} active neutrons**${nskip >= 0 ? `, after skipping ${nskip} generations` : ""}`);
}

const isThermTable = (card: CardNode, slot: Slot) => /^therm(stoch)?$/.test(card.keyword) && /^LIB/.test(slot.param?.name ?? "");

// The temperatures the user's library has for this nuclide or thermal table.
export function available(card: CardNode, slot: Slot, library?: Library): string | undefined {
  const v = slot.token.text;
  if (!library || isPlaceholder(v) || !(slot.param?.type === "nuclide" || isThermTable(card, slot))) return undefined;
  const groups = library.siblings(v);
  if (!groups.length) return undefined;
  const name = v.split(".")[0];
  return `**${L(`Kütüphanende ${name}`, `${name} in your library`)}:**\n\n${groups.map((g) => `- ${libraryName(g.from)}: ${g.tables.map((t) => `\`${t.id.slice(name.length)}\` ${num(t.kelvin)} K`).join(" · ")}`).join("\n")}`;
}

export function explain(card: CardNode, r: Resolved, slot: Slot, defType?: string, library?: Library): string | undefined {
  const p = slot.param, v = slot.token.text;
  if (!p || slot.token.quoted || isPlaceholder(v)) return undefined;
  const same = (s: Slot) => s.param?.name === p.name && s.kind === slot.kind;

  if ("values" in p && p.values) {
    const hit = p.values.find((x) => String(x.value) === v || (p.ignoreCase && String(x.value).toLowerCase() === v.toLowerCase()));
    if (hit) return inLang(hit.description).replace(/\.$/, "");
  }
  if (p.type === "nuclide" || p.name === "ZA") return nuclide(v, p.type === "nuclide" ? library?.find(v) : undefined);
  if (isThermTable(card, slot)) {
    const table = library?.find(v);
    return table?.therm ? `${num(table.kelvin)} K ${L("tablosu", "table")} (${libraryName(table.from)})` : undefined;
  }
  if (p.type === "surf-expr") {
    const side = defType && /^-?[^\s():#-][^\s():#]*$/.test(v) ? sideOf(defType, v[0] === "-" ? "-" : "") : undefined;
    const name = v.replace(/^-/, "");
    return side && L(`${name} yüzeyinin ${side}`, `surface ${name}: ${side}`);
  }
  if (!isNumber(v)) return undefined;
  const x = Number(v);

  if ("means" in p && p.means) {
    const m = p.means.find((q) => q.write < 0 === x < 0)!;
    if (card.keyword === "mat" && p.name === "FRAC" && card.values[1]?.text === "sum") return `${num(Math.abs(x))} ${x < 0 ? "g/cm³" : L("atom/(b·cm)", "atoms/(b·cm)")}`;
    if (slot.group === undefined) return means(m, x);
    // A share of the total says more than the bare number.
    const all = r.slots.filter(same).map((s) => Number(s.token.text));
    if (!all.every((y) => y < 0 === x < 0)) return means(m, x);
    const total = all.reduce((a, b) => a + b, 0);
    const kind = /atom|hacim|kütle/.exec(m.text.tr)?.[0];
    const share = num(Number(((100 * x) / total).toPrecision(4)));
    return total ? L(`${kind}ce %${share}`, `${share}% ${{ atom: "by atoms", hacim: "by volume", "kütle": "by mass" }[kind!]}`) : undefined;
  }
  // Radii of a pin: the region the radius closes.
  if (slot.group !== undefined && p.name === "R" && ["pin", "particle", "nest"].includes(card.keyword)) {
    const before = r.slots.filter(same).filter((s) => s.group! < slot.group!).pop();
    const from = before ? Number(before.token.text) : 0;
    if (!(x > from)) return undefined;
    const mat = r.slots.filter((s) => s.group === slot.group && s.param?.type === "ref").pop()?.token.text;
    return `${mat ? `${mat}: ` : ""}${num(from)} - ${num(x)} cm, ${L("kalınlık", "thickness")} ${num(x - from)} cm`;
  }
  // Detector mesh: the width of one bin.
  if (slot.option && /^d[xyz]$/.test(slot.option.key) && /^N/.test(p.name)) {
    const i = r.slots.indexOf(slot), width = (Number(r.slots[i - 1]?.token.text) - Number(r.slots[i - 2]?.token.text)) / x;
    return width > 0 ? `${num(x)} bin${L(", her biri", "s of")} ${num(width)} cm` : undefined;
  }
  const unit = p.unit && !/veya/.test(p.unit) ? ` ${unitOf(p.unit)}` : "";
  if (slot.kind === "surf-param" && x > 0) {
    if (/^Yarıçap$/.test(p.description.tr)) return L(`yarıçap ${num(x)} cm, çap ${num(2 * x)} cm`, `radius ${num(x)} cm, diameter ${num(2 * x)} cm`);
    if (/^Yarı genişlik/.test(p.description.tr)) return L(`yarı genişlik ${num(x)} cm, tam genişlik ${num(2 * x)} cm`, `half-width ${num(x)} cm, full width ${num(2 * x)} cm`);
  }
  if (p.unit === "W" && x >= 1e6) return `${num(x / 1e6)} MW`;
  if (p.unit === "MeV" && x > 0 && x < 0.01) return x < 1e-3 ? `${num(x * 1e6)} eV` : `${num(x * 1e3)} keV`;
  return unit ? `${num(x)}${unit}` : undefined;
}
