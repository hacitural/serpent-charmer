// Maps every value of a card to the parameter it fills ("slots"), and says
// what is expected next. Hover, completion, signature help, inlay hints and
// diagnostics are all built on this.

import type { Card, Database, Form, Option, Param, SurfaceType, Text } from "./data.ts";
import { isInt, isNumber, type CardNode, type Token } from "./parser.ts";
import { isPlaceholder, placeholder } from "./template.ts";

// A surface parameter has the shape of a Param without a type.
export type SlotParam = Param | { name: string; unit?: string; description: Text; type?: undefined };

export type SlotKind =
  | "param"         // fixed-position parameter of the form
  | "option-key"    // keyword of an option (tmp, rgb, moder...)
  | "option-param"  // value of an option
  | "repeat"        // value in the repeating group
  | "last"          // closing group (pin's outermost material)
  | "surf-param"    // parameter of the chosen surface type
  | "fill"          // "fill" inside a pin region: the next value is a universe
  | "extra";        // more values than the form takes

export interface Slot {
  token: Token;
  kind: SlotKind;
  param?: SlotParam;
  option?: Option;
  group?: number;    // repeat group number, from 0
  surface?: SurfaceType; // the type named by this value (nest layers)
}

export interface Expected {
  kind: SlotKind | "option-or-repeat" | "end";
  param?: SlotParam;
  option?: Option;
  options?: Option[];   // option keys allowed here
  index?: number;       // position inside the pending option (signature help)
  required: boolean;
}

export interface Resolved {
  entry?: Card;          // undefined for cards without a database entry
  form?: Form;
  formIndex: number;
  surface?: SurfaceType;
  surfaceForm?: number;
  slots: Slot[];
  next: Expected;        // what the next value would be
  missing: SlotParam[];  // required parameters not given
}

export class Index {
  readonly cards = new Map<string, Card>();
  readonly surfaces = new Map<string, SurfaceType>();
  readonly cardWords = new Set<string>();     // starts a card
  readonly setOptions = new Set<string>();    // every known set option
  readonly energyGrids = new Set<string>();   // grids built into Serpent (ene NAME 4 GRID)
  readonly since = new Map<string, string>(); // keyword -> first version

  readonly db: Database;

  constructor(db: Database) {
    this.db = db;
    for (const c of [...db.cards, ...db.set]) for (const k of [c.card, ...(c.aliases ?? [])]) this.cards.set(k, c);
    for (const f of this.cards.get("ene")?.forms ?? []) for (const p of f.params) if (p.name === "GRID") for (const v of p.values ?? []) this.energyGrids.add(String(v.value));
    for (const s of db.surfaces) for (const k of [s.type, ...(s.aliases ?? [])]) this.surfaces.set(k, s);
    for (const k of db.keywords.cards) { this.cardWords.add(k.name); if (k.since) this.since.set(k.name, k.since); }
    for (const c of db.cards) for (const k of [c.card, ...(c.aliases ?? [])]) this.cardWords.add(k);
    this.cardWords.add("set");
    for (const k of db.keywords.set) { this.setOptions.add(k.name); if (k.since) this.since.set(`set ${k.name}`, k.since); }
    for (const c of db.set) this.setOptions.add(c.card.slice(4));
  }
}

function pickForm(entry: Card, values: Token[]): number {
  const forms = entry.forms;
  for (let i = 0; i < forms.length; i++) {
    const m = forms[i].match;
    if (!m) return i; // fallback form (validator keeps it last)
    const hit = m.some((c) => {
      if (c.count !== undefined) return values.length === c.count;
      const v = values[c.index!];
      // An unfilled placeholder still tells which form it was written for.
      return v !== undefined && (c.values!.some((x) => String(x) === v.text) || placeholder(forms[i].params[c.index!]) === v.text);
    });
    if (hit) return i;
  }
  // Nothing matched (often: still typing). Take the shortest form that can
  // hold what is written, else the longest.
  const len = (f: Form) => f.params.length;
  const fits = forms.map((f, i) => [len(f), i]).filter(([l]) => l >= values.length).sort((a, b) => a[0] - b[0]);
  if (fits.length) return fits[0][1];
  return forms.map((f, i) => [len(f), i]).sort((a, b) => b[0] - a[0])[0][1];
}

