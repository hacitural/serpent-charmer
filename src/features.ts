// Editor features on top of the resolver. Pure functions over offsets, so
// they can be tested without an editor; server.ts converts to LSP positions.

import { pathToFileURL } from "node:url";
import type { Card, Form, Option, Param, SurfaceType, Text } from "./data.ts";
import { tokenize, splitCards, splitCommas, isPair, cardAt, isNumber, isInt, type CardNode, type Token } from "./parser.ts";
import { formTemplate, hintOf, isPlaceholder, optionTemplate, placeholder, surfaceTemplate } from "./template.ts";
import { wrongCard } from "./check.ts";
import { closest, findDefAround, namesOf, useAt, type Scope } from "./names.ts";
import { libraryName, type Library } from "./library.ts";
import { materialTemp, tableParam } from "./libcheck.ts";
import { latticeMap } from "./latmap.ts";
import { hex, inRange, palette } from "./color.ts";
import { exampleOf, inLang, L, unitOf } from "./lang.ts";
import { available, cardFact, explain, means, sideOf, sizesAfter } from "./explain.ts";
import { Index, LAYER, pickSurfaceForm, resolve, type Resolved, type Slot, type SlotParam } from "./resolve.ts";

// ---------- document model ----------

export interface Doc {
  text: string;
  tokens: Token[];
  cards: CardNode[];
  resolved: Resolved[];
  defs: Map<string, Map<string, Token>>; // kind -> name -> defining token
}

export function analyze(index: Index, text: string): Doc {
  const tokens = tokenize(text);
  const cards = splitCards(tokens, index.cardWords);
  const resolved = cards.map((c) => {
    let r = resolve(index, c);
    // "rgb 255,40 0": where an integer goes, "255,40" is not a decimal but two values.
    for (let s; (s = r.slots.find((x) => x.param?.type === "int" && isPair(x.token.text))); r = resolve(index, c)) {
      const parts = splitCommas(s.token);
      tokens.splice(tokens.indexOf(s.token), 1, ...parts);
      c.values.splice(c.values.indexOf(s.token), 1, ...parts);
    }
    return r;
  });
  const defs = new Map<string, Map<string, Token>>();
  for (const r of resolved)
    for (const s of r.slots) {
      const kind = s.param && "defines" in s.param ? s.param.defines : undefined;
      if (!kind || isPlaceholder(s.token.text)) continue;
      if (!defs.has(kind)) defs.set(kind, new Map());
      if (!defs.get(kind)!.has(s.token.text)) defs.get(kind)!.set(s.token.text, s.token);
    }
  return { text, tokens, cards, resolved, defs };
}

// ---------- versions ----------

