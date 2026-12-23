// Tokenizes the fixture with the real VS Code TextMate engine and checks key
// scopes. Usage: node test/textmate.ts
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vsctm from "vscode-textmate";
import oniguruma from "vscode-oniguruma";

const require = createRequire(import.meta.url);
const wasm = readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm")).buffer;
await oniguruma.loadWASM(wasm);
const registry = new vsctm.Registry({
  onigLib: Promise.resolve({ createOnigScanner: (s: string[]) => new oniguruma.OnigScanner(s), createOnigString: (s: string) => new oniguruma.OnigString(s) }),
  loadGrammar: async () => vsctm.parseRawGrammar(readFileSync("editors/vscode/syntaxes/serpent.tmLanguage.json", "utf8"), "x.json"),
});
const grammar = (await registry.loadGrammar("source.serpent"))!;
const scopes = new Map<string, string>();
let stack = vsctm.INITIAL;
const sample = readFileSync("test/fixtures/pincell.sss", "utf8") + "\nmat <malzeme adı> -1\n";
for (const line of sample.split("\n")) {
  const r = grammar.tokenizeLine(line, stack);
  for (const t of r.tokens) {
    const text = line.slice(t.startIndex, t.endIndex);
    const scope = t.scopes[t.scopes.length - 1];
    if (text.trim() && !scopes.has(text)) scopes.set(text, scope);
  }
  stack = r.ruleStack;
}
const expect: Record<string, string> = {
  set: "keyword.control.card.serpent", pop: "support.function.set-option.serpent", nosuch: "invalid.illegal.set-option.serpent",
  mat: "keyword.control.card.serpent", fuel: "entity.name.definition.serpent", tmp: "variable.parameter.option.serpent",
  "92235.09c": "constant.other.nuclide.serpent", "-10.4": "constant.numeric.serpent", cyl: "storage.type.surface.serpent",
  badtype: "invalid.illegal.surface-type.serpent", fill: "constant.language.serpent", "lwj3.11t": "constant.other.nuclide.serpent",
  "pin cell test": "string.quoted.double.serpent", ":": "keyword.operator.serpent",
  "<malzeme adı>": "markup.changed.placeholder.serpent",
};
let bad = 0;
for (const [text, scope] of Object.entries(expect)) {
  const got = [...scopes].find(([k]) => k === text || k.replace(/"/g, "") === text)?.[1];
  const ok = got === scope;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${text.padEnd(14)} ${got}`);
}
process.exit(bad ? 1 : 0);
