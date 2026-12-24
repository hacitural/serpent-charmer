// End-to-end check: starts the server over stdio, opens the fixture and
// asks for every feature, as an editor would. Exit code 1 on failure.
//
// Usage: node test/lsp-smoke.ts [server.js]   (default: src/server.ts)

import { launch, launchCygwin, plotFiles, readKeff, runArgs } from "../editors/vscode/src/serpent-run.mts";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { commandExists, findOnWindows, findSerpent, isLinuxProgram, looksLikeSerpent } from "../editors/vscode/src/serpent-find.mts";
import { askCygwin, fromCygwin } from "../src/cygwin.ts";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { libraryName } from "../src/library.ts";
import { loadDatabase } from "../src/data.ts";
import { analyze, complete, diagnostics, hover, Index, newer } from "../src/features.ts";
import { formTemplate } from "../src/template.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = join(ROOT, "test/fixtures/pincell.sss");
const uri = pathToFileURL(fixture).href;
const text = readFileSync(fixture, "utf8");

const serverPath = process.argv[2] ?? join(ROOT, "src/server.ts");
const server = spawn(process.execPath, [serverPath, "--stdio"], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, SERPENT_DATA: join(ROOT, "test/fixtures/lib"), SERPENT_ACELIB: "" } });
let buf = Buffer.alloc(0);
let nextId = 1;
const waiting = new Map<number, (r: any) => void>();
const notes: any[] = [];

server.stdout.on("data", (d: Buffer) => {
  buf = Buffer.concat([buf, d]);
  for (;;) {
    const h = buf.indexOf("\r\n\r\n");
    if (h < 0) return;
    const len = Number(/Content-Length: (\d+)/.exec(buf.subarray(0, h).toString())![1]);
    if (buf.length < h + 4 + len) return;
    const msg = JSON.parse(buf.subarray(h + 4, h + 4 + len).toString());
    buf = buf.subarray(h + 4 + len);
    if (msg.id !== undefined && waiting.has(msg.id)) { waiting.get(msg.id)!(msg); waiting.delete(msg.id); }
    else if (msg.method) notes.push(msg);
  }
});

function send(msg: object) {
  const body = JSON.stringify({ jsonrpc: "2.0", ...msg });
  server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}
const request = (method: string, params: object) => new Promise<any>((res) => { const id = nextId++; waiting.set(id, res); send({ id, method, params }); });
const notify = (method: string, params: object) => send({ method, params });

function pos(needle: string, delta = 0) {
  const off = text.indexOf(needle) + delta;
  const before = text.slice(0, off);
  return { line: before.split("\n").length - 1, character: off - before.lastIndexOf("\n") - 1 };
}

let failed = 0;
function check(name: string, ok: boolean, info = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${info ? `  (${info})` : ""}`);
  if (!ok) failed++;
}

const init = await request("initialize", { processId: null, rootUri: null, capabilities: {}, initializationOptions: { serpentVersion: "2.1.30", snippets: "cursor", unusedAsComment: true } });
check("initialize", !!init.result?.capabilities?.hoverProvider);
notify("initialized", {});
notify("textDocument/didOpen", { textDocument: { uri, languageId: "serpent", version: 1, text } });
const td = { uri };

const h = await request("textDocument/hover", { textDocument: td, position: pos("-10.4", 1) });
check("hover on DENS", /DENS/.test(h.result?.contents?.value ?? ""));

// Examples are written with parameter names (no real values: they must not look like
// anyone's input). Every name in an example must be one the hover lists, so the reader
// can look each word up there.
const db = loadDatabase(join(ROOT, "data")), index = new Index(db);
const broken: string[] = [];
const names = (ps: any[] = []): string[] => ps.flatMap((p: any) => [p.name, ...(p.params ? names(p.params) : [])]);
const base = (w: string) => w.replace(/\d+$/, "");
const tryExample = (what: string, example: string | undefined, allowed: string[]) => {
  if (!example) return;
  const ok = new Set([...allowed, ...allowed.map(base)]);
  const bad = example.split("\n").flatMap((l) => l.split("%")[0].split(/\s+/))
    .map((w) => w.replace(/^"|"$/g, "").replace(/^-/, ""))
    .filter((w) => /^[A-Zα-ωθβ]/.test(w) && !ok.has(w) && !ok.has(base(w)));
  if (bad.length) broken.push(`${what}: ${bad.join(", ")}`);
};
for (const card of [...db.cards, ...db.set]) card.forms.forEach((f: any) => {
  if (!f.example) broken.push(`${f.syntax}: no example`);
  const own = [...names(f.params), ...names(f.repeat?.params), ...names(f.repeat?.last), ...names(f.rest ? [f.rest] : [])];
  const opts = (f.options ?? []).flatMap((o: any) => [...names(o.params), ...names(o.rest ? [o.rest] : [])]);
  tryExample(f.syntax, f.example, [...own, ...opts, ...f.syntax.split(/[\s\[\]|"]+/)]);
  for (const o of f.options ?? []) tryExample(`${card.card} ${o.key}`, o.example, [...names(o.params), ...names(o.rest ? [o.rest] : [])]);
});
for (const s of db.surfaces) {
  const ok = new Set(names(s.forms.flatMap((x) => x.params)));
  const extra = (s.example ?? "").split("%")[0].trim().split(/\s+/).slice(3).filter((w) => !ok.has(w));
  if (s.example && !/^surf NAME /.test(s.example)) broken.push(`${s.type}: NAME yerine değer`);
  if (extra.length) broken.push(`${s.type}: ${extra.join(", ")}`);
}
check("examples in the database are valid", broken.length === 0, broken.join(" | "));

// The card hover sorts what to write into three lists.
const lists = (input: string) => Object.fromEntries((hover(index, analyze(index, input), input.startsWith("set ") ? 5 : 1, "2.1.30")?.text ?? "").split(/\n\*\*(?=[^*\n]+:\*\*\n)/).slice(1).map((s) => [s.split(":**")[0], s]));
const mat = lists("mat m -1 92235.09c 1"), pop = lists("set pop 1 1 1"), xenon = lists("set xenon 1"), square = lists("lat l 1 0 0 1 1 1 u");
const MUST = "Zorunlu girdiler", CASE = "Duruma bağlı zorunlu girdiler", FREE = "Opsiyonel girdiler";
check("hover: always required", /`DENS`/.test(mat[MUST]) && /`FRAC`/.test(mat[MUST]) && /`UNIn` [^\n]*\(tekrarlanır\)/.test(square[MUST]) && !/`K0`/.test(pop[MUST]) && !/`MAT`/.test(xenon[MUST]));
check("hover: optional parameters", /`K0`.*varsayılan: 1/.test(pop[FREE]) && /`MAT`/.test(xenon[FREE]));
check("hover: needed in some cases", /moder THNAME ZA` \*\*moderatör/.test(mat[CASE]) && MUST in pop && !(CASE in pop));
check("hover: extras, seldom used ones on one line", /`tmp TEMP`/.test(mat[FREE]) && !/moder/.test(mat[FREE]) && /diğerleri: `tft` .* · `mass` /.test(mat[FREE]));

