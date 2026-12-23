// Builds the VS Code extension into editors/vscode/out/: client bundle,
// server bundle and db.json (the card database as one JSON file).
//
// Usage: node tools/build-vscode.ts

import { build } from "esbuild";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { STYLE } from "../editors/vscode/src/results/page.mts";
import { GUIDE_STYLE, guideBody } from "../editors/vscode/src/guide/page.mts";
import { pictures } from "../editors/vscode/src/guide/pictures.mts";
import { loadDatabase } from "../src/data.ts";
import { setLang } from "../src/lang.ts";
import { loadManifest } from "./manifest.ts";

const OUT = "editors/vscode/out";
rmSync(OUT, { recursive: true, force: true }); // all of it is made here
mkdirSync(OUT, { recursive: true });
const db = loadDatabase("data");
writeFileSync(`${OUT}/db.json`, JSON.stringify(db));

const common = { bundle: true, platform: "node" as const, format: "cjs" as const, target: "node20", minify: true, sourcemap: false, metafile: true };
const client = await build({ ...common, entryPoints: ["editors/vscode/src/extension.mts"], outfile: `${OUT}/extension.js`, external: ["vscode"] });
// The results page runs in a webview, a browser.
await build({ bundle: true, platform: "browser", format: "iife", target: "es2023", minify: true, entryPoints: ["editors/vscode/src/results/app.mts"], outfile: `${OUT}/results.js` });
await build({ bundle: true, platform: "browser", format: "iife", target: "es2023", minify: true, entryPoints: ["editors/vscode/src/lattice/app.mts"], outfile: `${OUT}/lattice.js` });
writeFileSync(`${OUT}/results.css`, STYLE);
// The guide, and the same pictures as files for the first-steps page.
await build({ bundle: true, platform: "browser", format: "iife", target: "es2023", minify: true, entryPoints: ["editors/vscode/src/guide/app.mts"], outfile: `${OUT}/guide.js` });
writeFileSync(`${OUT}/guide.css`, GUIDE_STYLE);
for (const lang of ["tr", "en"] as const) {
  setLang(lang);
  writeFileSync(`${OUT}/guide-${lang}.html`, guideBody(loadManifest(lang), db, lang === "tr" ? loadManifest("en") : undefined));
  for (const [name, svg] of Object.entries(pictures())) writeFileSync(`${OUT}/guide-${name}-${lang}.svg`, svg);
}
const server = await build({
  ...common,
  entryPoints: ["src/server.ts"],
  outfile: `${OUT}/server.js`,
  // server.ts finds db.json through import.meta.url; give the CommonJS bundle one.
  define: { "import.meta.url": "__importMetaUrl" },
  banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" },
});
// The licences of the packages inside the two bundles, which their terms ask to pass on.
const inputs = [client, server].flatMap((r) => Object.keys(r.metafile!.inputs));
const packages = [...new Set(inputs.map((f) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1]).filter((d) => d !== undefined))].sort();
const notices = packages.map((dir) => {
  const { name, version, license } = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  if (!file) throw new Error(`${name} has no licence file; add its text by hand`);
  return `${name} ${version} (${license})\n\n${readFileSync(`${dir}/${file}`, "utf8").trim()}\n`;
});
if (!existsSync("editors/vscode/icons/ThirdPartyNotices.txt")) throw new Error("the notice of the icon theme is missing");
writeFileSync(`${OUT}/ThirdPartyNotices.txt`, `Serpent Charmer contains the packages below. The file icons have their own notice in icons/ThirdPartyNotices.txt.\n\n${notices.join(`\n${"-".repeat(80)}\n\n`)}`);
console.log(`${OUT}: extension.js, results.js, guide-tr.html, guide-en.html, server.js, db.json`);
