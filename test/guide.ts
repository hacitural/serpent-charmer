// Guide, shortcuts and first-steps page: nothing the extension offers is left
// unexplained, and what they say matches package.json.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadDatabase } from "../src/data.ts";
import { analyze, diagnostics, Index } from "../src/features.ts";
import { crossCheck } from "../src/check.ts";
import { setLang } from "../src/lang.ts";
import { loadManifest, nls } from "../tools/manifest.ts";
import { example } from "../editors/vscode/src/guide/example.mts";
import { commandHelp, guideBody, LINKS } from "../editors/vscode/src/guide/page.mts";
import { pictures } from "../editors/vscode/src/guide/pictures.mts";
import { macKey, shortcutList } from "../editors/vscode/src/guide/shortcuts.mts";

let lang: "tr" | "en" = "tr";
const test = (name: string, f: () => void) => { f(); console.log(`ok   ${name} (${lang})`); };
const db = loadDatabase("data");

for (lang of ["tr", "en"] as const) {
setLang(lang);
const manifest = loadManifest(lang), { commands, keybindings, menus, walkthroughs, configuration } = manifest.contributes;
const body = guideBody(manifest, db);
const ids: string[] = commands.map((c: any) => c.command);

test("every command is explained and carries the extension's name", () => {
  assert.deepEqual(Object.keys(commandHelp()).sort(), [...ids].sort());
  for (const c of commands) assert.equal(c.category, "Serpent Charmer", c.command);
});

test("shortcuts of the extension are the ones it lists", () => {
  const norm = (k: string) => k.toLowerCase().replace("→", "right").replace("←", "left");
  const listed = shortcutList().flatMap((g) => g.items).filter((s) => s.command?.startsWith("serpent.")).map((s) => `${norm(s.key)} ${s.command}`);
  const macs = shortcutList().flatMap((g) => g.items).filter((s) => s.command?.startsWith("serpent.")).map((s) => [s.command, norm(macKey(s)).replace("option", "alt")]);
  for (const k of keybindings) if (k.mac) assert.ok(macs.some(([c, key]) => c === k.command && key === k.mac), `${k.command} on a Mac`);
  assert.deepEqual(listed.sort(), keybindings.map((k: any) => `${k.key} ${k.command}`).sort());
});

test("the guide names every setting, card, set option and surface type", () => {
  for (const name of [...Object.keys(configuration.properties), ...db.cards.map((c) => c.card), ...db.set.map((c) => c.card), ...db.surfaces.map((s) => s.type)]) assert.ok(body.includes(`<code>${name}</code>`), name);
});

test("links and pictures of the guide and the tour exist", () => {
  const text = JSON.stringify(walkthroughs), used = [...`${body} ${text}`.matchAll(/command:((?:serpent|workbench)[\w.]*)/g)].map((m) => m[1]);
  for (const c of used) if (c.startsWith("serpent.")) assert.ok(ids.includes(c), c);
  for (const m of body.matchAll(/href="command:([\w.]+)"/g)) assert.ok(LINKS.includes(m[1]), m[1]);
  for (const m of body.matchAll(/href="#([\w-]+)"/g)) assert.ok(body.includes(`<section id="${m[1]}"`), m[1]);
  for (const m of text.matchAll(/out\/guide-(\w+)-(\w+)\.svg/g)) assert.ok(pictures()[m[1]] && m[2] === lang, m[0]);
  for (const [name, svg] of Object.entries(pictures())) assert.ok(!svg.includes("style="), `${name}: the first-steps page drops style attributes`);
  for (const list of Object.values(menus) as any[]) for (const m of list) assert.ok(ids.includes(m.command), m.command);
});

test("the example input has no problem", () => {
  const index = new Index(db), doc = analyze(index, example());
  const found = [...diagnostics(index, doc, "2.1.30"), ...crossCheck(index, { files: [{ path: "", doc }], own: 1, complete: true } as any)];
  assert.deepEqual(found.map((p) => p.message), []);
});
}

// The oldest VS Code we accept must be one the language client accepts too.
const minor = (r: string) => Number(/^\^1\.(\d+)\./.exec(r)![1]);
const clientNeeds = JSON.parse(readFileSync("node_modules/vscode-languageclient/package.json", "utf8")).engines.vscode;
assert.ok(minor(loadManifest("en").engines.vscode) >= minor(clientNeeds), `engines.vscode is older than ${clientNeeds}`);

assert.deepEqual(Object.keys(nls("en")), Object.keys(nls("tr")));