// What hover says about a written value: needle (| = cursor) -> expected text.
const says = (input: string, expected: RegExp) => {
  const at = input.indexOf("|"), t = input.replace("|", "");
  const got = hover(index, analyze(index, t), at, "2.1.30")?.text ?? "";
  check(`hover says ${expected.source}`, expected.test(got), expected.test(got) ? "" : got);
};
says("mat m -1|0.4 92235.09c 1", /10\.4 g\/cm³/);
says("mat m 0.|07 92235.09c 1", /0\.07 atom[^]*`sum` →/);
says("mat m -1 922|35.09c -1 8016.09c -3", /U-235/);
for (const [id, name] of [["92235.09c", /U-235 \(92×1000 \+ 235\), kütüphane 09c/], ["95342.09c", /Am-242m/], ["95642.80c", /Am-242m/], ["47310.03c", /Ag-110m/], ["47510.80c", /Ag-110m/],
  ["27358.03c", /Co-58m/], ["67566.80c", /Ho-166m/], ["6000.06c", /doğal C /], ["1001.06c", /H-1 /], ["922350", /U-235 \(92×10000/], ["952421", /Am-242m/], ["10010", /H-1 /], ["80160", /O-16 /], ["U-235.09c", /U-235, kütüphane/]] as const)
  says(`mat m -1 |${id} 1`, name);
says("ma|t m -1 1001.06c 1", /`NUC` nuclide numarası, Z×1000 \+ A[^]*`tmp TEMP` sıcaklık/);
says("mat m -1 92235.09c -|1 8016.09c -3", /kütlece %25\*/);
says("mat m sum 92235.09c -|1 8016.09c -3", /1 g\/cm³/);
says("pin p f 0.4 h 0.|5 w", /h: 0\.4 - 0\.5 cm, kalınlık 0\.1 cm/);
says("surf s sqc 0 0 0.|63", /tam genişlik 1\.26 cm/);
says("surf s cyl 0 0 1\ncell c 0 m -|s", /s yüzeyinin içi/);
says("surf s pz 0\ncell c 0 m |s", /s yüzeyinin üstü/);
says("set p|op 1000 50 10", /50 000 aktif nötron/);
says("det d dx -1 1 |4", /4 bin, her biri 0\.5 cm/);

const c = await request("textDocument/completion", { textDocument: td, position: pos("surf s1 cyl", 8) });
const labels = (c.result ?? []).map((i: any) => i.label);
check("completion of surface types", labels.includes("cyl") && labels.includes("sqc"), `${labels.length} items`);

const s = await request("textDocument/signatureHelp", { textDocument: td, position: pos("set pop 10000 ", 14) });
const sig = s.result?.signatures?.[0];
const active = sig?.parameters?.[s.result.activeParameter]?.label;
check("signature help", sig && sig.label.slice(active[0], active[1]) === "NGEN", sig?.label);

const so = await request("textDocument/signatureHelp", { textDocument: td, position: pos("dx -1 ", 6) });
const osig = so.result?.signatures?.[0];
const oactive = osig?.parameters?.[so.result?.activeParameter]?.label ?? [0, 0];
check("signature inside an option", osig && osig.label.slice(oactive[0], oactive[1]) === "XMAX", osig?.label);

const de = await request("textDocument/definition", { textDocument: td, position: pos("de egrid", 4) });
check("definition of an energy grid", de.result?.range?.start?.line === pos("ene egrid").line);

const ih = await request("textDocument/inlayHint", { textDocument: td, range: { start: { line: 0, character: 0 }, end: { line: 999, character: 0 } } });
check("inlay hints", (ih.result ?? []).some((x: any) => x.label === "NPG:"), `${ih.result?.length} hints`);

const d = await request("textDocument/definition", { textDocument: td, position: pos("-s1", 1) });
check("go to definition", d.result?.range?.start?.line === pos("surf s1").line);

await new Promise((r) => setTimeout(r, 200));
const diag = notes.find((n) => n.method === "textDocument/publishDiagnostics")?.params?.diagnostics ?? [];
const msgs = diag.map((x: any) => x.message);
check("diagnostics", msgs.some((m: string) => m.includes("nosuch")) && msgs.some((m: string) => m.includes("badtype")), msgs.join(" | "));

// Templates: choosing a card inserts it with <...> placeholders.
let docNo = 0;
async function completeIn(content: string) { // "|" marks the cursor
  const off = content.indexOf("|");
  const before = content.slice(0, off);
  const u = `file:///t${++docNo}.sss`;
  notify("textDocument/didOpen", { textDocument: { uri: u, languageId: "serpent", version: 1, text: before + content.slice(off + 1) } });
  const r = await request("textDocument/completion", { textDocument: { uri: u }, position: { line: before.split("\n").length - 1, character: off - before.lastIndexOf("\n") - 1 } });
  return { uri: u, items: (r.result ?? []) as any[] };
}
const newText = (items: any[], label: string) => items.find((i) => i.label === label)?.textEdit.newText as string | undefined;

const t1 = await completeIn("mat|");
check("mat inserts a template", /^mat <NAME>\$\{1:\} <DENS>\n  <NUC> <FRAC>$/.test(newText(t1.items, "mat") ?? ""), newText(t1.items, "mat"));
check("one item per card form", t1.items.filter((i) => i.label === "cell").length === 3);
check("existing card keeps its values", newText((await completeIn("mat| fuel -10.4")).items, "mat") === "mat");
check("card name is not offered twice", (await completeIn("mat|")).items.filter((i) => i.label === "mat").length === 1);
// A fresh template must be read back as the form it came from.
{
  const idx = new Index(db), wrong: string[] = [];
  for (const c of [...db.cards, ...db.set]) c.forms.forEach((f, i) => {
    if (newer(f.since ?? c.since, "2.2.0")) return;
    const text = (c.card.startsWith("set ") ? "set " : "") + formTemplate(c, f, c.card.replace(/^set /, ""));
    const got = analyze(idx, text).resolved[0]?.formIndex;
    if (got !== i) wrong.push(`${f.syntax} → form ${got}`);
  });
  check("templates resolve to their own form", wrong.length === 0, wrong.join(" | "));
}
const t2 = await completeIn("surf s1 <surface tipi, ör. cyl, sqc, pz>|");
const cyl = t2.items.find((i) => i.label === "cyl");
check("placeholder is replaced as a whole", cyl?.textEdit.range.start.character === 8 && cyl.textEdit.range.end.character === 40 && cyl.textEdit.newText.startsWith("cyl <"), JSON.stringify(cyl?.textEdit));
check("placeholder lists defined materials", (await completeIn("mat fuel -10 92235.09c 1\npin 1\n  <bölgenin malzemesi>| <dış yarıçap, cm>\n  <en dış>")).items.some((i) => i.label === "fuel"));
check("option template", newText((await completeIn("mat fuel -10.4 | \n 92235.09c 1")).items, "tmp")?.startsWith("tmp <") === true);
check("set option template", newText((await completeIn("set po|")).items, "pop")?.startsWith("pop <") === true);

const t3 = await completeIn("mat fuel <DENS>|\n  92235.09c <FRAC>\nlat 10 <TYPE: 1/2/3> 0 0 17 17 1.26\n  <NX*NY × UNIn>\n");
await new Promise((r) => setTimeout(r, 200));
const d3 = notes.filter((n) => n.params?.uri === t3.uri).at(-1)?.params.diagnostics ?? [];
check("placeholders are to-dos, not errors", d3.length === 4 && d3.every((x: any) => x.severity === 3), d3.map((x: any) => x.message).join(" | "));

// Wrong card, typos and quick fixes.
const lines = (t: string) => t.split("\n");
async function problemsIn(content: string, u = `file:///t${++docNo}.sss`) {
  notify("textDocument/didOpen", { textDocument: { uri: u, languageId: "serpent", version: 1, text: content } });
  const acts = await request("textDocument/codeAction", { textDocument: { uri: u }, range: { start: { line: 0, character: 0 }, end: { line: 999, character: 0 } }, context: { diagnostics: [] } });
  const list = notes.filter((n) => n.params?.uri === u).at(-1)?.params.diagnostics ?? [];
  // Unused names are faded hints, kept apart so the checks above count only real problems.
  const faded = (x: any) => x.tags?.includes(1);
  return { uri: u, messages: list.filter((x: any) => !faded(x)).map((x: any) => x.message) as string[], unused: list.filter(faded).map((x: any) => x.message) as string[], fixes: (acts.result ?? []) as any[] };
}
const apply = (content: string, fix: any, u: string) => {
  const e = fix.edit.changes[u][0], l = lines(content);
  l[e.range.start.line] = l[e.range.start.line].slice(0, e.range.start.character) + e.newText + l[e.range.start.line].slice(e.range.end.character);
  return l.join("\n");
};
const wrong = "surf n1 u1 water -a b\n";
const w = await problemsIn(wrong);
check("surf written for cell: one message, one fix", w.messages.length === 1 && /cell mi/.test(w.messages[0]) && apply(wrong, w.fixes[0], w.uri).startsWith("cell n1 u1"), w.messages.join(" | "));
check("cell written for surf", /surf mü/.test((await problemsIn("cell s1 cyl 0 0 1\n")).messages.join()));
check("misspelt surface type", /istedin: cyl\?/.test((await problemsIn("surf s1 cly 0 0 1\n")).messages.join()));
check("decimal comma", /nokta olmalı \(-6\.5\)/.test((await problemsIn("mat m -6,5 1001.06c 1\n")).messages.join()));
check("mix, dep, div, mesh, include are known", (await problemsIn("mix w rgb 0 0 255\n a 0.5\n b 0.5\ndep butot 0.1 1 5\ndiv f sep 1 subz 4 0 100 subr -2 0 0.2 0.4\nmesh 8 4 d 3 500 500\nmesh 3 500 500\nset rfr idx 2 \"a.wrk\"\nset rfr -30 b.wrk\nset inventory top 10 dh\nset inventory U-235 all\ntrans u x 0 0 1\npin p\n a 1\n fill z\n")).messages.length === 0);
check("misspelt card", /istedin: surf\?/.test((await problemsIn("mat m -1 1001.06c 1\nsruf s1 pz 1\n")).messages.join()));
const miss = await problemsIn("surf s1 cyl 0 0\n");
check("missing values can be added", /^surf s1 cyl 0 0 <[^>]+>\n/.test(apply("surf s1 cyl 0 0\n", miss.fixes[0], miss.uri)));
const unclosed = await problemsIn("pin CR\nvoid 0.35\n");
const openAt = notes.filter((n) => n.params?.uri === unclosed.uri).at(-1)?.params.diagnostics.find((x: any) => /MATN/.test(x.message));
check("a missing value is marked at the last value only", /^En dıştaki malzeme eksik.*yarıçap yazma; 0\.35 cm'den sonrasını/.test(openAt?.message) && openAt.range.start.line === 1 && openAt.range.start.character === 5 && openAt.range.end.character === 9, JSON.stringify(openAt));
check("no undefined names in a draft", (await problemsIn("cell c1 0 water -s1\n")).messages.length === 0);
const un = "set pop 100 10 10\nsurf top pz 1\ncell c1 0 void -tpo # ( low )\n";
const unr = await problemsIn(un);
check("undefined surface", unr.messages.length === 2 && /tpo .*istedin: top\?/.test(unr.messages[0]) && /^low /.test(unr.messages[1]), unr.messages.join(" | "));
check("missing surface can be created", unr.fixes.some((f) => f.edit.changes[unr.uri][0].newText.startsWith("surf low <")));
check("defined twice", /ikinci kez/.test((await problemsIn("surf a pz 1\nsurf a pz 2\n")).messages.join()));

// nest, both ways of writing it.
check("nest: one type or a type per region", (await problemsIn("nest a cyl\n m 0.1\n fill b 0.4\n w\nnest b\n m cyl 0 0 0.1\n fill c sqc 0 0 1\n w\nnest c sph\n m 1\n void\n")).messages.length === 0);
const nt = await problemsIn("nest a\n m 0.1\n w 0.2\n w\n");
check("nest without a type", nt.messages.length === 1 && /nest a cyl/.test(nt.messages[0]) && apply("nest a\n m 0.1", nt.fixes[0], nt.uri).startsWith("nest a cyl\n"), nt.messages.join(" | "));
const nu = await problemsIn("set pop 100 10 10\nmat fuel12 -10 92235.09c 1\nnest p cyl\n fuel122 0.4\n fuel12\n");
check("doubled key in a numbered name", nu.messages.length === 1 && /istedin: fuel12\?/.test(nu.messages[0]), nu.messages.join(" | "));
check("nest layer completes surface types", (await completeIn("nest a\n m |\n")).items.some((i) => i.label === "cyl"));

const nb = await problemsIn("mat m\u00a0-1 1001.06c 1\n");
check("no-break space from copied text", nb.messages.length === 1 && /özel bir boşluk/.test(nb.messages[0]) && apply("mat m\u00a0-1 1001.06c 1", nb.fixes[0], nb.uri) === "mat m -1 1001.06c 1", nb.messages.join(" | "));

// Names across include files.
const file = (n: string) => join(ROOT, "test/fixtures/multi", n);
const open = (n: string) => problemsIn(readFileSync(file(n), "utf8"), pathToFileURL(file(n)).href);
const main = await open("main.sss");
check("include: the typo here, and the one in the included file", main.messages.length === 2 && /bxo .*box/.test(main.messages[0]) && /Include edilen dosyada tanımsız ad var: steal \(parts\.sss\)/.test(main.messages[1]), main.messages.join(" | "));
const part = await open("parts.sss");
check("part file is checked with its main input", part.messages.length === 1 && /steal .*steel/.test(part.messages[0]), part.messages.join(" | "));
const at = (n: string, needle: string, d = 0) => { const t = readFileSync(file(n), "utf8"), o = t.indexOf(needle) + d, b = t.slice(0, o); return { line: lines(b).length - 1, character: o - b.lastIndexOf("\n") - 1 }; };
const mu = { uri: main.uri };
check("definition in an included file", (await request("textDocument/definition", { textDocument: mu, position: at("main.sss", "fill tank", 6) })).result?.uri === part.uri);
check("hover shows the definition", /surf box sqc 0 0 5/.test((await request("textDocument/hover", { textDocument: mu, position: at("main.sss", "-box", 2) })).result?.contents.value ?? ""));
const rn = (await request("textDocument/rename", { textDocument: mu, position: at("main.sss", "steel", 1), newName: "ss316" })).result?.changes ?? {};
check("rename in every file", rn[main.uri]?.length === 1 && rn[part.uri]?.length === 3, JSON.stringify(Object.values(rn).map((x: any) => x.length)));
check("rename refuses a taken name", !!(await request("textDocument/rename", { textDocument: mu, position: at("main.sss", "surf box", 6), newName: "wall" })).error);
check("references", (await request("textDocument/references", { textDocument: mu, position: at("main.sss", "surf box", 6), context: { includeDeclaration: true } })).result?.length === 3);
check("outline", (await request("textDocument/documentSymbol", { textDocument: mu })).result?.map((x: any) => x.name).join() === "surf box,cell in,cell out,cell bad");

const mi = await request("serpent/mainInputs", { uri: part.uri });
check("a part file runs through its main input", mi.result?.join() === file("main.sss"), JSON.stringify(mi.result ?? mi.error));
check("run arguments", runArgs("m", "plot", 8, ["-noplot"]).join(" ") === "-omp 8 -noplot -plot m" && runArgs("m", "run", 0, []).join(" ") === "m");
check("command goes through the user's shell", launch("serpent", ["-omp", "8", "a'b c"], "linux", "/bin/zsh").flat().join("|") === "/bin/zsh|-ic|serpent -omp 8 'a'\\''b c'");
check("plot files", plotFiles(["m_geom10.png", "m_geom2.png", "m_mesh1.png", "mm_geom1.png"], "m").join() === "m_geom2.png,m_geom10.png");
check("keff", readKeff("ANA_KEFF (idx, [1:   6]) = [  1.00200E+00 0.00100  9.9E-01 0.001 ];\n") === "1.00200 ± 0.00100");

// Two inputs sharing an include file.
const sfile = (n: string) => join(ROOT, "test/fixtures/shared", n), suri = (n: string) => pathToFileURL(sfile(n)).href;
const sopen = (n: string) => problemsIn(readFileSync(sfile(n), "utf8"), suri(n));
const sat = (n: string, needle: string) => { const b = readFileSync(sfile(n), "utf8").split(needle)[0]; return { line: lines(b).length - 1, character: b.length - b.lastIndexOf("\n") }; };
const srename = async (n: string, needle: string, newName: string) => (await request("textDocument/rename", { textDocument: { uri: suri(n) }, position: sat(n, needle), newName }));
const counts = (r: any) => Object.entries(r.result?.changes ?? {}).map(([u, e]: any) => `${u.split("/").pop()}:${e.length}`).sort().join(" ");
const sa = await sopen("a.sss"), sb = await sopen("b.sss"), sc = await sopen("common.sss");
check("shared include: the input that has every name is clean", sa.messages.length === 0, sa.messages.join(" | "));
check("shared include: the other input says what is missing", sb.messages.join() === "Include edilen dosyada tanımsız ad var: onlya (common.sss).", sb.messages.join(" | "));
check("shared include: the part names the input without it", sc.messages.join() === "onlya adlı malzeme şu input'ta tanımlı değil: b.sss.", sc.messages.join(" | "));
const sr = counts(await srename("a.sss", "coolant\ncell", "water"));
check("rename reaches the other input through a shared file", sr === "a.sss:1 b.sss:1 common.sss:2", sr);
const so1 = counts(await srename("a.sss", "own -1", "mine"));
check("rename leaves the other input's own name alone", so1 === "a.sss:2", so1);
check("rename refuses a name taken in the other input", /zaten tanımlı \(b\.sss\)/.test((await srename("a.sss", "coolant\ncell", "bonly")).error?.message ?? ""));
check("references across inputs", (await request("textDocument/references", { textDocument: { uri: suri("a.sss") }, position: sat("a.sss", "coolant\ncell"), context: { includeDeclaration: true } })).result?.length === 4);
notify("textDocument/didClose", { textDocument: { uri: sb.uri } });
await request("textDocument/foldingRange", { textDocument: { uri: suri("a.sss") } }); // by now the close was handled
check("closing a file clears its problems", notes.filter((n) => n.params?.uri === sb.uri).at(-1)?.params.diagnostics.length === 0);

// branch, coef, rep, src and the options for group constants, burnup and external sources.
const model = "set acelib \"other.xsdata\"\nset pop 100 10 10\nmat fuel -10 92235.09c 1\nmat w1 -1 1001.06c 1 moder lw 1001\nmat w2 -1 1001.06c 1 moder lw 1001\ntherm lw lwj3.11t\npin p1\nfuel 0.4\nw1\npin p2\nw1\nsurf s cyl 0 0 5\ncell c1 0 fill p1 -s\ncell c2 0 outside s\nbranch nom\nbranch hot stp fuel -10 900 stp w1 -0.7 600 lw t.1t t.2t repm w1 w2 var BOR 1000 xenon 0\nbranch rod repu p1 p2\n";
const okNew = await problemsIn(`${model}coef 3 0 0.1 -5 2 nom hot 1 rod\nrep R rm fuel w1 ru p1 p2\ndep pro R butot 0.1 1\ndep bra nom\nsrc a n sc c1 sx -1 1 se 2\nsrc b sm fuel sr 92235.09c 18 sw 2\nsrc c ss -s sb 2 1E-6 0 1 1\nsrc d sg -1 2 sf "x.src" 1\nset gcu p1 0\nset gcu -1\nset nfg 2 0.625E-6\nset nfg 2\nset nfg nj18\nset his yes\nset pcc leli 10 10\nset pcc 1\nset xenon 1 fuel\nset samarium 0\nset dbrc 0.4E-6 210E-6 92238.00c\n`);
check("new cards: valid input is clean", okNew.messages.length === 0 && okNew.unused.length === 0, [...okNew.messages, ...okNew.unused].join(" | "));
const bad = async (line: string) => (await problemsIn(`${model}${line}\n`)).messages.join(" | ");
const says2 = async (line: string, expected: RegExp) => { const got = await bad(line); check(`${line}: ${expected.source}`, expected.test(got), expected.test(got) ? "" : got); };
await says2("coef 1 0 3 nom hot", /^Eksik parametre: BR3 \([^|]+\)$/);
await says2("coef 1 0 1 nom hot 1 rod", /^Burada NBR \(sayı\) bekleniyor[^|]*$/);
await says2("coef 1 0 1 nmo", /nmo adlı branch tanımlı değil.*nom\?/);
await says2("dep bra yok", /yok adlı branch tanımlı değil/);
await says2("dep pro yok butot 1", /yok adlı reprocessor/);
await says2("set gcu yok", /yok adlı universe tanımlı değil/);
await says2("src a sm feul", /feul .*fuel\?/);
await says2("set xenon 2", /2\.2 ile geldi/);
check("2.2 forms are not offered for 2.1.30", (await completeIn("set pc|")).items.filter((i) => i.label === "pcc").length === 1);
check("coef completes branch names", (await completeIn("branch nom\ncoef 1 0 1 |")).items.some((i) => i.label === "nom"));
const cs = (await request("textDocument/signatureHelp", { textDocument: { uri: (await completeIn("coef 2 0 1 |")).uri }, position: { line: 0, character: 11 } })).result;
{ const g = cs?.signatures[0], p = g?.parameters[cs.activeParameter]?.label; check("coef signature follows the counts", !!p && g.label.slice(p[0], p[1]) === "NBR", g?.label); }

// Folding: a card over several lines, from its keyword to its last value.
const folds = (await request("textDocument/foldingRange", { textDocument: { uri } })).result ?? [];
const fold = (from: string, to: string) => folds.some((f: any) => f.startLine === pos(from).line && f.endLine === pos(to).line);
check("folding: mat and lat", fold("mat fuel", "8016.09c 2.0") && fold("lat 20", "p1 p1\n\nene"), JSON.stringify(folds));
check("folding: one-line cards do not fold", !folds.some((f: any) => f.startLine === pos("surf s1").line));

// Lattice maps; layouts checked against Serpent's geometry plotter (3×3, rows "R G K / B K K / K K K").
const mapOf = (t: string, needle = "L ") => { const h = hover(index, analyze(index, t), t.indexOf(needle) + 1, "2.1.30")?.text ?? ""; return /```text\n([^`]*)```/.exec(h)?.[1] ?? ""; };
const lat = (type: number) => `lat L ${type} 0 0 3 3 1.0\nR G K\nB K K\nK K K\n`;
check("lattice map: square", mapOf(lat(1)) === "C C C\nD C C\nA B C\n\nA R (1)\nB G (1)\nC K (6)\nD B (1)\n", mapOf(lat(1)));
check("lattice map: X-type hex", mapOf(lat(2)).startsWith("  C C C\n D C C\nA B C\n"), mapOf(lat(2)));
check("lattice map: Y-type hex turned", mapOf(lat(3)).startsWith("A B C\n D C C\n  C C C\n"), mapOf(lat(3)));
check("lattice map: hex filler", mapOf("lat L 2 0 0 3 3 1\nw f f\nf f f\nf f w\n")=== "  A A ·\n A A A\n· A A\n\n· w (2)\nA f (7)\n");
check("lattice map: on the name and where it is filled", mapOf(lat(2), "L 2") !== "" && mapOf(`${lat(2)}cell c 0 fill L -s\n`, "L -s") !== "");
check("lattice map: not on the keyword (card help stays short)", mapOf(lat(2), "lat") === "");
{ const { latticeMap } = await import("../src/latmap.ts"); const card = analyze(index, lat(3)).cards[0];
  const pic = /base64,([^)]*)\)/.exec(latticeMap(card, true) ?? "")?.[1];
  const svgText = pic ? Buffer.from(pic, "base64").toString() : "";
  const size = (n: number, names: number, type = 1) => { const m = latticeMap(analyze(index, `lat Z ${type} 0 0 ${n} ${n} 1\n${Array.from({ length: n * n }, (_, k) => `u${k % names}`).join(" ")}\n`).cards[0], true) ?? "";
    const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(Buffer.from(/base64,([^)]*)\)/.exec(m)?.[1] ?? "", "base64").toString()) ?? []; return { w: Number(w), h: Number(h) }; };
  const sizes = [size(3, 2), size(9, 3), size(17, 5), size(17, 20), size(17, 4, 2), size(23, 4)];
  check("lattice picture fits the hover box without scrolling", sizes.every((s) => s.h > 0 && s.h <= 205 && s.w <= 500), JSON.stringify(sizes));
  const big = latticeMap(analyze(index, `lat B 3 0 0 23 23 1.275\n${Array.from({ length: 529 }, (_, k) => (k % 29 ? "pZ13" : "GT")).join(" ")}\n`).cards[0], true) ?? "";
  check("lattice picture fits VS Code's 100 000 character hover", big.includes("data:image/svg+xml") && big.length < 85_000, String(big.length));
  check("lattice picture (VS Code): every element drawn, with a legend", (svgText.match(/<use /g) ?? []).length === 9 && svgText.includes(">A  R (1)<")); }
{ // The link in the hover and what the large map asks for.
  const { latticeMap } = await import("../src/latmap.ts"), file = "file:///x/a%20(1).sss";
  const linked = latticeMap(analyze(index, lat(1)).cards[0], true, file) ?? "", args = /\]\(command:serpent\.lattice\?([^()\s]*)\)/.exec(linked)?.[1];
  check("large map: the link carries the file and the name", args !== undefined && JSON.stringify(JSON.parse(decodeURIComponent(args))) === JSON.stringify([file, "L"]), args);
  check("large map: no link for an editor that cannot open it", !(latticeMap(analyze(index, lat(1)).cards[0], true) ?? "").includes("command:") && !((await request("textDocument/hover", { textDocument: td, position: pos("lat 20", 4) })).result?.contents?.value ?? "").includes("command:"));
  const wide = analyze(index, `lat W 1 0 0 80 1 1\n${"u ".repeat(80)}\n`).cards[0];
  check("large map: a lattice too wide for the hover still has the link", /80×1.*command:/.test(latticeMap(wide, true, file) ?? "") && latticeMap(wide, true) === undefined);
  const got = (await request("serpent/lattice", { uri, name: "20" })).result;
  check("large map: elements of the lattice", got?.nx === 2 && got?.ny === 2 && got?.type === "1" && got?.unis.join(" ") === "p1 p1 p1 p1", JSON.stringify(got));
  check("large map: no such lattice", (await request("serpent/lattice", { uri, name: "none" })).result === null);
  const at = async (needle: string, delta = 0) => (await request("serpent/latticeAt", { uri, position: pos(needle, delta) })).result;
  check("large map: lattice at the cursor", (await at("lat 20", 4))?.found?.name === "20" && (await at("p1 p1\np1", 1))?.found?.name === "20" && !(await at("mat fuel", 5))?.found && (await at("mat fuel", 5))?.names.join() === "20", JSON.stringify(await at("lat 20", 4)));
  const { readLattice } = await import("../src/lattice.ts"), short = readLattice(analyze(index, "lat L 1 0 0 3 3 1\nR G K\n").cards[0]);
  check("large map: says how many elements there are when they do not match", short?.unis.length === 0 && short.given === 3, JSON.stringify(short));
}
check("lattice map: not for a wrong count", mapOf("lat L 1 0 0 3 3 1\nR G K\n") === "");

// Names defined but never used.
const uu = await problemsIn("set pop 100 10 10\nmat used -1 1001.06c 1 moder lw 1001\nmat spare -1 1001.06c 1\ntherm lw lwj3.11t\ntherm lw2 lwj3.11t\nsurf a cyl 0 0 1\nsurf b cyl 0 0 2\npin p\nused 0.4\nused\npin q\nused\ncell c1 0 fill p -a\ncell c2 0 outside a\ncell c3 9 used -a\n");
check("unused: mat, surf, therm, universe", uu.unused.join(" | ") === "spare adlı malzeme hiçbir yerde kullanılmıyor. | lw2 adlı thermal scattering (therm) hiçbir yerde kullanılmıyor. | b adlı surface hiçbir yerde kullanılmıyor. | q adlı universe hiçbir yerde kullanılmıyor. | 9 adlı universe hiçbir yerde kullanılmıyor.", uu.unused.join(" | "));
const st = (await request("textDocument/semanticTokens/full", { textDocument: { uri: uu.uri } })).result?.data ?? [];
check("unused as comment tokens (Kate)", init.result?.capabilities?.semanticTokensProvider?.legend.tokenTypes.join() === "comment" && st.join() === "2,4,5,0,0,2,6,3,0,0,2,5,1,0,0,4,4,1,0,0,4,8,1,0,0", st.join());
check("unused: nothing in a draft", (await problemsIn("mat spare -1 1001.06c 1\nsurf b cyl 0 0 2\n")).unused.length === 0);
const pu = await problemsIn(text, uri + "#unused");
check("unused: fixture", pu.unused.join(" | ") === "s3 adlı surface hiçbir yerde kullanılmıyor. | 20 adlı universe hiçbir yerde kullanılmıyor.", pu.unused.join(" | "));
check("unused: include files count", main.unused.length === 0 && part.unused.length === 0, [...main.unused, ...part.unused].join(" | "));
check("draft: only near misses are reported", (await problemsIn("mat fuel12 -10 92235.09c 1\nnest p cyl\n fuel122 0.4\n water\n")).messages.join() === "fuel122 adlı malzeme tanımlı değil. Şunu mu demek istedin: fuel12?");

// Temperatures come from the library the input names, also when its path is another computer's.
const hoverIn = async (t: string) => {
  const at = t.indexOf("|"), u = `file:///tmp/serpent-lsp-lib${nextId}.sss`, plain = t.replace("|", "");
  notify("textDocument/didOpen", { textDocument: { uri: u, languageId: "serpent", version: 1, text: plain } });
  const before = plain.slice(0, at);
  return (await request("textDocument/hover", { textDocument: { uri: u }, position: { line: before.split("\n").length - 1, character: at - before.lastIndexOf("\n") - 1 } })).result?.contents.value ?? "";
};
const acelib = 'set acelib "/no/such/folder/mini.xsdata"\n';
const hu = await hoverIn(`${acelib}mat m -1 922|35.09c 1\n`);
check("library temperature on hover", /09c \(900 K; mini\.xsdata\)/.test(hu) && /`\.03c` 300 K · `\.09c` 900 K/.test(hu) && /mini\.xsdata/.test(hu), hu);
check("library names", libraryName("/a/sss_endfb7u.xsdata").startsWith("ENDF/B-VII,") && libraryName("sss_endf71x.xsdata").startsWith("ENDF/B-VII.1,") && libraryName("/a/own.xsdata") === "own.xsdata");
check("metastable from the library", /Ag-110m/.test(await hoverIn(`${acelib}mat m -1 473|10.03c 1\n`)));
check("thermal table temperature", /600 K tablosu/.test(await hoverIn(`${acelib}therm w lwtr|.02t\n`)));
check("default library without set acelib", /300 K/.test(await hoverIn("mat m -1 922|35.03c 1\n")));
check("unknown library: no temperature", !/900 K;/.test(await hoverIn('set acelib "other.xsdata"\nmat m -1 922|35.09c 1\n')));