export function newer(since: string | undefined, target: string): boolean {
  if (!since) return false;
  const a = since.split(".").map(Number), b = target.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

// ---------- text helpers ----------

const KIND_NAMES: Record<string, string> = {
  mat: "material", surf: "surface", cell: "cell", uni: "universe", therm: "thermal scattering", det: "detector", trans: "transformation", ene: "energy grid", branch: "branch", rep: "reprocessor",
};

const kindOf = (k: string) => (k === "mat" ? L("malzeme", KIND_NAMES.mat) : KIND_NAMES[k] ?? k);

const isRequired = (p: SlotParam) => !("required" in p) || p.required !== false;
const whenOf = (p: SlotParam) => ("when" in p ? p.when : undefined);

const MAX_VALUES = 8; // longer lists are cut; completion shows all of them
const code = (text: string) => `\`\`\`serpent\n${text.trimEnd()}\n\`\`\``;
// First sentence, for one-line rows.
const short = (p: SlotParam) => ("brief" in p && p.brief ? inLang(p.brief) : "hint" in p && p.hint ? inLang(p.hint) : inLang(p.description).split(/\.\s/)[0].replace(/\.$/, ""));

const needed = (when?: Text) => (when ? ["", `**${L("Ne zaman zorunlu", "When it is required")}:** ${inLang(when)}.`] : []);

function paramLine(p: SlotParam): string {
  const bits = [`**${p.name}**`];
  if (p.unit) bits.push(unitOf(p.unit));
  if (!isRequired(p)) bits.push(whenOf(p) ? L("duruma bağlı zorunlu", "required in some cases") : L("opsiyonel", "optional"));
  if ("default" in p && p.default !== undefined) bits.push(`${L("varsayılan", "default")}: ${p.default}`);
  return bits.join(" · ");
}

// "now" is what the written value does (explain.ts).
function paramDoc(p: SlotParam, value?: string, now?: string): string {
  const out = [now ? `**${p.name}** · \`${value}\` → **${now}**` : paramLine(p), "", inLang(p.description), ...needed(whenOf(p))];
  const rows: string[] = [];
  if ("means" in p) for (const m of p.means ?? []) rows.push(`- \`${m.write}\` → ${means(m, m.write)}`);
  if ("values" in p && p.values) {
    const list = p.values.length > MAX_VALUES + 1 ? p.values.slice(0, MAX_VALUES) : p.values;
    if (p.type !== "keyword") for (const v of list) rows.push(`- \`${v.value}\` → ${inLang(v.description).replace(/\.$/, "")}${v.since ? ` _(${v.since}+)_` : ""}`);
    if (list.length < p.values.length) rows.push(L(`- … ${p.values.length - list.length} değer daha (Ctrl+Space hepsini gösterir)`, `- … ${p.values.length - list.length} more values (Ctrl+Space shows all of them)`));
  }
  if (rows.length) out.push("", `**${L("Yazarsan", "If you write")}:**`, "", ...rows);
  if ("rules" in p && p.rules?.length === 1) out.push("", `**${L("İpucu", "Tip")}:** ${inLang(p.rules[0])}`);
  else if ("rules" in p && p.rules) out.push("", `**${L("İpucu", "Tip")}:**`, "", ...p.rules.map((r) => `- ${inLang(r)}`));
  return out.join("\n");
}

const wikiLink = (url?: string, detail = false) => (url ? `\n\n[${detail ? L("Ayrıntı: ", "Details: ") : ""}Serpent wiki](${url})` : "");

function optionDoc(o: Option, card: string): string {
  const sig = [o.key, ...o.params.map((p) => p.name)].join(" ");
  const out = [L(`**${o.key}** · ${card} içinde ${o.when ? "duruma bağlı zorunlu" : "opsiyonel"} girdi${o.repeatable ? ", birden çok kez yazılabilir" : ""}`,
    `**${o.key}** · ${o.when ? "required in some cases" : "optional"} in ${card}${o.repeatable ? ", can be written several times" : ""}`), "", inLang(o.description), ...needed(o.when), "", code(exampleOf(o) ?? sig), ""];
  for (const p of o.params) out.push(`- \`${p.name}\`${p.unit ? ` (${unitOf(p.unit)})` : ""} ${inLang(p.description)}`, ...(p.rules ?? []).map((r) => `  - ${inLang(r)}`));
  return out.join("\n").trimEnd();
}

// shown: the form in use. The others are listed in one line each.
function cardDoc(entry: Card, target: string, shown: Form = entry.forms[0], now?: string): string {
  const out = [`**${entry.card}** · ${inLang(entry.summary)}`];
  if (now) out.push("", now);
  if (shown.summary) out.push("", `_${inLang(shown.summary)}_`);
  out.push("", code(exampleOf(shown) ?? shown.syntax));
  // Three lists: always required, required in some cases, optional.
  const must: string[] = [], depends: string[] = [], free: string[] = [];
  const add = (p: SlotParam, more: { repeated?: boolean; optional?: boolean } = {}) => {
    const when = whenOf(p), open = more.optional || !isRequired(p), list = when ? depends : open ? free : must;
    const preset = open && "default" in p && p.default !== undefined ? ` _(${L("varsayılan", "default")}: ${p.default})_` : "";
    list.push(`- \`${p.name}\` ${when ? `**${inLang(when)}:** ` : ""}${short(p)}${preset}${more.repeated ? L(" _(tekrarlanır)_", " _(repeats)_") : ""}`);
  };
  shown.params.forEach((p) => add(p));
  // template: false marks a list that is normally left out (set xenon).
  shown.repeat?.params.forEach((p) => add(p, { repeated: true, optional: shown.repeat!.template === false }));
  shown.repeat?.last?.forEach((p) => add(p));
  for (const c of shown.counted ?? []) { add(c.count); add(c.item, { repeated: true }); }
  if (shown.layers) { [LAYER.mat, LAYER.type, LAYER.size].forEach((p) => add(p, { repeated: true })); add(LAYER.last); }
  if (entry.card === "surf") must.push(L("- sonra tipin ölçüleri; hangileri olduğunu görmek için tipin üstüne gel", "- then the sizes of the type; hover over the type to see which ones"));
  const options = shown.options ?? [], written = (o: Option) => `\`${(exampleOf(o) ?? o.key).split("%")[0].trim()}\``;
  for (const o of options) if (o.when) depends.push(`- ${written(o)} **${inLang(o.when)}:** ${inLang(o.brief ?? o.description)}`);
  for (const o of options) if (!o.when && o.brief && !o.rare) free.push(`- ${written(o)} ${inLang(o.brief)}`);
  const rest = options.filter((o) => !o.when && (o.rare || !o.brief));
  if (rest.length) free.push(`- ${free.length ? L("diğerleri: ", "others: ") : ""}${rest.map((o) => `\`${o.key}\`${o.brief ? ` ${inLang(o.brief)}` : ""}`).join(" · ")}`);
  for (const [title, rows] of [[L("Zorunlu girdiler", "Required inputs"), must], [L("Duruma bağlı zorunlu girdiler", "Inputs required in some cases"), depends], [L("Opsiyonel girdiler", "Optional inputs"), free]] as const) if (rows.length) out.push("", `**${title}:**`, "", ...rows);
  const others = entry.forms.filter((f) => f !== shown);
  if (others.length) out.push("", `**${L("Diğer yazımlar", "Other forms")}:**`, "", ...others.map((f) => `- \`${f.syntax}\``));
  if (entry.notes?.length) out.push("", `**${L("Dikkat", "Note")}:**`, "", ...entry.notes.map((n) => `- ${inLang(n)}`));
  if (newer(entry.since, target)) out.push("", `⚠ Serpent ${entry.since} ${L("ve sonrası", "and later")}.`);
  out.push("", `[Serpent wiki](${entry.source})`);
  return out.join("\n");
}