export function pickSurfaceForm(s: SurfaceType, n: number): number {
  const counts = s.forms.map((f) => f.params.length);
  const exact = counts.indexOf(n);
  if (exact >= 0) return exact;
  const bigger = counts.map((c, i) => [c, i]).filter(([c]) => c > n).sort((a, b) => a[0] - b[0]);
  if (bigger.length) return bigger[0][1];
  return counts.indexOf(Math.max(...counts));
}

// Parameters of a nest layer; also used for the inserted template.
export const FILL_UNI: Param = { name: "UNI", type: "ref", refers: ["uni"], description: { tr: "Bölgeyi dolduran universe.", en: "The universe that fills the region." } };
export const LAYER = {
  mat: { name: "MAT", type: "ref", refers: ["mat"], hint: { tr: "bölgenin malzemesi", en: "material of the region" }, description: { tr: "Bölgedeki malzeme. \"void\" boş bölge; \"fill UNI\" başka bir universe.", en: "Material of the region. \"void\" is an empty region; \"fill UNI\" is another universe." } } as Param,
  type: { name: "TYPE", type: "surface-type", hint: { tr: "surface tipi, ör. cyl, sph, sqc", en: "surface type, e.g. cyl, sph, sqc" }, description: { tr: "Bölgenin dış sınırının surface tipi. Ardından o tipin ölçüleri gelir.", en: "Surface type of the outer boundary of the region. The sizes of that type follow." } } as Param,
  size: { name: "PARAM", type: "real", hint: { tr: "tipin ölçüleri", en: "sizes of the type" }, description: { tr: "Surface parametreleri.", en: "Surface parameters." } } as Param,
  last: { name: "MATN", type: "ref", refers: ["mat"], hint: { tr: "en dış malzeme, ölçüsü yok", en: "outermost material, no size" }, description: { tr: "En dış bölgenin malzemesi. Sonsuza uzanır.", en: "Material of the outermost region. It extends to infinity." } } as Param,
};

const req = (p: SlotParam) => !("required" in p) || p.required !== false;

