// The interface in English: the same server and pages, with no Turkish left in what
// the user reads. The other tests run in Turkish.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crossCheck } from "../src/check.ts";
import { loadDatabase } from "../src/data.ts";
import { analyze, complete, diagnostics, hover, Index, signature } from "../src/features.ts";
import { setLang } from "../src/lang.ts";
import { nls } from "../tools/manifest.ts";

setLang("en");
// Texts of these pages are chosen when they load, as in the webview.
const { example } = await import("../editors/vscode/src/guide/example.mts");
const { guideBody } = await import("../editors/vscode/src/guide/page.mts");
const { nameRuns, presets } = await import("../editors/vscode/src/results/model.mts");
const { findRuns } = await import("../editors/vscode/src/results/find.mts");
const { loadManifest } = await import("../tools/manifest.ts");

const TURKISH = /[çğıöşüÇĞİÖŞÜ]|\b(yok|veya|zorunlu|opsiyonel|malzeme|varsayılan|satır|yap)\b/;
const test = (name: string, f: () => void) => { f(); console.log(`ok   ${name} (en)`); };
// The name of the language, on the button and command that switch to it, is meant to be Turkish.
const clean = (what: string, text: string) => { const s = text.replace(/>Türkçe<\/a>|\(Türkçe \/ English\)/g, ""), m = TURKISH.exec(s); assert.ok(!m, `${what}: ...${s.slice(Math.max(0, m!?.index - 60), m!?.index + 40)}`); };
const db = loadDatabase("data"), index = new Index(db);
const problems = (input: string) => { const doc = analyze(index, input); return [...diagnostics(index, doc, "2.1.30"), ...crossCheck(index, { files: [{ path: "", doc }], own: 1, complete: true } as any)]; };

test("hover, completion and signature of every example", () => {
  const inputs = [...db.cards, ...db.set].flatMap((c) => c.forms.map((f) => f.exampleEn ?? f.example ?? "")).concat(db.surfaces.map((s) => s.exampleEn ?? s.example ?? ""));
  let seen = 0;
  for (const input of inputs) {
    const doc = analyze(index, input);
    for (const m of input.matchAll(/\S+/g)) {
      const h = hover(index, doc, m.index, "2.1.30");
      if (h) { seen++; clean(m[0], h.text); }
      clean(`signature at ${m[0]}`, JSON.stringify(signature(index, doc, m.index) ?? ""));
      clean(`completion at ${m[0]}`, JSON.stringify(complete(index, doc, m.index, "2.1.30")));
    }
  }
  assert.ok(seen > 500, String(seen));
});

test("hover groups", () => {
  const text = hover(index, analyze(index, "mat m -1 92235.09c 1"), 1, "2.1.30")!.text;
  for (const t of ["Required inputs", "Inputs required in some cases", "Optional inputs", "others: "]) assert.ok(text.includes(t), t);
  assert.match(hover(index, analyze(index, "set pop 1 1 1"), 5, "2.1.30")!.text, /default: 1/);
});

test("problems and their fixes", () => {
  const found = problems(`set acelib "x"\nset pop 100 10 5\nset ppo 3\nmat fuel -10,4\n92235.09c 1\npin 1\nfule 0.4\nfuel\nsurf s sqq 0 0 1\nlat l 1 0 0 2 2 1\n1 1 1\ncell c 0 fuel -s\nset bc\nfoo 1\n`);
  assert.ok(found.length > 6, String(found.length));
  for (const p of found) clean("problem", `${p.message} ${(p.fixes ?? []).map((f) => f.title).join(" ")}`);
  assert.ok(found.some((p) => /The material fule is not defined\. Did you mean fuel\?/.test(p.message)));
  assert.ok(found.some((p) => p.fixes?.some((f) => f.title === "Change to fuel")));
});

test("guide, commands and settings", () => {
  clean("guide", guideBody(loadManifest("en"), db));
  clean("example", example());
  for (const [k, t] of Object.entries(nls("en"))) clean(k, t);
});

test("results page", () => {
  const dir = mkdtempSync(join(tmpdir(), "serpent-en-"));
  for (const b of [500, 1000]) writeFileSync(join(dir, `boron_${b}ppm_res.m`), "");
  assert.equal(nameRuns(findRuns([dir]).runs).paramName, "Boron (ppm)");
  { const code = readFileSync("editors/vscode/src/lattice/app.mts", "utf8").replace(/\/\/ .*$/gm, "").replace(/\bL\((?:"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`), /g, "("); clean("large lattice map", code); }
  clean("ready views", JSON.stringify(presets([], new Map())));
  // Every Turkish text of the page stands in a pair with its English.
  for (const f of ["app", "map", "model", "chart"]) {
    const code = readFileSync(`editors/vscode/src/results/${f}.mts`, "utf8").replace(/\/\/ .*$/gm, "").replace(/\bL\((?:"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`), /g, "(");
    clean(f, code.replace(/replace\(\/ı\/g/, ""));
  }
});
