// Serpent language server (LSP over stdio).
// Run: node src/server.ts --stdio

import {
  createConnection, ProposedFeatures, TextDocuments, TextDocumentSyncKind,
  CodeActionKind, CompletionItemKind, DiagnosticSeverity, DiagnosticTag, ErrorCodes, ResponseError, SymbolKind, InsertTextFormat, MarkupKind, InlayHintKind,
  type InitializeParams, type CompletionItem, type Diagnostic,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { dirname, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadDatabase } from "./data.ts";
import { Index } from "./resolve.ts";
import { render, type SnippetStyle } from "./template.ts";
import { crossCheck } from "./check.ts";
import { colours } from "./color.ts";
import { useImages } from "./latmap.ts";
import { latticeAt, latticeNamed, latticeNames, readLattice } from "./lattice.ts";
import { L, setLang, type Lang } from "./lang.ts";
import { findDef, findDefAround, sharedOccurrences, useAt, type Scope, type ScopeFile } from "./names.ts";
import { Libraries } from "./library.ts";
import { libraryCheck } from "./libcheck.ts";
import { Workspace } from "./scope.ts";
import { analyze, hover, complete, signature, inlayHints, diagnostics, outline, type Doc, type Problem } from "./features.ts";

// Source run: src/server.ts reads ../data. Bundled run: server.js and db.json side by side.
const HERE = dirname(fileURLToPath(import.meta.url));
const index = new Index(loadDatabase(existsSync(join(HERE, "db.json")) ? HERE : join(HERE, "..", "data")));

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const cache = new Map<string, { version: number; doc: Doc }>();

let target = "2.1.30";      // Serpent version the input is written for
let showInlay = true;
let latticeLink = false; // the editor can open the large map of a lattice
let unusedAsComment = false, canRefresh = false;
let snippets: SnippetStyle = "plain"; // what the editor does with placeholders

function docOf(td: TextDocument): Doc {
  const c = cache.get(td.uri);
  if (c && c.version === td.version) return c.doc;
  const doc = analyze(index, td.getText());
  cache.set(td.uri, { version: td.version, doc });
  return doc;
}

const pathOf = (uri: string) => { try { return uri.startsWith("file:") ? fileURLToPath(uri) : undefined; } catch { return undefined; } };
const openAt = (path: string) => documents.all().find((d) => pathOf(d.uri) === path);
const workspace = new Workspace(index, (path) => { const td = openAt(path); return td && docOf(td); });
const scopeOf = (td: TextDocument): Scope => workspace.scope(pathOf(td.uri), docOf(td));

// Location of a piece of any file in the scope, open or not.
function locate(td: TextDocument, file: ScopeFile, start: number, end: number) {
  const open = file.doc === docOf(td) ? td : openAt(file.path);
  const t = open ?? TextDocument.create(pathToFileURL(file.path).href, "serpent", 0, file.doc.text);
  return { uri: t.uri, range: { start: t.positionAt(start), end: t.positionAt(end) } };
}

const libraries = new Libraries();

const problems = (td: TextDocument): Problem[] => {
  const scope = scopeOf(td);
  return [...diagnostics(index, docOf(td), target), ...crossCheck(index, scope), ...libraryCheck(docOf(td), libraries.of(scope))];
};

connection.onInitialize((params: InitializeParams) => {
  const opts = (params.initializationOptions ?? {}) as { serpentVersion?: string; inlayHints?: boolean; snippets?: SnippetStyle; unusedAsComment?: boolean; latticeImage?: boolean; latticeLink?: boolean; language?: Lang };
  if (opts.language) setLang(opts.language);
  if (opts.serpentVersion) target = opts.serpentVersion;
  if (opts.snippets) snippets = opts.snippets;
  if (opts.inlayHints === false) showInlay = false;
  // Kate does not read diagnostic tags; it greys out text marked "comment" instead.
  unusedAsComment = opts.unusedAsComment === true;
  useImages(opts.latticeImage === true);
  latticeLink = opts.latticeLink === true;
  canRefresh = !!params.capabilities.workspace?.semanticTokens?.refreshSupport;
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      hoverProvider: true,
      completionProvider: { triggerCharacters: [" ", "."], resolveProvider: false },
      signatureHelpProvider: { triggerCharacters: [" "], retriggerCharacters: [" "] },
      inlayHintProvider: showInlay,
      definitionProvider: true,
      referencesProvider: true,
      renameProvider: true,
      documentSymbolProvider: true,
      foldingRangeProvider: true,
      colorProvider: true,
      codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix] },
      ...(unusedAsComment ? { semanticTokensProvider: { legend: { tokenTypes: ["comment"], tokenModifiers: [] }, full: true } } : {}),
    },
    serverInfo: { name: "serpent-lsp", version: "0.0.1" },
  };
});