export function resolve(index: Index, card: CardNode): Resolved {
  const entry = index.cards.get(card.keyword);
  const values = card.values;
  const slots: Slot[] = [];
  if (!entry) return { formIndex: -1, slots, next: { kind: "end", required: false }, missing: [] };

  const formIndex = pickForm(entry, values);
  const form = entry.forms[formIndex];
  const res: Resolved = { entry, form, formIndex, slots, next: { kind: "end", required: false }, missing: [] };
  const options = form.options ?? [];
  const optionByKey = new Map(options.map((o) => [o.key, o]));

  let k = 0;
  // 1. Fixed parameters.
  let p = 0;
  const isKey = (t: Token) => !t.quoted && optionByKey.has(t.text);
  for (; p < form.params.length && k < values.length; p++) {
    const param = form.params[p];
    // An optional parameter is left out when an option key stands in its place (det NAME dr ...).
    if (!req(param) && isKey(values[k])) continue;
    slots.push({ token: values[k], kind: "param", param });
    k++;
    if (param.type === "surface-type") {
      return resolveSurface(index, res, values, k);
    }
  }
  if (p < form.params.length) {
    const param = form.params[p];
    const restOptional = !form.params.slice(p).some(req);
    res.next = { kind: "param", param, required: req(param), options: restOptional ? options : [] };
    res.missing = form.params.slice(p).filter(req);
    if (param.type === "surface-type") res.missing.push({ name: "PARAM", type: "real", description: { tr: "Surface parametreleri.", en: "Surface parameters." } });
    return res;
  }

  if (form.layers) return resolveLayers(index, res, values, k);
  if (form.counted) return resolveCounted(res, form.counted, values, k);

  // 2. Options and the repeating group, in any order after the parameters.
  const rep = form.repeat;
  const groupLen = rep?.params.length ?? 0;
  const last = rep?.last ?? [];
  let pos = 0;      // position inside the current repeat group
  let group = 0;
  let pendingOption: { option: Option; i: number } | null = null;
  let fillNext = false;
  const repeatTokens: Token[] = [];

  for (; k < values.length; k++) {
    const t = values[k];
    if (pendingOption) {
      const { option, i }: { option: Option; i: number } = pendingOption;
      const param = option.params[i] ?? option.rest!;
      // An option key ends an option whose remaining values are optional (dt -4 dr ...).
      const ends = isKey(t) && (i >= option.params.length || !option.params.slice(i).some(req));
      if (!ends) {
        slots.push({ token: t, kind: "option-param", param, option });
        pendingOption = i + 1 < option.params.length || option.rest ? { option, i: i + 1 } : null;
        continue;
      }
      pendingOption = null;
    }
    if (isKey(t) && pos === 0) {
      const option = optionByKey.get(t.text)!;
      slots.push({ token: t, kind: "option-key", option });
      if (option.params.length || option.rest) pendingOption = { option, i: 0 };
      continue;
    }
    if (!rep) { slots.push({ token: t, kind: "extra" }); continue; }
    const param = rep.params[pos];
    if (fillNext) {
      slots.push({ token: t, kind: "repeat", param: FILL_UNI, group });
      fillNext = false;
    } else if (t.text === "fill" && param.type === "ref" && param.refers?.includes("mat")) {
      slots.push({ token: t, kind: "fill", param, group });
      fillNext = true;
      continue; // "fill UNI" fills one slot
    } else {
      slots.push({ token: t, kind: "repeat", param, group });
      repeatTokens.push(t);
    }
    pos++;
    if (pos === groupLen) { pos = 0; group++; }
  }

  // A trailing short group is the "last" group (pin: outermost material).
  if (rep && last.length && pos === last.length) {
    const tail = slots.filter((s) => s.kind === "repeat" && s.group === group);
    // After "fill" the value stays a universe (pin ... fill UNI).
    tail.forEach((s, i) => { s.kind = "last"; if (s.param === rep.params[i]) s.param = last[i]; });
  }

  // What comes next.
  if (pendingOption) {
    const { option, i } = pendingOption;
    const left = option.params.slice(i);
    const required = left.some(req);
    res.next = { kind: "option-param", param: option.params[i] ?? option.rest, option, required, options: required ? [] : options, index: i };
    res.missing = left.filter(req);
  } else if (rep) {
    const minGroups = rep.min ?? 0;
    const inGroup = pos > 0 && !(last.length && pos === last.length);
    res.next = {
      kind: pos === 0 ? "option-or-repeat" : "repeat",
      param: rep.params[pos],
      options: pos === 0 ? options : [],
      required: inGroup || group < minGroups || (last.length > 0 && pos === 0),
    };
    if (inGroup) res.missing = rep.params.slice(pos).filter(req);
    else if (group < minGroups && pos === 0) res.missing = rep.params.filter(req);
    else if (last.length && pos === 0) res.missing = last;
  } else if (options.length) {
    res.next = { kind: "option-or-repeat", options, required: false };
  }
  return res;
}

// A number, then that many items (coef: burnup points, then branches per dimension).
function resolveCounted(res: Resolved, pairs: NonNullable<Form["counted"]>, values: Token[], k: number): Resolved {
  for (let group = 0; ; group++) {
    const { count, item } = pairs[Math.min(group, pairs.length - 1)];
    if (k >= values.length) {
      const required = group < pairs.length;
      res.next = { kind: "param", param: count, required };
      if (required) res.missing = pairs.slice(group).flatMap((p) => [p.count, p.item]);
      return res;
    }
    const t = values[k++];
    res.slots.push({ token: t, kind: "param", param: count, group });
    // Not a number: a count before it is wrong. The rest are most likely items.
    const n = isPlaceholder(t.text) ? 1 : isInt(t.text) ? Number(t.text) : Infinity;
    let i = 0;
    for (; i < n && k < values.length; i++, k++) res.slots.push(n === Infinity && isInt(values[k].text) ? { token: values[k], kind: "param", param: count, group } : { token: values[k], kind: "repeat", param: item, group });
    if (n === Infinity) return res;
    if (i < n) {
      res.next = { kind: "repeat", param: item, required: true };
      res.missing = Array.from({ length: Math.min(n - i, 20) }, (_, j) => ({ ...item, name: `${item.name}${i + j + 1}` }));
      return res;
    }
  }
}

