// Moves between the <...> places a template leaves:
// Alt+→ next, Alt+← previous.

import * as vscode from "vscode";

// Every <...> outside comments, as offsets, in document order.
function placeholders(doc: vscode.TextDocument): [number, number][] {
  const found: [number, number][] = [];
  for (let line = 0; line < doc.lineCount; line++) {
    const text = doc.lineAt(line).text.replace(/%.*$/, "");
    const base = doc.offsetAt(new vscode.Position(line, 0));
    for (const m of text.matchAll(/<[^<>"%]+>/g)) found.push([base + m.index, base + m.index + m[0].length]);
  }
  return found;
}

function move(forward: boolean) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const doc = editor.document, all = placeholders(doc);
  if (!all.length) return;
  const sel = editor.selection, c = doc.offsetAt(sel.active);
  const p = forward
    // Cursor touching an unselected placeholder: take that one first.
    ? all.find(([from, to]) => (sel.isEmpty ? to >= c : from >= c)) ?? all[0]
    : all.findLast(([, to]) => to < c) ?? all.at(-1)!;
  // Selected with the cursor at its end: typing replaces it.
  editor.selection = new vscode.Selection(doc.positionAt(p[0]), doc.positionAt(p[1]));
  editor.revealRange(editor.selection);
}

export function registerPlaceholders(context: vscode.ExtensionContext) {
  // The keys are taken only while there is a <...> to go to; otherwise they keep what
  // VS Code does with them (Alt+← goes back on Windows).
  let had: boolean | undefined;
  const look = () => {
    const doc = vscode.window.activeTextEditor?.document;
    const has = doc?.languageId === "serpent" && placeholders(doc).length > 0;
    if (has !== had) void vscode.commands.executeCommand("setContext", "serpent.hasPlaceholders", had = has);
  };
  look();
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(look),
    vscode.workspace.onDidOpenTextDocument(look), // also when its language changes
    vscode.workspace.onDidChangeTextDocument((e) => { if (e.document === vscode.window.activeTextEditor?.document) look(); }),
    vscode.commands.registerCommand("serpent.nextPlaceholder", () => move(true)),
    vscode.commands.registerCommand("serpent.previousPlaceholder", () => move(false)),
  );
}