// Unused names as "comment" tokens: [line delta, start delta, length, type, modifiers] each.
connection.languages.semanticTokens.on(async ({ textDocument }) => {
  await libraries.ready;
  const td = documents.get(textDocument.uri);
  if (!td || !unusedAsComment) return { data: [] };
  const data: number[] = [];
  let line = 0, char = 0;
  for (const p of problems(td).filter((x) => x.unused).sort((a, b) => a.start - b.start)) {
    const at = td.positionAt(p.start);
    data.push(at.line - line, at.line === line ? at.character - char : at.character, p.end - p.start, 0, 0);
    line = at.line; char = at.character;
  }
  return { data };
});

connection.onHover(async ({ textDocument, position }) => {
  await libraries.ready;
  const td = documents.get(textDocument.uri);
  if (!td) return null;
  const scope = scopeOf(td);
  const h = hover(index, docOf(td), td.offsetAt(position), target, scope, libraries.of(scope), latticeLink ? td.uri : undefined);
  if (!h) return null;
  return { contents: { kind: MarkupKind.Markdown, value: h.text }, range: { start: td.positionAt(h.start), end: td.positionAt(h.end) } };
});

const KIND: Record<string, CompletionItemKind> = {
  card: CompletionItemKind.Keyword, set: CompletionItemKind.Property, option: CompletionItemKind.Field,
  value: CompletionItemKind.EnumMember, surface: CompletionItemKind.Class, ref: CompletionItemKind.Reference, colour: CompletionItemKind.Color,
};

connection.onCompletion(async ({ textDocument, position }) => {
  await libraries.ready;
  const td = documents.get(textDocument.uri);
  if (!td) return [];
  const offset = td.offsetAt(position);
  const scope = scopeOf(td);
  const found = complete(index, docOf(td), offset, target, scope, libraries.of(scope)), { start, end, colourEnd = end } = found;
  // Kate replaces only the word at the cursor, so it cannot fill the other two blanks.
  const items = colourEnd > end && snippets !== "tabstop" ? found.items.filter((i) => i.kind !== "colour") : found.items;
  const range = { start: td.positionAt(start), end: td.positionAt(end) };
  const prefix = td.getText({ start: range.start, end: position });
  return items.map((i, n): CompletionItem => {
    const t = i.template ? render(i.template, snippets) : { text: i.insert ?? i.label, snippet: false };
    return {
    label: i.label,
    kind: KIND[i.kind],
    detail: i.detail,
    // A colour is plain "#rrggbb"; VS Code draws it next to the name.
    documentation: i.kind === "colour" ? i.doc : i.doc ? { kind: MarkupKind.Markdown, value: i.doc } : undefined,
    sortText: `${i.sort ?? "5"}${i.label} ${String(n).padStart(4, "0")}`, // forms keep their order
    // Inside a placeholder the editor would filter by its text: match everything.
    filterText: prefix.startsWith("<") ? prefix : undefined,
    insertTextFormat: t.snippet ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
    textEdit: { range: i.kind === "colour" ? { start: range.start, end: td.positionAt(colourEnd) } : range, newText: t.text },
    // After "rgb" is chosen, the list of colours opens by itself.
    ...(i.kind === "option" && i.label === "rgb" && snippets === "tabstop" ? { command: { title: "", command: "editor.action.triggerSuggest" } } : {}),
    };
  });
});

connection.onSignatureHelp(({ textDocument, position }) => {
  const td = documents.get(textDocument.uri);
  if (!td) return null;
  const s = signature(index, docOf(td), td.offsetAt(position));
  if (!s) return null;
  return {
    signatures: s.signatures.map((g) => ({
      label: g.label,
      documentation: { kind: MarkupKind.Markdown, value: g.doc },
      parameters: g.params.map((p) => ({ label: [p.start, p.end] as [number, number], documentation: { kind: MarkupKind.Markdown, value: p.doc } })),
    })),
    activeSignature: s.active,
    activeParameter: s.activeParam,
  };
});

