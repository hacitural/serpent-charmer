// Checks that need more than one card: names that are never defined, names
// defined twice, and words that look like a misspelt card.

import type { Problem } from "./features.ts";
import type { CardNode, Token } from "./parser.ts";
import type { Index } from "./resolve.ts";
import { closest, findDef, findDefAround, namesOf, usesOf, type Scope, type Use } from "./names.ts";
import { formTemplate } from "./template.ts";
import { L } from "./lang.ts";

const KIND: Record<string, string> = {
  mat: "material", surf: "surface", cell: "cell", uni: "universe", therm: "thermal scattering (therm)", det: "detector", ene: "energy grid (ene)", branch: "branch", rep: "reprocessor (rep)",
};
const kindOf = (k: string) => (k === "mat" ? L("malzeme", KIND.mat) : KIND[k] ?? k);
// Cards without a database entry that create universes; their values are taken as defined.
const UNIVERSE_CARDS = new Set(["pbed", "solid", "umsh", "voro"]);
const UNUSED = ["mat", "surf", "uni", "therm"]; // faded when never used; cells, detectors and grids are ends in themselves
const MAIN = new Set(["set acelib", "set pop", "set nps"]); // present in a complete input

export function crossCheck(index: Index, scope: Scope): Problem[] {
  const doc = scope.files[0].doc;
  const out: Problem[] = [];
  const cards = scope.files.flatMap((f) => f.doc.cards);
  const isMain = cards.some((c) => MAIN.has(c.keyword));
  const lineStart = (offset: number) => doc.text.lastIndexOf("\n", offset - 1) + 1;
  const firstOnLine = (t: Token) => doc.text.slice(lineStart(t.start), t.start).trim() === "";

  // A misspelt card keyword is read as a value of the card before it.
  const misspelt = new Set<number>();
  const keywords = [...index.cardWords].filter((w) => w.length >= 3);
  const checkWord = (t: Token) => {
    // A card has values after its keyword; a word alone on its line is a name.
    const rest = /^[^\n%]*/.exec(doc.text.slice(t.end))![0];
    if (!rest.trim()) return false;
    if (t.quoted || !/^[A-Za-z]{3,}$/.test(t.text) || !firstOnLine(t)) return false;
    if (Object.keys(KIND).some((k) => findDef(scope, [k], t.text))) return false;
    const meant = closest(t.text, keywords, 1);
    if (!meant) return false;
    misspelt.add(t.start);
    out.push({ start: t.start, end: t.end, message: L(`${t.text} bir card değil. Şunu mu demek istedin: ${meant}?`, `${t.text} is not a card. Did you mean ${meant}?`), severity: "warning", fixes: [replace(t, meant)] });
    return true;
  };
  doc.cards.forEach((card, i) => {
    const r = doc.resolved[i];
    if (!r.entry) return;
    const keys = new Set((r.form?.options ?? []).map((o) => o.key));
    // Where a name belongs, an unknown word can only be judged with the whole input at hand.
    const names = isMain && scope.complete ? new Set<Token>() : new Set(r.slots.filter((s) => s.param && "refers" in s.param && s.param.refers).map((s) => s.token));
    for (const t of card.values) if (!keys.has(t.text) && !names.has(t)) checkWord(t);
  });
  const first = doc.tokens[0];
  if (first && (!doc.cards.length || first.start < doc.cards[0].start) && !checkWord(first) && doc.cards.some((c) => MAIN.has(c.keyword)))
    out.push({ start: first.start, end: first.end, message: L("Burada bir card adı bekleniyor (mat, surf, cell, set...).", "A card name is expected here (mat, surf, cell, set...)."), severity: "error" });

  // Defined twice, in this file or in the files it includes.
  const seen = new Set<string>();
  for (const f of scope.files.slice(1, scope.own)) for (const u of usesOf(f.doc)) if (u.def) seen.add(`${u.kind} ${u.name}`);
  const DUPLICATE = new Set(["mat", "surf", "cell"]);
  for (const u of usesOf(doc)) {
    if (!u.def || !DUPLICATE.has(u.kind)) continue;
    const key = `${u.kind} ${u.name}`;
    if (seen.has(key)) out.push({ start: u.start, end: u.end, message: L(`${u.name} adlı ${kindOf(u.kind)} ikinci kez tanımlanıyor.`, `The ${kindOf(u.kind)} ${u.name} is defined twice.`), severity: "warning" });
    seen.add(key);
  }

  // Never defined. Certain only for an input whose every file is at hand; in a
  // draft only a name that is almost another one is reported.
  const whole = isMain && scope.complete;
  const isDefined = definedIn(index, scope);
  let ci = 0;
  for (const u of usesOf(doc)) {
    if (u.def || misspelt.has(u.start) || isDefined(u)) continue;
    while (ci + 1 < doc.cards.length && doc.cards[ci + 1].start <= u.start) ci++;
    if (!whole && findDefAround(scope, u.kinds, u.name)) continue;
    const around = whole ? scope : { ...scope, files: [...scope.files, ...(scope.nearby ?? [])] };
    const meant = closest(u.name, new Set(u.kinds.flatMap((k) => [...namesOf(around, k)])));
    if (!whole && !meant) continue;
    const fixes = meant ? [replace(u, meant)] : [];
    const create = u.kinds.length === 1 ? creation(index, u) : undefined;
    if (create) {
      const at = lineStart(doc.cards[ci].start);
      fixes.push({ title: L(`${u.name} için ${u.kind} card'ı ekle`, `Add a ${u.kind} card for ${u.name}`), edits: [{ start: at, end: at, text: `${create}\n` }] });
    }
    const what = kindName(u);
    const other = u.kinds.length === 1 ? Object.keys(KIND).find((k) => k !== u.kind && findDef(scope, [k], u.name)) : undefined;
    const hint = meant ? L(` Şunu mu demek istedin: ${meant}?`, ` Did you mean ${meant}?`) : other ? L(` Bu ad bir ${kindOf(other)} adı.`, ` It is the name of a ${kindOf(other)}.`) : "";
    out.push({ start: u.start, end: u.end, message: `${L(`${u.name} adlı ${what} tanımlı değil.`, `The ${what} ${u.name} is not defined.`)}${hint}`, severity: whole ? "error" : "warning", fixes });
  }

  // A part file of several inputs: a name only some of them define.
  const mains = (scope.mains ?? []).filter(isWhole).map((s) => ({ name: basename(s.files[0].path), has: definedIn(index, s) }));
  if (mains.length > 1) for (const u of usesOf(doc)) {
    if (u.def || misspelt.has(u.start) || !isDefined(u)) continue;
    const without = mains.filter((m) => !m.has(u)).map((m) => m.name);
    if (without.length) out.push({ start: u.start, end: u.end, message: L(`${u.name} adlı ${kindName(u)} şu input'ta tanımlı değil: ${without.join(", ")}.`, `The ${kindName(u)} ${u.name} is not defined in this input: ${without.join(", ")}.`), severity: "warning" });
  }

  // The same seen from the input: names its include files use and nobody defines.
  if (whole && scope.own > 1) {
    const lost = new Map<string, Set<string>>(); // file included here -> names
    for (const f of scope.files.slice(1, scope.own)) {
      let top = f;
      while (top.from && top.from !== scope.files[0].path) top = scope.files.find((x) => x.path === top.from)!;
      for (const u of usesOf(f.doc)) if (!u.def && !isDefined(u)) (lost.get(top.path) ?? lost.set(top.path, new Set()).get(top.path)!).add(`${u.name} (${basename(f.path)})`);
    }
    for (const c of doc.cards) {
      const t = c.keyword === "include" ? c.values[0] : undefined;
      const path = t && [...lost.keys()].find((p) => p === t.text || p.endsWith(`/${t.text.replace(/^(\.\.?\/)+/, "")}`));
      if (!path) continue;
      const names = [...lost.get(path)!];
      out.push({ start: t.start, end: t.end, message: `${L("Include edilen dosyada tanımsız ad var", "The included file uses undefined names")}: ${names.slice(0, 5).join(", ")}${names.length > 5 ? L(` ve ${names.length - 5} ad daha`, ` and ${names.length - 5} more`) : ""}.`, severity: "error" });
      lost.delete(path);
    }
  }

  // Defined but never used: shown faded. Certain only for a whole input.
  if (whole) {
    const used = new Set<string>();
    for (const f of scope.files) {
      for (const u of usesOf(f.doc)) if (!u.def) for (const k of u.kinds) used.add(`${k} ${u.name}`);
      // A card the database does not know may name anything.
      f.doc.cards.forEach((c, i) => { if (!f.doc.resolved[i].entry) for (const t of c.values) for (const k of UNUSED) used.add(`${k} ${t.text}`); });
    }
    for (const u of usesOf(doc)) {
      if (!u.def || !UNUSED.includes(u.kind) || used.has(`${u.kind} ${u.name}`) || (u.kind === "uni" && u.name === "0")) continue;
      out.push({ start: u.start, end: u.end, message: L(`${u.name} adlı ${kindOf(u.kind)} hiçbir yerde kullanılmıyor.`, `The ${kindOf(u.kind)} ${u.name} is never used.`), severity: "hint", unused: true });
    }
  }
  return out;
}