// Checks against the library: missing tables, tables hotter than the material.
const here = `set acelib "${join(ROOT, "test/fixtures/lib/mini.xsdata")}"\n`;
const lm = await problemsIn(`${here}mat m -1 92235.06c 1\n`);
check("missing nuclide: error with what the library has", lm.messages.length === 1 && /92235\.06c kütüphanede yok .*\.03c 300 K, \.09c 900 K/.test(lm.messages[0]) && lm.fixes.length === 2, lm.messages.join(" | "));
check("missing nuclide on another computer's path: warning", /bu bilgisayarda yok/.test((await problemsIn(`${acelib}mat m -1 92235.06c 1\n`)).messages.join()));
check("missing therm table", /lwtr\.05t kütüphanede yok/.test((await problemsIn(`${here}therm w lwtr.05t\n`)).messages.join()));
check("no library: silent", (await problemsIn('set acelib "other.xsdata"\nmat m -1 92235.06c 1\n')).messages.length === 0);
const hot = `${here}mat fuel -10 tmp 565\n  92235.09c 1\n`;
const ht = await problemsIn(hot);
check("table hotter than tmp", ht.messages.length === 1 && /900 K'lik tablo.*tmp 565 K/.test(ht.messages[0]) && apply(hot, ht.fixes[0], ht.uri).includes("92235.03c 1"), ht.messages.join(" | "));
check("tms and tft too", /tms 300 K/.test((await problemsIn(`${here}mat f -10 tms 300 92235.09c 1\n`)).messages.join()) && /tft alt sınırı 600 K/.test((await problemsIn(`${here}mat f -10 tft 600 1200 92235.09c 1\n`)).messages.join()));
check("table at the material temperature is fine", (await problemsIn(`${here}mat f -10 tmp 900 92235.09c 1 U-235.09c 1\n`)).messages.length === 0);
check("therm temperature outside its tables", /700 K tabloların arasında değil \(300–600 K\)/.test((await problemsIn(`${here}therm w 700 lwtr.01t lwtr.02t\n`)).messages.join()));
check("therm temperature inside", (await problemsIn(`${here}therm w 450 lwtr.01t lwtr.02t\n`)).messages.length === 0);
const lc = await completeIn(`${here}mat fuel -10 tmp 565\n  92235.|\n`);
check("library completion", lc.items.map((i: any) => i.label).join() === "92235.03c,92235.09c" && /kullanılamaz/.test(lc.items[1].detail) && lc.items[0].sortText < lc.items[1].sortText, lc.items.map((i: any) => `${i.label} ${i.detail}`).join(" | "));
check("library completion for therm", (await completeIn(`${here}therm w lwtr.|\n`)).items.map((i: any) => i.label).join() === "lwtr.01t,lwtr.02t");

// A comma separates values, as Serpent 2.1.30 reads it; rgb and its colours.
for (const t of ["mat m -1 rgb 255,40,0 92235.09c 1\n", "mat m -1 rgb 255, 40, 0 92235.09c 1\n", "mat m -1 rgb 255,40 0 92235.09c 1\n", "set pop 100,5 5\n", "surf s cyl 0,0,0.5\n"]) {
  const m = (await problemsIn(t)).messages;
  check(`comma: ${t.trim()}`, m.length === 0, m.join(" | "));
}
check("rgb over 255", (await problemsIn("mat m -1 rgb 300 40 0 92235.09c 1\n")).messages.join() === "R 0 ile 255 arasında olmalı.");
const cu = await problemsIn("mat a -1 rgb 255,40,0 92235.09c 1\nmat b -1 rgb 300 0 0 92235.09c 1\nmix c rgb 0 0 255 a 1\n");
const cols = (await request("textDocument/documentColor", { textDocument: { uri: cu.uri } })).result;
check("colour boxes", cols.length === 2 && cols[0].color.red === 1 && cols[0].range.start.character === 13 && cols[0].range.end.character === 21 && cols[1].color.blue === 1, JSON.stringify(cols));
const pick = (await request("textDocument/colorPresentation", { textDocument: { uri: cu.uri }, color: { red: 0.5, green: 1, blue: 0, alpha: 1 }, range: cols[0].range })).result;
check("colour picker writes three integers", pick[0].textEdit.newText === "128 255 0");
const pal = (await completeIn("mat m -1 rgb |\n")).items.filter((i: any) => i.kind === 16);
check("ready colours", pal.length > 10 && pal.every((i: any) => /^\d+ \d+ \d+$/.test(i.textEdit.newText) && /^#[0-9a-f]{6}$/.test(i.documentation)));
const blanks = "mat m -1 rgb <R> <G> <B>\n", bd = analyze(index, blanks), bc = complete(index, bd, blanks.indexOf(" <G>"), "2.1.30");
check("a ready colour fills all three blanks", bc.items.some((i) => i.kind === "colour") && bc.colourEnd === blanks.length - 1);
check("Kate: no ready colour over several blanks", !(await completeIn("mat m -1 rgb <R>| <G> <B>\n")).items.some((i: any) => i.kind === 16));
check("goes to the folder of the input when no folder is open", launch("sss2", ["a.sss"], "linux", "/bin/zsh", "/x/a b")[1][1] === "cd '/x/a b' && sss2 a.sss");
check("home folder in the Serpent command", launch("~/s/sss2", [], "linux", "/bin/zsh")[1][1] === `${homedir()}/s/sss2` && launch("/opt/a b/sss2", [], "linux", "/bin/zsh")[1][1] === "'/opt/a b/sss2'");

// Looking for Serpent: by name and content, without starting anything.
const box = mkdtempSync(join(tmpdir(), "serpent-find-")), put = (f: string, t: string, mode = 0o755) => { mkdirSync(dirname(join(box, f)), { recursive: true }); writeFileSync(join(box, f), t, { mode }); return join(box, f); };
const elf = "\x7fELF....SERPENT_DATA....";
const good = [put("p/serpent", "#!/bin/sh\nexec /x/sss2 \"$@\"\n"), put("home/codes/Serpent2/sss2", elf), put("home/a b/c/serpent_openMP", elf)];
put("home/sss2", "\x7fELF....something else"); put("home/x/sss2", elf, 0o644); put("home/x/serpent.py", "#!/usr/bin/python\nserpent"); put("home/.cache/sss2", elf); put("home/x/serpent-notes", "serpent");
const where = { roots: [join(box, "home")], path: join(box, "p") };
check("finds Serpent, PATH first, and nothing else", JSON.stringify((await findSerpent("linux", "/bin/sh", undefined, where)).sort()) === JSON.stringify([...good].sort()));
check("the search can be stopped", (await findSerpent("linux", "/bin/sh", () => true, where)).length === 0);
check("command of the setting: exists or not", await commandExists("sh", box, "linux", "/bin/sh") && !(await commandExists("no-such-sss2", box, "linux", "/bin/sh")) && await commandExists(good[2], box, "linux", "/bin/sh") && !(await commandExists(join(box, "gone/sss2"), box, "linux", "/bin/sh")) && !(await commandExists("", box, "linux", "/bin/sh")));

// Serpent in Cygwin, with a stand-in for Cygwin: its bash is this computer's.
const cyg = join(box, "cygwin64"), exe = "MZ....SERPENT_DATA....cygwin1.dll";
put("cygwin64/bin/cygwin1.dll", ""); put("cygwin64/bin/cygpath", '#!/bin/sh\nfor a; do :; done; printf %s "$a"\n');
put("cygwin64/bin/bash.exe", `#!/bin/sh\nPATH="${cyg}/bin:${cyg}/codes/Serpent2/bin:$PATH"; export PATH\nexec bash -c "$2"\n`);
const inside = put("cygwin64/codes/Serpent2/bin/serpentOpenMP.exe", exe), outside = put("else/sss2.exe", exe), native = put("else/serpent.exe", "MZ....SERPENT_DATA....");
put("cygwin64/usr/bin/sss2.exe", exe);
check("finds a Serpent in Cygwin's folders without its PATH", (await findSerpent("linux", "/bin/sh", undefined, { path: join(box, "none"), cygwins: [cyg] })).includes(inside));
const far = put("drive/tools/Serpent2/bin/sss2.exe", exe);
put("drive/Windows/sss2.exe", exe); put("drive/$Recycle.Bin/sss2.exe", exe);
check("looks on every drive, not in the folders of Windows", JSON.stringify(await findSerpent("linux", "/bin/sh", undefined, { path: join(box, "none"), roots: [], drives: [join(box, "drive")] })) === JSON.stringify([far]));
const needs = async (c: string) => (await findOnWindows(c, box, [cyg]))?.cygwin;
check("which Serpent has to start in Cygwin", await needs(inside) === cyg && await needs(outside) === cyg && await needs(native) === undefined && !!(await findOnWindows(native, box, [cyg])));
check("a command only Cygwin knows", (await findOnWindows("serpentOpenMP.exe", box, [cyg]))?.cygwin === cyg && !(await findOnWindows("no-such-sss2", box, [cyg])));
mkdirSync(join(box, "a 'b' (1)"));
const line = launchCygwin(cyg, "printf", ["%s|", "x y", "$HOME", "a'b"], join(box, "a 'b' (1)")).env.SERPENT_CHARMER_LINE;
check("folder and arguments reach Cygwin as they are", (await askCygwin(cyg, `${line}; pwd`))?.out === `x y|$HOME|a'b|${join(box, "a 'b' (1)")}\n`);
check("paths of Cygwin", fromCygwin("/cygdrive/c/a b", cyg) === "C:/a b" && fromCygwin("/codes/data", cyg) === join(cyg, "codes/data") && fromCygwin("/usr/bin/x", cyg) === join(cyg, "bin/x") && fromCygwin("C:\\a", cyg) === "C:\\a" && fromCygwin("//srv/a", cyg) === "//srv/a");
check("a Linux program is no Serpent for Windows", await isLinuxProgram(good[1]) && !(await looksLikeSerpent(good[1], "win32")) && await looksLikeSerpent(inside, "win32"));
rmSync(box, { recursive: true });

// Part files that nothing includes yet.
const draft = (n: string) => join(ROOT, "test/fixtures/draft", n);
const dp = await problemsIn(readFileSync(draft("pins.sss"), "utf8"), pathToFileURL(draft("pins.sss")).href);
const dd = await request("textDocument/definition", { textDocument: { uri: dp.uri }, position: { line: 2, character: 3 } });
check("definition in a file not included yet", dp.messages.length === 0 && dd.result?.uri.endsWith("mats.sss") && dd.result.range.start.line === 0, JSON.stringify(dd.result ?? dd.error));

await request("shutdown", {});
notify("exit", {});
server.kill();
process.exit(failed ? 1 : 0);