connection.languages.inlayHint.on(({ textDocument, range }) => {
  const td = documents.get(textDocument.uri);
  if (!td || !showInlay) return [];
  return inlayHints(docOf(td), td.offsetAt(range.start), td.offsetAt(range.end)).map((h) => ({
    position: td.positionAt(h.offset), label: h.label, kind: InlayHintKind.Parameter, paddingRight: true,
  }));
});

connection.onDefinition(({ textDocument, position }) => {
  const td = documents.get(textDocument.uri);
  if (!td) return null;
  const offset = td.offsetAt(position);
  const scope = scopeOf(td);
  const use = useAt(docOf(td), offset);
  const def = use && findDefAround(scope, use.kinds, use.name);
  if (def) return locate(td, def.file, def.token.start, def.token.end);
  // On an include: open the file.
  const card = docOf(td).cards.find((c) => c.keyword === "include" && offset >= c.start && offset <= c.end);
  const name = card?.values[0]?.text;
  const file = name && scope.files.find((f) => f.path.endsWith(`/${name.replace(/^(\.\.?\/)+/, "")}`));
  return file ? locate(td, file, 0, 0) : null;
});

function sameName(td: TextDocument, offset: number) {
  const scope = scopeOf(td);
  const use = useAt(docOf(td), offset);
  if (!use) return null;
  const kind = use.def ? use.kind : findDef(scope, use.kinds, use.name)?.kind ?? use.kind;
  const path = pathOf(td.uri);
  const around = path ? workspace.inputsAround(path) : { inputs: [scope], missing: false };
  return { use, kind, missing: around.missing, ...sharedOccurrences(around.inputs, path ?? "", kind, use.name) };
}

connection.onReferences(({ textDocument, position, context }) => {
  const td = documents.get(textDocument.uri);
  const s = td && sameName(td, td.offsetAt(position));
  return s ? s.list.filter((o) => context.includeDeclaration || !o.use.def).map((o) => locate(td, o.file, o.use.start, o.use.end)) : [];
});