const basename = (path: string) => path.split("/").pop()!;
const kindName = (u: Use) => u.kinds.map(kindOf).join(" / ");
const isWhole = (s: Scope) => s.complete && s.files.some((f) => f.doc.cards.some((c) => MAIN.has(c.keyword)));

// Tells whether a name is defined somewhere in the scope, or built in.
function definedIn(index: Index, scope: Scope): (u: Use) => boolean {
  const extra = new Set(scope.files.flatMap((f) => f.doc.cards).filter((c) => UNIVERSE_CARDS.has(c.keyword)).flatMap((c) => c.values.map((t) => t.text)));
  return (u) =>
    !!findDef(scope, u.kinds, u.name)
    || (u.kinds.includes("uni") && (u.name === "0" || extra.has(u.name)))
    || (u.kinds.includes("ene") && index.energyGrids.has(u.name))
    || (u.kinds.includes("mat") && u.name === "0");
}

const replace = (t: { start: number; end: number }, text: string) => ({ title: L(`${text} yap`, `Change to ${text}`), edits: [{ start: t.start, end: t.end, text }] });

// A new card for the missing name, with the rest left as placeholders.
function creation(index: Index, u: Use): string | undefined {
  if (u.kind !== "surf" && u.kind !== "mat" && u.kind !== "therm") return;
  const card = index.cards.get(u.kind);
  return card && formTemplate(card, card.forms[0], u.kind).replace(/<[^<>]+>/, () => u.name);
}

// "surf" written where "cell" was meant, and the other way round.
export function wrongCard(index: Index, card: CardNode, defs: Map<string, Map<string, Token>>): "cell" | "surf" | undefined {
  const v = card.values.map((t) => t.text);
  const number = (s: string) => /^[+-]?[\d.]+([eE][+-]?\d+)?$/.test(s);
  if (card.keyword === "surf" && v.length >= 3 && !index.surfaces.has(v[1])) {
    if (["fill", "outside", "void"].includes(v[2]) || defs.get("mat")?.has(v[2])) return "cell";
    if (v.slice(3).some((s) => !number(s) && /^[-#(]/.test(s))) return "cell";
  }
  if (card.keyword === "cell" && v.length >= 3) {
    const s = index.surfaces.get(v[1]);
    if (s && v.slice(2).every(number) && !defs.get("surf")?.has(v.at(-1)!.replace(/^-/, "")) && (s.free || s.forms.some((f) => f.params.length === v.length - 2))) return "surf";
  }
}
