// Fill-in templates: the text inserted when a card, set option, option or
// surface type is chosen. Every value the user has to give is written as
// <what goes here>; the parser reads such a placeholder as one token.

import { inLang, unitOf } from "./lang.ts";
import { LAYER } from "./resolve.ts";
import type { Card, Form, Option, Param, SurfaceType, Text } from "./data.ts";

export const PLACEHOLDER = /<[^<>"%\n]+>/g;
export const isPlaceholder = (s: string) => /^<[^<>"%\n]+>$/.test(s);

type AnyParam = Param | { name: string; unit?: string; description: Text; type?: undefined };

// Short text for a parameter: its "hint", else the first sentence of the
// description with the allowed values and the unit.
export function hintOf(p: AnyParam): string {
  const clean = (s: string) => s.replace(/[<>"%\n]/g, "").trim();
  if ("hint" in p && p.hint) return clean(inLang(p.hint));
  let s = inLang(p.description).split(/\.\s+(?=[A-ZÇĞİÖŞÜ"])/)[0].replace(/\.$/, "");
  const values = ("values" in p && p.values ? p.values : []).filter((v) => !v.since);
  if (values.length && values.length <= 8) s += `: ${values.map((v) => v.value).join(" / ")}`;
  if (p.unit) s += `, ${unitOf(p.unit)}`;
  return clean(s);
}

// A placeholder shows only the parameter's name, as in the manual (<NAME> <DENS>);
// hovering it tells what to write.
// A few allowed values are kept (<TYPE: 1/2/3>): they also tell the forms apart.
export const placeholder = (p: AnyParam) => {
  // Only for a fixed choice (enum), not a number with a special word (DENS: sum).
  const values = (p.type === "enum" && "values" in p && p.values ? p.values : []).filter((v) => !v.since);
  return `<${p.name}${values.length && values.length <= 4 ? `: ${values.map((v) => v.value).join("/")}` : ""}>`;
};

// A value that the form itself fixes (fill, rot, "ene NAME 2") is written as is.
function valueText(form: Form, p: Param, i: number, isSet: boolean): string {
  if (p.type === "keyword" && p.values?.length === 1) return String(p.values[0].value);
  const fixed = form.match?.find((m) => m.index === i)?.values;
  if (fixed?.length === 1) return String(fixed[0]);
  const quoted = (isSet && p.type === "path") || form.syntax.includes(`"${p.name}"`);
  return quoted ? `"${placeholder(p)}"` : placeholder(p);
}

// Required parameters plus one round of the repeating group. Groups of
// several values, and lattice maps, go on their own line.
export function formTemplate(card: Card, form: Form, keyword: string): string {
  const isSet = card.card.startsWith("set ");
  let out = [keyword, ...form.params.map((p, i) => (p.required === false ? "" : valueText(form, p, i, isSet)))].filter(Boolean).join(" ");
  if (form.layers) return `${out}\n  ${[LAYER.mat, LAYER.type, LAYER.size].map(placeholder).join(" ")}\n  ${placeholder(LAYER.last)}`;
  if (form.counted) return [out, ...form.counted.map((p) => `${placeholder(p.count)} ${placeholder(p.item)}`)].join(" ").replace(/ (?=<[^>]*> <[^>]*>$)/, "\n  ");
  const rep = form.repeat;
  if (!rep || rep.template === false) return out;
  if (rep.count && rep.params.length === 1) return `${out}\n  <${rep.count} × ${rep.params[0].name}>`;
  const group = rep.params.map(placeholder).join(" ");
  const ownLine = form.params.length > 0 && (rep.params.length > 1 || !!rep.last);
  for (let i = 0; i < Math.max(rep.min ?? 1, 1); i++) out += (ownLine ? "\n  " : " ") + group;
  if (rep.last) out += "\n  " + rep.last.map(placeholder).join(" ");
  return out;
}

export const optionTemplate = (o: Option) => [o.key, ...o.params.filter((p) => p.required !== false).map(placeholder)].join(" ");

export const surfaceTemplate = (s: SurfaceType, form: number, name: string) => [name, ...s.forms[form].params.map(placeholder)].join(" ");

// How the editor is told where the placeholders are:
//   tabstop  LSP snippet, Tab walks through them (VS Code)
//   cursor   plain text, cursor left right after the first one. Kate drops
//            the text inside ${n:...} but honours the position of an empty one.
//   plain    plain text only
export type SnippetStyle = "tabstop" | "cursor" | "plain";

export function render(template: string, style: SnippetStyle): { text: string; snippet: boolean } {
  if (style === "plain" || !template.match(PLACEHOLDER)) return { text: template, snippet: false };
  if (style === "cursor") return { text: template.replace(/<[^<>"%\n]+>/, (m) => `${m}\${1:}`), snippet: true };
  let n = 0;
  const esc = (s: string) => s.replace(/[\\$}]/g, "\\$&");
  return { text: esc(template).replace(PLACEHOLDER, (m) => `\${${++n}:${m}}`) + "$0", snippet: true };
}