function resolveLayers(index: Index, res: Resolved, values: Token[], k: number): Resolved {
  const { slots } = res;
  for (let group = 0; ; group++) {
    if (k >= values.length) {
      res.next = { kind: "repeat", param: LAYER.mat, required: true };
      res.missing = [LAYER.last];
      return res;
    }
    const first = slots.length;
    if (values[k].text === "fill") {
      slots.push({ token: values[k++], kind: "fill", param: LAYER.mat, group });
      if (k >= values.length) { res.next = { kind: "repeat", param: FILL_UNI, required: true }; res.missing = [FILL_UNI]; return res; }
      slots.push({ token: values[k++], kind: "repeat", param: FILL_UNI, group });
    } else slots.push({ token: values[k++], kind: "repeat", param: LAYER.mat, group });
    if (k >= values.length) {
      // A material alone closes the card; while typing, a type may still follow.
      const only = slots[slots.length - 1];
      only.kind = "last";
      if (slots.length - first === 1) only.param = LAYER.last;
      res.next = { kind: "repeat", param: LAYER.type, required: false };
      return res;
    }
    const type = values[k++];
    const surface = index.surfaces.get(type.text);
    slots.push({ token: type, kind: "repeat", param: LAYER.type, group, surface });
    if (!surface) {
      // Without the type the rest cannot be told apart.
      if (isPlaceholder(type.text) && k < values.length) { slots.push({ token: values[k++], kind: "repeat", param: LAYER.size, group }); continue; }
      for (; k < values.length; k++) slots.push({ token: values[k], kind: "extra" });
      return res;
    }
    let n = 0;
    const longest = surface.free ? Infinity : Math.max(...surface.forms.map((f) => f.params.length));
    while (n < longest && k + n < values.length && (isNumber(values[k + n].text) || isPlaceholder(values[k + n].text))) n++;
    const params = surface.forms[surface.free ? 0 : pickSurfaceForm(surface, n)].params;
    for (let i = 0; i < n; i++) slots.push({ token: values[k++], kind: "surf-param", param: params[Math.min(i, params.length - 1)], group });
    if (!surface.free && n < params.length) {
      res.next = { kind: "surf-param", param: params[n], required: true };
      res.missing = params.slice(n);
      for (; k < values.length; k++) slots.push({ token: values[k], kind: "extra" });
      return res;
    }
  }
}

function resolveSurface(index: Index, res: Resolved, values: Token[], k: number): Resolved {
  const typeToken = values[k - 1];
  const s = index.surfaces.get(typeToken.text);
  if (!s) {
    for (; k < values.length; k++) res.slots.push({ token: values[k], kind: "extra" });
    return res;
  }
  res.surface = s;
  const rest = values.length - k;
  const fi = s.free ? 0 : pickSurfaceForm(s, rest);
  res.surfaceForm = fi;
  const params = s.forms[fi].params;
  for (let i = 0; k < values.length; k++, i++) {
    const param = s.free ? params[Math.min(i, params.length - 1)] : params[i];
    res.slots.push({ token: values[k], kind: param ? "surf-param" : "extra", param });
  }
  if (!s.free && rest < params.length) {
    res.next = { kind: "surf-param", param: params[rest], required: true };
    res.missing = params.slice(rest);
  } else if (s.free) {
    res.next = { kind: "surf-param", param: params[params.length - 1], required: false };
  } else {
    // Complete; a longer form may still take optional values (cyl z0 z1).
    const longer = s.forms.map((f) => f.params).filter((p) => p.length > rest).sort((a, b) => a.length - b.length)[0];
    if (longer) res.next = { kind: "surf-param", param: longer[rest], required: false };
  }
  return res;
}