connection.onRenameRequest(({ textDocument, position, newName }) => {
  const td = documents.get(textDocument.uri);
  const s = td && sameName(td, td.offsetAt(position));
  const refuse = (m: string) => new ResponseError(ErrorCodes.InvalidRequest, m);
  if (!s) return refuse(L("Burada yeniden adlandırılacak bir ad yok.", "There is no name to rename here."));
  if (!/^[^\s"%<>():#,+-][^\s"%<>():#,]*$/.test(newName) || index.cardWords.has(newName)) return refuse(L(`${newName} ad olarak kullanılamaz.`, `${newName} cannot be used as a name.`));
  const taken = s.inputs.find((i) => findDef(i, [s.kind], newName));
  if (taken) return refuse(`${newName} ${L("zaten tanımlı", "is already defined")}${s.inputs.length > 1 ? ` (${taken.files[0].path.split("/").pop()})` : ""}.`);
  if (s.missing || s.inputs.some((i) => !i.complete && i.files.length > 1)) return refuse(L("Okunamayan bir include var; ad orada da geçiyor olabilir.", "An included file cannot be read; the name may appear there too."));
  const changes: Record<string, { range: ReturnType<typeof locate>["range"]; newText: string }[]> = {};
  for (const o of s.list) {
    const l = locate(td, o.file, o.use.start, o.use.end);
    (changes[l.uri] ??= []).push({ range: l.range, newText: newName });
  }
  return { changes };
});

const SYMBOL: Record<string, SymbolKind> = {
  mat: SymbolKind.Constant, mix: SymbolKind.Constant, surf: SymbolKind.Interface, cell: SymbolKind.Field, det: SymbolKind.Event,
};

connection.onDocumentSymbol(({ textDocument }) => {
  const td = documents.get(textDocument.uri);
  if (!td) return [];
  const range = (start: number, end: number) => ({ start: td.positionAt(start), end: td.positionAt(end) });
  return outline(docOf(td)).map((o) => ({
    name: o.name, detail: o.detail, kind: SYMBOL[o.kind] ?? SymbolKind.Class, range: range(o.start, o.end), selectionRange: range(o.nameStart, o.nameEnd),
  }));
});

// Every card that runs over several lines folds, from its keyword to its last value.
connection.onFoldingRanges(({ textDocument }) => {
  const td = documents.get(textDocument.uri);
  if (!td) return [];
  return docOf(td).cards.flatMap((c) => {
    const startLine = td.positionAt(c.start).line, endLine = td.positionAt(c.end).line;
    return endLine > startLine ? [{ startLine, endLine }] : [];
  });
});

// The colour box in front of rgb values, and what the colour picker writes back.
connection.onDocumentColor(({ textDocument }) => {
  const td = documents.get(textDocument.uri);
  if (!td) return [];
  return colours(docOf(td).resolved).map((c) => ({
    range: { start: td.positionAt(c.start), end: td.positionAt(c.end) },
    color: { red: c.rgb[0] / 255, green: c.rgb[1] / 255, blue: c.rgb[2] / 255, alpha: 1 },
  })).filter((c) => c.range.start.line === c.range.end.line);
});
connection.onColorPresentation(({ color, range }) => {
  const text = [color.red, color.green, color.blue].map((x) => Math.round(x * 255)).join(" ");
  return [{ label: text, textEdit: { range, newText: text } }];
});

connection.onCodeAction(({ textDocument, range }) => {
  const td = documents.get(textDocument.uri);
  if (!td) return [];
  const from = td.offsetAt(range.start), to = td.offsetAt(range.end);
  return problems(td).filter((p) => p.start <= to && p.end >= from).flatMap((p) => (p.fixes ?? []).map((f) => ({
    title: f.title,
    kind: CodeActionKind.QuickFix,
    diagnostics: [toDiagnostic(td, p)],
    edit: { changes: { [td.uri]: f.edits.map((e) => ({ range: { start: td.positionAt(e.start), end: td.positionAt(e.end) }, newText: e.text })) } },
  })));
});

// For the run buttons of the VS Code extension.
connection.onRequest("serpent/mainInputs", ({ uri }: { uri: string }) => {
  const path = pathOf(uri);
  return path ? workspace.mainInputs(path) : [];
});

// The large map: which lattice is at the cursor, and the elements of one by its name.
connection.onRequest("serpent/latticeAt", ({ uri, position }: { uri: string; position: { line: number; character: number } }) => {
  const td = documents.get(uri);
  if (!td) return { names: [] };
  const found = latticeAt(docOf(td), scopeOf(td), td.offsetAt(position));
  return { names: latticeNames(docOf(td)), ...(found && { found: { uri: found.path ? pathToFileURL(found.path).href : uri, name: found.name } }) };
});
connection.onRequest("serpent/lattice", ({ uri, name }: { uri: string; name: string }) => {
  const path = pathOf(uri), td = documents.get(uri) ?? (path ? openAt(path) : undefined);
  let doc = td && docOf(td);
  if (!doc && path) try { doc = analyze(index, readFileSync(path, "utf8")); } catch { /* deleted */ }
  const card = doc && latticeNamed(doc, name);
  return (card && readLattice(card)) ?? null;
});

const SEVERITY = { error: DiagnosticSeverity.Error, warning: DiagnosticSeverity.Warning, info: DiagnosticSeverity.Information, hint: DiagnosticSeverity.Hint };

const toDiagnostic = (td: TextDocument, p: Problem): Diagnostic => ({
  range: { start: td.positionAt(p.start), end: td.positionAt(p.end) },
  message: p.message,
  severity: SEVERITY[p.severity],
  ...(p.unused ? { tags: [DiagnosticTag.Unnecessary] } : {}),
  source: "serpent",
});

const publish = (td: TextDocument) => connection.sendDiagnostics({ uri: td.uri, diagnostics: problems(td).map((p) => toDiagnostic(td, p)) });
documents.onDidChangeContent(({ document }) => publish(document));
// A saved file may define names the other open files use.
documents.onDidSave(() => {
  documents.all().forEach(publish);
  if (unusedAsComment && canRefresh) void connection.languages.semanticTokens.refresh();
});

// The library is known only after the shell was asked where it is.
void libraries.ready.then(() => documents.all().forEach(publish));

documents.onDidClose(({ document }) => {
  cache.delete(document.uri);
  connection.sendDiagnostics({ uri: document.uri, diagnostics: [] }); // else the editor keeps showing them
});

documents.listen(connection);
connection.listen();
