// Named things (material, surface, cell, universe...) and where they are used.
// Works over a Scope: the open file plus the files it is read together with.

import type { CardNode, Token } from "./parser.ts";
import { isPlaceholder } from "./template.ts";
import type { Doc } from "./features.ts";
import type { Slot } from "./resolve.ts";

export interface Use { kind: string; kinds: string[]; name: string; start: number; end: number; def: boolean }
export interface ScopeFile { path: string; doc: Doc; from?: string } // from: the file that includes it
export interface Scope {
  nearby?: ScopeFile[]; // part files in the same folder that no input includes yet
  files: ScopeFile[];   // files[0] is the open file
  own: number;          // files[0..own) are the open file and its includes; the rest come from files that include it
  complete: boolean;    // false: an include could not be read, so "undefined" cannot be trusted
  mains?: Scope[];      // each input that includes the open file, on its own: Serpent never reads two of them together
}

// Not names: fixed words that stand in a name's place.
const WORDS = new Set(["void", "fill", "outside", "all"]);
const TRANS: Record<string, string> = { S: "surf", F: "cell", U: "uni" };

// The names inside one value. A surface expression may hold several: -s1:(s2, #c3
export function usesIn(card: CardNode, slot: Slot): Use[] {
  const { token, param } = slot;
  if (!param || isPlaceholder(token.text)) return [];
  const from = token.start + (token.quoted ? 1 : 0);
  const whole = (kinds: string[], def: boolean): Use => ({ kind: kinds[0], kinds, name: token.text, start: from, end: from + token.text.length, def });
  if ("defines" in param && param.defines) return [whole([param.defines], true)];
  if (!("refers" in param) || !param.refers || WORDS.has(token.text)) return [];
  // A fixed value in a name's place (set gcu -1, src sg -1) is not a name.
  if ("values" in param && param.values?.some((v) => String(v.value) === token.text)) return [];
  if (param.type !== "surf-expr") {
    const t = card.keyword === "trans" ? TRANS[card.values[0]?.text.toUpperCase()] : undefined;
    return [whole(t ? [t] : param.refers, false)];
  }
  const out: Use[] = [];
  const prev = card.values[card.values.indexOf(token) - 1];
  for (const m of token.text.matchAll(/([-+#]*)([^\s():#]+)/g)) {
    if (/^[-+]+$/.test(m[2])) continue;
    const isCell = m[1].includes("#") || (m.index === 0 && prev?.text === "#");
    const start = from + m.index + m[1].length;
    out.push({ kind: isCell ? "cell" : "surf", kinds: [isCell ? "cell" : "surf"], name: m[2], start, end: start + m[2].length, def: false });
  }
  return out;
}

const cache = new WeakMap<Doc, Use[]>();
export function usesOf(doc: Doc): Use[] {
  let all = cache.get(doc);
  if (!all) {
    all = [];
    for (let i = 0; i < doc.cards.length; i++) for (const s of doc.resolved[i].slots) for (const u of usesIn(doc.cards[i], s)) all.push(u);
    cache.set(doc, all);
  }
  return all;
}

export const useAt = (doc: Doc, offset: number) => usesOf(doc).find((u) => offset >= u.start && offset <= u.end);

export function findDef(scope: Scope, kinds: string[], name: string): { file: ScopeFile; token: Token; kind: string } | undefined {
  for (const kind of kinds)
    for (const file of scope.files) {
      const token = file.doc.defs.get(kind)?.get(name);
      if (token) return { file, token, kind };
    }
}

// Also looks in the part files that are not included yet.
export const findDefAround = (scope: Scope, kinds: string[], name: string) =>
  findDef(scope, kinds, name) ?? (scope.nearby?.length ? findDef({ ...scope, files: scope.nearby }, kinds, name) : undefined);

export function namesOf(scope: Scope, kind: string): Set<string> {
  const out = new Set<string>();
  for (const f of scope.files) for (const n of f.doc.defs.get(kind)?.keys() ?? []) out.add(n);
  return out;
}

// Every place that names the same thing, definitions included.
export function occurrences(scope: Scope, kind: string, name: string): { file: ScopeFile; use: Use }[] {
  return scope.files.flatMap((file) => usesOf(file.doc).filter((u) => u.name === name && (u.kinds.length > 1 ? findDef(scope, u.kinds, name)?.kind : u.kind) === kind).map((use) => ({ file, use })));
}

// The same over several inputs that share files. An input joins when a file it
// reads has the name: renaming it there would break that input otherwise.
export function sharedOccurrences(inputs: Scope[], path: string, kind: string, name: string) {
  const found = new Map<string, { file: ScopeFile; use: Use }>();
  const touched = new Set([path]), joined = new Set<Scope>();
  for (let more = true; more;) {
    more = false;
    for (const s of inputs) {
      if (joined.has(s) || !s.files.some((f) => touched.has(f.path))) continue;
      joined.add(s);
      more = true;
      for (const o of occurrences(s, kind, name)) { found.set(`${o.file.path} ${o.use.start}`, o); touched.add(o.file.path); }
    }
  }
  return { list: [...found.values()], inputs: [...joined] };
}

// ---------- closest name ----------

// Edit distance where swapping two neighbours is the cheapest step.
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 0.75);
    }
  return d[a.length][b.length];
}

// The name that was probably meant, or undefined when there is no clear one.
// Names that differ only in their numbering (s1 / s2, fuelA03 / fuelC03) are different things, not typos.
export function closest(word: string, names: Iterable<string>, max = word.length <= 4 ? 1 : 2): string | undefined {
  const bare = (s: string) => s.replace(/[A-Z]?\d+/g, "0");
  // A key pressed twice (fuel122 for fuel12) is a typo even inside a number.
  const doubled = (a: string, b: string) => [...a].some((c, i) => i > 0 && c === a[i - 1] && a.slice(0, i) + a.slice(i + 1) === b);
  let best: string | undefined, bestD = max + 1, tie = false;
  for (const n of names) {
    if (n === word || Math.abs(n.length - word.length) > max) continue;
    const sameCase = n.toLowerCase() === word.toLowerCase();
    if (!sameCase && bare(n) === bare(word) && !doubled(word, n)) continue;
    const d = sameCase ? 0.5 : distance(word, n);
    if (d < bestD) { best = n; bestD = d; tie = false; } else if (d === bestD) tie = true;
  }
  return tie || bestD >= word.length ? undefined : best;
}