// written: the numbers after the type, shown next to their names.
function surfaceDoc(s: SurfaceType, target: string, written: string[] = []): string {
  const out = [`**${s.type}**${s.aliases ? ` (= ${s.aliases.join(", ")})` : ""} · ${inLang(s.summary)}`];
  const form = s.free ? s.forms[0] : s.forms[pickSurfaceForm(s, written.length)];
  out.push("", code(exampleOf(s) ?? `surf NAME ${s.type} ${form.params.map((p) => p.name).join(" ")}`), "");
  form.params.forEach((p, i) => out.push(`- \`${p.name}\`${written[i] && !s.free ? ` = ${written[i]}` : ""}${p.unit ? ` ${unitOf(p.unit)}` : ""} · ${inLang(p.description)}`));
  for (const f of s.forms) if (f !== form) out.push("", `${L("Diğer yazım", "Other form")}: \`${s.type} ${f.params.map((p) => p.name).join(" ")}\``);
  const sides = sideOf(s.type, "-");
  if (sides) out.push("", `${L("cell içinde", "in a cell,")} \`-s1\` → ${sides}, \`s1\` → ${sideOf(s.type, "")}`);
  if (s.note) out.push("", inLang(s.note));
  if (newer(s.since, target)) out.push("", L(`⚠ Serpent ${s.since} ve sonrası; ${target} bu tipi tanımaz.`, `⚠ Serpent ${s.since} and later; ${target} does not know this type.`));
  return out.join("\n");
}

// ---------- hover ----------

// The file alone, for callers without a workspace.
const alone = (doc: Doc): Scope => ({ files: [{ path: "", doc }], own: 1, complete: false });

// The text of the card that holds offset, without what follows it; long cards are cut.
function cardText(doc: Doc, offset: number): string {
  const c = doc.cards[cardAt(doc.cards, offset)];
  const lines = doc.text.slice(c.start, c.end).split("\n");
  return (lines.length > 12 ? [...lines.slice(0, 12), "..."] : lines).join("\n");
}

export function hover(index: Index, doc: Doc, offset: number, target: string, scope: Scope = alone(doc), library?: Library, uri?: string): { text: string; start: number; end: number } | null {
  const ci = cardAt(doc.cards, offset);
  if (ci < 0) return null;
  const card = doc.cards[ci];
  const r = doc.resolved[ci];
  const head = card.head.find((t) => offset >= t.start && offset <= t.end);
  if (head) {
    if (card.keyword.startsWith("set ") && head === card.head[0]) return { text: L("**set** · Hesap seçenekleri. Arkasından option adı gelir.", "**set** · Calculation options. The name of the option follows."), start: head.start, end: head.end };
    if (r.entry) return { text: cardDoc(r.entry, target, r.form, cardFact(card, r)), start: card.start, end: card.head[card.head.length - 1].end };
    const known = card.keyword.startsWith("set ") ? index.setOptions.has(card.keyword.slice(4)) : index.cardWords.has(card.keyword);
    const since = index.since.get(card.keyword);
    const text = known
      ? `**${card.keyword}** · ${L("Bu card için henüz ayrıntılı bilgi yok", "There are no details for this card yet")}.${since ? `\n\n⚠ Serpent ${since} ${L("ve sonrası", "and later")}.` : ""}`
      : `**${card.keyword}** · ${L("Bilinmeyen keyword", "Unknown keyword")}.`;
    return { text, start: head.start, end: head.end };
  }
  const slot = r.slots.find((s) => offset >= s.token.start && offset <= s.token.end);
  if (!slot) return null;
  const range = { start: slot.token.start, end: slot.token.end };
  if (slot.kind === "option-key" && slot.option) return { text: optionDoc(slot.option, card.keyword) + wikiLink(slot.option.wiki ?? r.entry?.source, !!slot.option.wiki), ...range };
  const surface = slot.surface ?? r.surface;
  if (slot.param?.type === "surface-type" && surface) return { text: surfaceDoc(surface, target, sizesAfter(r, slot)), ...range };
  if (slot.kind === "fill") return { text: L("**fill** · Bölgeyi bir universe ile doldurur; arkasından universe adı gelir.", "**fill** · Fills the region with a universe; the name of the universe follows."), ...range };
  if (!slot.param) return { text: L("Bu card bu kadar değer almıyor (fazla değer).", "This card does not take this many values (extra value)."), ...range };
  const use = useAt(doc, offset);
  const def = use && !use.def ? findDefAround(scope, use.kinds, use.name) : undefined;
  const defType = def?.kind === "surf" ? def.file.doc.resolved[cardAt(def.file.doc.cards, def.token.start)]?.surface?.type : undefined;
  let text = paramDoc(slot.param, slot.token.text, explain(card, r, slot, defType, library));
  const tables = available(card, slot, library);
  if (tables) text += `\n\n${tables}`;
  const own = ("wiki" in slot.param ? slot.param.wiki : undefined) ?? slot.option?.wiki;
  text += wikiLink(own ?? r.entry?.source, !!own);
  if (card.keyword === "lat" && slot.token === card.values[0]) { const map = latticeMap(card, undefined, uri); if (map) text = `${map}\n\n${text}`; }
  if (def) {
    const where = def.file.doc === doc ? "" : `${def.file.path.split("/").pop()}, `;
    text += `\n\n${L(`**${use!.name}** tanımı`, `Definition of **${use!.name}**`)} · ${where}${L("satır", "line")} ${lineOf(def.file.doc.text, def.token.start) + 1}${scope.nearby?.includes(def.file) ? L(" (bu dosya henüz include edilmemiş)", " (this file is not included yet)") : ""}\n\n${code(cardText(def.file.doc, def.token.start))}`;
    const map = latticeMap(def.file.doc.cards[cardAt(def.file.doc.cards, def.token.start)], undefined, uri && (def.file.doc === doc ? uri : pathToFileURL(def.file.path).href));
    if (map) text = `${map}\n\n${text}`; // first, so that it is seen without scrolling
  }
  return { text, ...range };
}

