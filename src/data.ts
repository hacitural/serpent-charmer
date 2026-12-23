// Loads the card database (data/) into plain objects. Shared by the
// generators and, later, the language server.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

export interface Text { tr: string; en?: string }
export interface Value { value: string | number; since?: string; description: Text }
export interface Param {
  name: string;
  type: string;
  required?: boolean;
  defines?: string;
  refers?: string[];
  unit?: string;
  default?: string | number;
  values?: Value[];
  means?: { write: number; text: Text }[]; // by sign; {} = the number without it
  when?: Text;    // not required, except in this case
  brief?: Text;   // what to write here, one plain line for the card's hover
  rules?: Text[]; // short advice on choosing the value
  ignoreCase?: boolean; // values may be written in either case (trans u)
  hint?: Text; // text inside <...> in the inserted template
  wiki?: string; // link for detail that does not fit in a hover
  description: Text;
}
export interface Option { key: string; when?: Text; rare?: boolean; brief?: Text; wiki?: string; example?: string; exampleEn?: string; params: Param[]; rest?: Param; repeatable?: boolean; since?: string; description: Text }
export interface Match { index?: number; values?: (string | number)[]; count?: number }
export interface Form {
  syntax: string;
  example?: string;
  exampleEn?: string; // the same with English comments
  summary?: Text;
  match?: Match[];
  since?: string;
  params: Param[];
  options?: Option[];
  repeat?: { params: Param[]; min?: number; count?: string; last?: Param[]; template?: boolean };
  counted?: { count: Param; item: Param }[]; // a number, then that many items; the last pair repeats (coef)
  layers?: boolean; // material + surface type + its parameters, repeated; then a material alone (nest)
}
export interface Card { card: string; aliases?: string[]; summary: Text; source: string; since?: string; forms: Form[]; notes?: Text[] }
export interface SurfaceType {
  type: string;
  aliases?: string[];
  group: string;
  example?: string;
  exampleEn?: string;
  summary: Text;
  since?: string;
  free?: boolean;
  note?: Text;
  forms: { params: { name: string; unit?: string; description: Text }[] }[];
}
export interface Keyword { name: string; since?: string }
export interface Database {
  cards: Card[];          // data/cards
  set: Card[];            // data/set, card = "set <option>"
  surfaces: SurfaceType[];
  keywords: { cards: Keyword[]; set: Keyword[]; subkeywords: Record<string, string[]> };
}

const read = (path: string) => parse(readFileSync(path, "utf8"), { maxAliasCount: -1 });
const readDir = (dir: string): Card[] =>
  readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort().map((f) => read(join(dir, f)));

// root is the data/ folder, or a folder holding db.json (the bundled build).
export function loadDatabase(root = "data"): Database {
  const bundled = join(root, "db.json");
  if (existsSync(bundled)) return JSON.parse(readFileSync(bundled, "utf8"));
  return {
    cards: readDir(join(root, "cards")),
    set: readDir(join(root, "set")),
    surfaces: read(join(root, "surface-types.yaml")).types,
    keywords: read(join(root, "keywords.yaml")),
  };
}
