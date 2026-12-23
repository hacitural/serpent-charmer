// Checks every data file: JSON Schema for cards and set options, plus rules
// the schema cannot express. Exit code 1 on any error.
//
// Usage: node tools/validate.ts

import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { parse } from "yaml";
import AjvModule from "ajv";
const Ajv = AjvModule.default;

const DATA = "data";
const ajv = new Ajv({ allErrors: true, allowUnionTypes: true });
const checkCard = ajv.compile<any>(JSON.parse(readFileSync(join(DATA, "schema.json"), "utf8")));
const errors: string[] = [];
const err = (file: string, msg: string) => errors.push(`${file}: ${msg}`);

// Every text and every example is there in both languages.
const TURKISH = /[çğıöşüÇĞİÖŞÜâîû]/;
function checkLanguages(path: string, v: any, where: string) {
  if (!v || typeof v !== "object") return;
  if ("tr" in v && !v.en) err(path, `${where}: no English text (en)`);
  if (typeof v.en === "string" && TURKISH.test(v.en)) err(path, `${where}: Turkish letters in the English text`);
  if (typeof v.example === "string" && TURKISH.test(v.exampleEn ?? v.example)) err(path, `${where}: the example needs English comments (exampleEn)`);
  for (const [k, x] of Object.entries(v)) checkLanguages(path, x, `${where}/${k}`);
}

function load(path: string): any {
  try { const d = parse(readFileSync(path, "utf8"), { maxAliasCount: -1 }); checkLanguages(path, d, ""); return d; }
  catch (e) { err(path, `YAML: ${(e as Error).message}`); return null; }
}

// Rules beyond the schema.
function checkForm(file: string, form: any, i: number) {
  const where = `form ${i + 1} (${form.syntax})`;
  let optionalSeen = false;
  for (const p of form.params) {
    if (p.required === false) optionalSeen = true;
    else if (optionalSeen) err(file, `${where}: required ${p.name} after an optional parameter`);
    if ((p.type === "enum" || p.type === "keyword") && !p.values?.length) err(file, `${where}: ${p.name} is ${p.type} but has no values`);
    if (p.type === "ref" && !p.refers) err(file, `${where}: ${p.name} is ref without refers`);
    if (p.defines && p.type !== "name") err(file, `${where}: ${p.name} defines but type is ${p.type}`);
  }
  if (optionalSeen && form.repeat) err(file, `${where}: optional parameters and a repeat group cannot be combined`);
  for (const m of form.match ?? []) {
    if (m.index !== undefined && !m.values) err(file, `${where}: match index without values`);
    if (m.index !== undefined && m.index >= form.params.length) err(file, `${where}: match index ${m.index} beyond params`);
  }
  if (form.counted && (optionalSeen || form.repeat || form.options)) err(file, `${where}: counted cannot be combined with optional parameters, options or repeat`);
  const names = new Set(form.params.map((p: any) => p.name));
  const count = form.repeat?.count as string | undefined;
  for (const v of count?.match(/[A-Za-z]\w*/g) ?? []) if (!names.has(v)) err(file, `${where}: repeat count uses unknown ${v}`);
  const keys = (form.options ?? []).map((o: any) => o.key);
  if (new Set(keys).size !== keys.length) err(file, `${where}: duplicate option key`);
}

function checkCards(dir: string, prefix: string) {
  const seen = new Map<string, string>();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort()) {
    const path = join(dir, f);
    const d: any = load(path);
    if (!d) continue;
    if (!checkCard(d)) {
      for (const e of checkCard.errors ?? []) err(path, `${e.instancePath || "/"} ${e.message}`);
      continue;
    }
    const expected = prefix + basename(f, ".yaml");
    if (d.card !== expected) err(path, `card is "${d.card}", file name says "${expected}"`);
    for (const k of [d.card, ...(d.aliases ?? [])]) {
      if (seen.has(k)) err(path, `keyword ${k} also in ${seen.get(k)}`);
      seen.set(k, path);
    }
    // A form without match is the fallback; it must be the last one.
    d.forms.forEach((form: any, i: number) => {
      checkForm(path, form, i);
      if (!form.match && i !== d.forms.length - 1) err(path, `form ${i + 1} has no match but is not the last form`);
    });
  }
  return seen.size;
}

function checkSurfaces(path: string) {
  const d = load(path);
  if (!d) return 0;
  const seen = new Set<string>();
  for (const t of d.types ?? []) {
    const where = `type ${t.type}`;
    for (const k of [t.type, ...(t.aliases ?? [])]) {
      if (seen.has(k)) err(path, `${where}: duplicate name ${k}`);
      seen.add(k);
    }
    if (!t.summary?.tr) err(path, `${where}: missing summary.tr`);
    if (!t.forms?.length) err(path, `${where}: no forms`);
    const counts = (t.forms ?? []).map((f: any) => f.params.length);
    if (!t.free && new Set(counts).size !== counts.length) err(path, `${where}: two forms with the same parameter count`);
    for (const f of t.forms ?? []) for (const p of f.params) if (!p.name || !p.description?.tr) err(path, `${where}: parameter without name or description`);
  }
  return seen.size;
}

const nCards = checkCards(join(DATA, "cards"), "");
const nSet = checkCards(join(DATA, "set"), "set ");
const nSurf = checkSurfaces(join(DATA, "surface-types.yaml"));

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} error(s)`);
  process.exit(1);
}
console.log(`OK: ${nCards} card keywords, ${nSet} set options, ${nSurf} surface type names`);