export const lineOf = (text: string, offset: number) => {
  let n = 0;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

// ---------- completion ----------

export interface Item { label: string; kind: "card" | "option" | "value" | "surface" | "ref" | "set" | "colour"; insert?: string; detail?: string; doc?: string; template?: string; sort?: string }

export function complete(index: Index, doc: Doc, offset: number, target: string, scope: Scope = alone(doc), library?: Library): { items: Item[]; start: number; end: number; colourEnd?: number } {
  // The word being typed (if any) is replaced by the completion; a <...>
  // placeholder is replaced as a whole.
  const typing = doc.tokens.find((t) => offset > t.start && offset <= t.end && !t.quoted)
    ?? doc.tokens.find((t) => offset === t.start && isPlaceholder(t.text));
  const atPlaceholder = !!typing && isPlaceholder(typing.text);
  const end = atPlaceholder ? typing.end : offset;
  const start = typing ? typing.start : offset;
  const lineStart = doc.text.lastIndexOf("\n", start - 1) + 1;
  const firstOnLine = doc.text.slice(lineStart, start).trim() === "";

  const ci = cardAt(doc.cards, start - 1);
  const items: Item[] = [];
  // Templates only where nothing follows yet: renaming the keyword of a
  // written card must not insert a second set of values.
  const lineEnd = doc.text.indexOf("\n", end);
  const nextToken = doc.tokens.find((t) => t.start >= end && (lineEnd < 0 || t.start < lineEnd));
  const blank = !nextToken;
  const strip = (list: Item[], keep: boolean) => (keep ? list : unique(list.map((i) => ({ ...i, template: undefined }))));
  const cardItems = () => strip(cardKeywordItems(index, target), blank);

  if (ci < 0) return { items: cardItems(), start, end };
  const card = doc.cards[ci];

  // "set" followed by the option being typed.
  if (card.keyword === "set" || (card.keyword.startsWith("set ") && typing === card.head[1])) {
    return { items: strip(setItems(index, target), blank), start, end };
  }
  if (typing && card.head.includes(typing)) return { items: cardItems(), start, end };

  // Resolve the card with only the values before the cursor.
  const before: CardNode = { ...card, values: card.values.filter((t) => t.end < start || (t.end <= start && t !== typing)) };
  const r = resolve(index, before);
  const next = r.next;

  if (r.entry) {
    // Fixed words of other forms at this position (cell: fill / outside).
    const pos = before.values.length;
    for (const f of r.entry.forms) {
      const p = f.params[pos];
      const picksForm = f.match?.some((m) => m.index === pos); // lat TYPE: every form's values
      if (p?.type === "keyword" || picksForm)
        for (const v of p?.values ?? []) if (!newer(v.since, target)) items.push({ label: String(v.value), kind: "value", detail: inLang(f.summary), doc: inLang(v.description), sort: "0" });
    }
  }
  // "92235." : the tables the user's library has for it. In therm a word after
  // the name is a table, whichever form the card turns out to be.
  const thermWord = /^therm(stoch)?$/.test(card.keyword) && r.slots.length > 0 && /^[A-Za-z]/.test(typing?.text ?? "");
  if (library && typing && next.param && /^[^.\s<]+\.\w*$/.test(typing.text) && (tableParam(card, next.param) || thermWord)) {
    const temp = materialTemp(card, r);
    return { items: libraryItems(library, typing.text, temp?.kelvin), start, end };
  }
  if (next.param) {
    const values = valueItems(index, scope, next.param, target, ["pin", "particle", "nest"].includes(card.keyword) && r.slots.length > 0);
    items.push(...strip(values, blank).filter((v) => !items.some((i) => i.label === v.label && !v.template)));
  }
  if (next.option?.key === "rgb" && next.index === 0) {
    // A ready colour fills all three values, so the blanks after this one go too.
    const rest = atPlaceholder ? doc.tokens.slice(doc.tokens.indexOf(typing) + 1).slice(0, 2) : [];
    const all = rest.length === 2 && rest.every((t) => isPlaceholder(t.text)) && !doc.text.slice(end, rest[1].end).includes("\n");
    if (blank || all) {
      const list = palette().map((c, i): Item => ({ label: c.name, kind: "colour", detail: c.rgb.join(" "), doc: hex(c.rgb), insert: c.rgb.join(" "), sort: `0${String(i).padStart(2, "0")}` }));
      return { items: [...items, ...list], start, end, colourEnd: all ? rest[1].end : end };
    }
  }
  if (atPlaceholder) return { items, start, end };
  for (const o of next.options ?? []) {
    if (newer(o.since, target)) continue;
    const used = r.slots.some((s) => s.kind === "option-key" && s.option === o);
    if (used && !o.repeatable) continue;
    items.push({ label: o.key, kind: "option", detail: `${o.key} ${o.params.map((p) => p.name).join(" ")}`, doc: inLang(o.description), sort: "1", template: blank || isPlaceholder(nextToken.text) ? optionTemplate(o) : undefined });
  }
  // A word at the start of a line may also begin a new card.
  if (firstOnLine) items.push(...cardItems().map((i) => ({ ...i, sort: "5" })));
  return { items, start, end };
}

function libraryItems(library: Library, text: string, kelvin?: number): Item[] {
  const name = text.split(".")[0];
  return library.siblings(text).flatMap((g) => g.tables.map((t) => ({ t, from: g.from }))).sort((a, b) => a.t.kelvin - b.t.kelvin).map(({ t, from }, i) => {
    const hot = kelvin !== undefined && t.kelvin > kelvin + 0.01;
    return { label: t.id, kind: "value" as const, detail: `${Number(t.kelvin.toPrecision(6))} K${hot ? L(" · malzemeden sıcak, kullanılamaz", " · hotter than the material, cannot be used") : ""}`, doc: libraryName(from), sort: `${hot ? 1 : 0}${String(i).padStart(3, "0")}` };
  }).filter((i) => i.label.startsWith(name));
}

const unique = (list: Item[]) => list.filter((a, i) => list.findIndex((b) => b.label === a.label) === i);

function valueItems(index: Index, scope: Scope, p: SlotParam, target: string, inPin: boolean): Item[] {
  const out: Item[] = [];
  const hint = paramLine(p).replace(/\*\*/g, "");
  if (p.type === "surface-type") {
    for (const s of index.db.surfaces) {
      if (newer(s.since, target)) continue;
      for (const name of [s.type, ...(s.aliases ?? [])])
        s.forms.forEach((f, i) => out.push({ label: name, kind: "surface", detail: f.params.map((x) => x.name).join(" "), doc: inLang(s.summary), sort: "0", template: surfaceTemplate(s, i, name) }));
    }
    return out;
  }
  if ("values" in p && p.values)
    for (const v of p.values) if (!newer(v.since, target)) out.push({ label: String(v.value), kind: "value", detail: p.name, doc: inLang(v.description), sort: "0" });
  if ("refers" in p && p.refers) {
    for (const k of p.refers)
    {
      const here = namesOf(scope, k);
      for (const name of here) out.push({ label: name, kind: "ref", detail: kindOf(k), sort: "0" });
      for (const f of scope.nearby ?? [])
        for (const name of f.doc.defs.get(k)?.keys() ?? []) if (!here.has(name)) out.push({ label: name, kind: "ref", detail: `${kindOf(k)}, ${f.path.split("/").pop()} (${L("include edilmemiş", "not included")})`, sort: "0" });
    }
    if (p.refers.includes("mat")) out.push({ label: "void", kind: "value", detail: L("boş bölge", "empty region"), sort: "2" });
    if (p.refers.includes("mat") && inPin) out.push({ label: "fill", kind: "value", detail: L("fill UNI: bölgeyi universe ile doldur", "fill UNI: fill the region with a universe"), sort: "2" });
  }
  // Nothing to choose from: show what is expected, as a placeholder.
  if (!out.length) out.push({ label: `<${p.name}>`, kind: "value", detail: hint, doc: inLang(p.description), sort: "9" });
  return out;
}

function cardKeywordItems(index: Index, target: string): Item[] {
  const out: Item[] = [];
  const seen = new Set<string>();
  for (const c of index.db.cards) for (const k of [c.card, ...(c.aliases ?? [])]) {
    seen.add(k);
    for (const f of c.forms) {
      if (newer(f.since ?? c.since, target)) continue;
      out.push({ label: k, kind: "card", detail: f.syntax, doc: [inLang(c.summary), inLang(f.summary)].filter(Boolean).join(" "), sort: "3", template: formTemplate(c, f, k) });
    }
  }
  out.push({ label: "set", kind: "card", detail: "set OPTION ...", doc: L("Hesap seçenekleri.", "Calculation options."), sort: "3" });
  seen.add("set");
  for (const k of index.db.keywords.cards) {
    if (seen.has(k.name) || newer(k.since, target)) continue;
    out.push({ label: k.name, kind: "card", detail: L("(ayrıntı yok)", "(no details)"), sort: "4" });
  }
  return out;
}

function setItems(index: Index, target: string): Item[] {
  const out: Item[] = [];
  for (const c of index.db.set)
    for (const f of c.forms.filter((x) => !newer(x.since ?? c.since, target)))
      out.push({ label: c.card.slice(4), kind: "set", detail: f.syntax, doc: [inLang(c.summary), inLang(f.summary)].filter(Boolean).join(" "), sort: "0", template: formTemplate(c, f, c.card.slice(4)) });
  const seen = new Set(index.db.set.map((c) => c.card.slice(4)));
  for (const k of index.db.keywords.set) {
    if (seen.has(k.name) || newer(k.since, target)) continue;
    out.push({ label: k.name, kind: "set", detail: L("(ayrıntı yok)", "(no details)"), sort: "1" });
  }
  return out;
}

// ---------- signature help ----------

export interface Signature { label: string; params: { start: number; end: number; doc: string }[]; doc: string }

export function signature(index: Index, doc: Doc, offset: number): { signatures: Signature[]; active: number; activeParam: number } | null {
  const ci = cardAt(doc.cards, offset);
  if (ci < 0) return null;
  const card = doc.cards[ci];
  if (offset <= card.head[card.head.length - 1].end) return null;
  const before: CardNode = { ...card, values: card.values.filter((t) => t.end < offset) };
  const r = resolve(index, before);
  if (!r.entry || !r.form) return null;

  const pieces: { text: string; doc: string }[] = [];
  const add = (text: string, doc: string) => pieces.push({ text, doc });
  let active = -1;
  const slotsN = r.slots.length;

  if (r.surface && r.surfaceForm !== undefined) {
    // surf NAME TYPE + the parameters of the chosen form (longest form shown).
    const forms = r.surface.forms.map((f) => f.params);
    const shown = forms[forms.length - 1];
    add("NAME", paramDoc(r.form.params[0]));
    add(r.surface.type, inLang(r.surface.summary));
    const shortest = Math.min(...forms.map((f) => f.length));
    shown.forEach((p, i) => add(i >= shortest ? `[${p.name}]` : p.name, paramDoc(p)));
    active = Math.min(slotsN, pieces.length - 1);
  } else if (r.next.kind === "option-param" && r.next.option) {
    // Inside an option: show the option's own values (det ... dx XMIN XMAX NX).
    const o = r.next.option;
    add("…", L("Card'ın önceki değerleri.", "The earlier values of the card."));
    add(o.key, inLang(o.description));
    o.params.forEach((p) => add(p.required === false ? `[${p.name}]` : p.name, paramDoc(p)));
    if (o.rest) add(`[${o.rest.name} ...]`, paramDoc(o.rest));
    active = 2 + Math.min(r.next.index ?? 0, o.params.length + (o.rest ? 0 : -1));
  } else {
    r.form.params.forEach((p) => add(p.required === false ? `[${p.name}]` : p.name, paramDoc(p)));
    const optStart = pieces.length;
    if (r.form.options?.length) add("[options]", r.form.options.map((o) => `- **${o.key}** ${o.params.map((p) => p.name).join(" ")}: ${inLang(o.description)}`).join("\n"));
    const countStart = pieces.length;
    for (const c of r.form.counted ?? []) { add(c.count.name, paramDoc(c.count)); add(`${c.item.name} ...`, paramDoc(c.item)); }
    const repStart = pieces.length;
    for (const p of r.form.repeat?.params ?? []) add(p.name, paramDoc(p));
    if (r.form.repeat) add("...", L("Grup tekrarlanır.", "The group repeats."));
    for (const p of r.form.repeat?.last ?? []) add(p.name, paramDoc(p));

    const n = r.next;
    const counted = (r.form.counted ?? []).flatMap((c) => [c.count, c.item]).indexOf(n.param as Param);
    if (counted >= 0) active = countStart + counted;
    else if (n.kind === "param") active = r.form.params.indexOf(n.param as Param);
    else if (n.kind === "option-param") active = optStart;
    else if (n.kind === "option-or-repeat" || n.kind === "repeat") {
      const pos = r.form.repeat ? r.form.repeat.params.indexOf(n.param as Param) : -1;
      active = pos >= 0 ? repStart + pos : optStart;
    }
  }

  let label = card.keyword;
  const params = pieces.map((p) => {
    label += " ";
    const start = label.length;
    label += p.text;
    return { start, end: label.length, doc: p.doc };
  });
  return { signatures: [{ label, params, doc: inLang(r.form.summary ?? r.entry.summary) }], active: 0, activeParam: Math.max(active, 0) };
}

// ---------- inlay hints ----------

export function inlayHints(doc: Doc, from: number, to: number): { offset: number; label: string }[] {
  const out: { offset: number; label: string }[] = [];
  doc.resolved.forEach((r, i) => {
    const c = doc.cards[i];
    if (c.end < from || c.start > to) return;
    for (const s of r.slots) {
      if (!s.param || s.kind === "repeat" || s.kind === "last" || s.kind === "fill" || isPlaceholder(s.token.text)) continue;
      const t = s.param.type;
      if (t === "name" || t === "keyword" || t === "surface-type" || t === "path" || t === "string") continue;
      out.push({ offset: s.token.start, label: `${s.param.name}:` });
    }
  });
  return out;
}

// ---------- outline ----------

export interface Outline { name: string; detail: string; kind: string; start: number; end: number; nameStart: number; nameEnd: number }

// Every card that defines something, in file order.
export function outline(doc: Doc): Outline[] {
  const out: Outline[] = [];
  doc.cards.forEach((c, i) => {
    const def = doc.resolved[i].slots.find((s) => s.param && "defines" in s.param && s.param.defines);
    if (!def || isPlaceholder(def.token.text)) return;
    const rest = c.values.slice(1, 4).map((t) => t.text).join(" ");
    out.push({ name: `${c.keyword} ${def.token.text}`, detail: rest, kind: c.keyword, start: c.start, end: c.end, nameStart: def.token.start, nameEnd: def.token.end });
  });
  return out;
}

// ---------- diagnostics ----------

export interface Problem { start: number; end: number; message: string; severity: "error" | "warning" | "info" | "hint"; unused?: boolean; fixes?: Fix[] }
export interface Fix { title: string; edits: { start: number; end: number; text: string }[] }

// A pin, particle or nest without its outermost material: says what to write and why.
function outerMissing(nest: boolean, before?: Slot): string {
  const edge = before?.kind === "repeat" && before.param?.type === "real" && isNumber(before.token.text) ? before.token.text : "";
  return L(
    `En dıştaki malzeme eksik (MATN). Sona yalnız malzeme adını yaz, ${nest ? "ölçü" : "yarıçap"} yazma; ${edge ? `${edge} cm'den sonrasını` : "en dıştaki bölgeyi"} bu malzeme doldurur.`,
    `The outermost material is missing (MATN). Add only a material name at the end, without a ${nest ? "size" : "radius"}; it fills ${edge ? `everything beyond ${edge} cm` : "the outermost region"}.`,
  );
}

export function diagnostics(index: Index, doc: Doc, target: string): Problem[] {
  const out: Problem[] = [];
  const at = (t: Token, message: string, severity: Problem["severity"] = "error", fixes?: Fix[]) => out.push({ start: t.start, end: t.end, message, severity, fixes });
  // "Did you mean": the end of the message and the edit that does it.
  const meant = (t: Token, names: Iterable<string>): [string, Fix[]] => {
    const n = closest(t.text, names);
    return n ? [L(` Şunu mu demek istedin: ${n}?`, ` Did you mean ${n}?`), [{ title: change(n), edits: [{ start: t.start, end: t.end, text: n }] }]] : ["", []];
  };

  const change = (to: string) => L(`${to} yap`, `Change to ${to}`);

  // Blanks that look like a space but are not one.
  const odd = new Set<Token>();
  for (const t of doc.tokens) {
    if (t.quoted || isPlaceholder(t.text)) continue;
    for (const m of t.text.matchAll(/[\u00a0\u1680\u2000-\u200b\u202f\u205f\u3000\ufeff]+/g)) {
      const start = t.start + m.index, end = start + m[0].length;
      odd.add(t);
      out.push({ start, end, message: L("Burada görünmez özel bir boşluk var (kopyalanan metinden gelir). Serpent bunu boşluk saymaz, normal boşluk yaz.", "There is an invisible special space here (it comes from copied text). Serpent does not read it as a space; use a normal one."), severity: "error", fixes: [{ title: L("Normal boşluk yap", "Change to a normal space"), edits: [{ start, end, text: start === 0 ? "" : " " }] }] });
    }
  }

  doc.cards.forEach((card, ci) => {
    if (card.head.some((t) => odd.has(t)) || card.values.some((t) => odd.has(t))) return; // the rest follows from it
    const r = doc.resolved[ci];
    const head = card.head[card.head.length - 1];
    const todo = card.values.filter((t) => isPlaceholder(t.text));
    // The placeholder shows only the name; the note says what goes there.
    for (const t of todo) {
      const p = r?.slots.find((x) => x.token === t)?.param;
      const what = p ? short(p) : "";
      at(t, `${L("Doldurulacak", "To fill in")}: ${t.text.slice(1, -1)}${what ? ` (${what})` : ""}`, "info");
    }
    if (card.keyword === "set") { at(card.head[0], L("set'ten sonra option adı bekleniyor.", "An option name is expected after set.")); return; }
    if (card.keyword.startsWith("set ") && !index.setOptions.has(card.keyword.slice(4))) {
      const [hint, fixes] = meant(head, index.setOptions);
      at(head, `${L("Bilinmeyen set option", "Unknown set option")}: ${head.text}.${hint}`, "error", fixes);
      return;
    }
    const since = index.since.get(card.keyword);
    if (newer(since, target)) at(head, L(`${card.keyword} Serpent ${since} ile geldi; ${target} tanımaz.`, `${card.keyword} came with Serpent ${since}; ${target} does not know it.`), "warning");
    if (!r.entry) return;

    // One clear message instead of one per value.
    const instead = wrongCard(index, card, doc.defs);
    if (instead) {
      const why = instead === "cell"
        ? L(`Bu satır cell gibi yazılmış (ad, universe, malzeme ya da fill, surface'ler). ${card.keyword} yerine cell mi olacaktı?`, `This line is written like a cell (name, universe, material or fill, surfaces). Should ${card.keyword} be cell?`)
        : L(`Bu satır surf gibi yazılmış (ad, surface tipi, ölçüler). ${card.keyword} yerine surf mü olacaktı?`, `This line is written like a surf (name, surface type, sizes). Should ${card.keyword} be surf?`);
      at(head, why, "error", [{ title: change(instead), edits: [{ start: head.start, end: head.end, text: instead }] }]);
      return;
    }

    for (const s of r.slots) {
      const p = s.param;
      const v = s.token.text;
      if (isPlaceholder(v)) continue;
      if (s.kind === "extra") {
        if (todo.length) continue; // the form may not be settled yet
        if ((r.form?.layers || r.form?.params.some((x) => x.type === "surface-type")) && !r.surface) continue; // the type or the missing value is reported
        at(s.token, L("Fazla değer: bu card bu kadar değer almıyor.", "Extra value: this card does not take this many values."), "warning");
        continue;
      }
      if (s.kind === "option-key" && s.option && newer(s.option.since, target)) at(s.token, L(`${s.option.key} Serpent ${s.option.since} ile geldi.`, `${s.option.key} came with Serpent ${s.option.since}.`), "warning");
      if (!p) continue;
      if (p.type === "surface-type") {
        const surface = s.surface ?? r.surface;
        if (!surface && r.form?.layers && isNumber(v)) {
          // "nest u mat 0.4 ...": written like a pin, the type is missing.
          const name = card.values[0];
          at(s.token, L(`Burada surface tipi bekleniyor. Bütün bölgeler aynı tipteyse tipi addan sonra yaz: nest ${name.text} cyl`, `A surface type is expected here. If all regions have the same type, write it after the name: nest ${name.text} cyl`), "error",
            [{ title: change(`nest ${name.text} cyl`), edits: [{ start: name.end, end: name.end, text: " cyl" }] }]);
        } else if (!surface) {
          const [hint, fixes] = meant(s.token, index.surfaces.keys());
          at(s.token, `${L("Bilinmeyen surface tipi", "Unknown surface type")}: ${v}.${hint}`, "error", fixes);
        }
        else if (newer(surface.since, target)) at(s.token, L(`${v} Serpent ${surface.since} ile geldi; ${target} tanımaz.`, `${v} came with Serpent ${surface.since}; ${target} does not know it.`), "warning");
        continue;
      }
      const values = "values" in p ? p.values : undefined;
      const listed = values?.find((x) => String(x.value) === v || ("ignoreCase" in p && p.ignoreCase && String(x.value).toLowerCase() === v.toLowerCase()));
      if (listed && newer(listed.since, target)) at(s.token, L(`${v} değeri Serpent ${listed.since} ile geldi.`, `The value ${v} came with Serpent ${listed.since}.`), "warning");
      const type = p.type ?? "real"; // surface parameters are numbers
      if (type === "enum" && values && !listed) at(s.token, `${L(`${p.name} için geçersiz değer`, `Invalid value for ${p.name}`)}: ${v} (${values.length <= 8 ? `${L("geçerli", "valid")}: ${values.map((x) => x.value).join(", ")}` : L(`${values.length} geçerli değer, liste için Ctrl+Space`, `${values.length} valid values, Ctrl+Space lists them`)})`);
      else if (type === "real" && isPair(v)) {
        const dot = v.replace(",", ".");
        at(s.token, L(`${p.name}: Serpent virgülü boşluk sayar, bunu iki ayrı değer okur. Ondalık sayıysa nokta olmalı (${dot}).`, `${p.name}: Serpent reads a comma as a space, so these are two values. The decimal separator must be a point (${dot}).`), "error", [{ title: change(dot), edits: [{ start: s.token.start, end: s.token.end, text: dot }] }, { title: change(v.replace(",", " ")), edits: [{ start: s.token.start, end: s.token.end, text: v.replace(",", " ") }] }]);
      }
      else if (type === "real" && !isNumber(v) && !listed) at(s.token, L(`${p.name} sayı olmalı.`, `${p.name} must be a number.`));
      else if (type === "int" && !isInt(v) && !listed && s.group && r.form?.counted) at(s.token, L(`Burada ${p.name} (sayı) bekleniyor. Önceki sayı, ardındaki listeden küçük olabilir.`, `${p.name} (a number) is expected here. The count before it may be smaller than the list that follows.`));
      else if (type === "int" && !isInt(v) && !listed) at(s.token, L(`${p.name} tam sayı olmalı.`, `${p.name} must be an integer.`));
      else if (s.option?.key === "rgb" && !inRange(v)) at(s.token, L(`${p.name} 0 ile 255 arasında olmalı.`, `${p.name} must be between 0 and 255.`));
      else if (type === "nuclide" && !/^(\d{1,7}(\.\d{2}[a-z])?|[A-Z][a-z]?-\d{1,3}m?(\.\d{2}[a-z])?)$/.test(v)) at(s.token, L(`${v} nuclide gibi görünmüyor (ör. 92235.09c).`, `${v} does not look like a nuclide (e.g. 92235.09c).`), "warning");
    }

    if (r.missing.length) {
      // Up to three are explained; a longer list would hide the names.
      const names = r.missing.map((m) => (r.missing.length <= 3 && hintOf(m) ? `${m.name} (${hintOf(m)})` : m.name)).join(", ");
      const outer = r.missing[0] === LAYER.last || r.missing[0] === r.form?.repeat?.last?.[0];
      const message = outer ? outerMissing(card.keyword === "nest", r.slots[r.slots.length - 1]) : `${L("Eksik parametre", "Missing parameter")}: ${names}`;
      // Marked at the last value, where the missing part would follow; the rest of the card is fine.
      const last = card.values[card.values.length - 1] ?? head;
      out.push({ start: last.start, end: last.end, message, severity: "error", fixes: [{ title: L("Eksikleri <...> olarak ekle", "Add what is missing as <...>"), edits: [{ start: last.end, end: last.end, text: ` ${r.missing.map((m) => placeholder(m)).join(" ")}` }] }] });
    }

    // Repeat count given by earlier parameters (lattice maps).
    const count = r.form?.repeat?.count;
    if (count && r.form && !todo.length) {
      const env: Record<string, number> = {};
      r.slots.forEach((s) => { if (s.kind === "param" && s.param) env[s.param.name] = Number(s.token.text); });
      const expected = evalCount(count, env);
      const groups = r.slots.filter((s) => s.kind === "repeat").length / r.form.repeat!.params.length;
      if (expected !== null && groups !== expected) {
        const last = card.values[card.values.length - 1] ?? head;
        out.push({ start: card.start, end: last.end, message: L(`${count} = ${expected} eleman bekleniyor, ${groups} verildi.`, `${count} = ${expected} elements expected, ${groups} given.`), severity: "error" });
      }
    }
  });
  return out;
}

function evalCount(expr: string, env: Record<string, number>): number | null {
  let v = 1;
  for (const name of expr.split("*")) {
    const x = env[name.trim()];
    if (!Number.isFinite(x)) return null;
    v *= x;
  }
  return v;
}

export { Index };
export type { Slot };
