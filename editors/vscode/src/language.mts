// One key to read the open file as Serpent, for inputs named .txt, .inp or with no
// extension. Pressed again, the file goes back to the language it had before.

import * as vscode from "vscode";
import { L } from "../../../src/lang.ts";

export function registerLanguage(context: vscode.ExtensionContext) {
  const before = new Map<string, string>();
  context.subscriptions.push(vscode.commands.registerCommand("serpent.setLanguage", async () => {
    const doc = vscode.window.activeTextEditor?.document;
    if (!doc) return void vscode.window.showInformationMessage(L("Önce Serpent olarak açılacak dosyayı aç.", "First open the file you want to read as Serpent."));
    const key = doc.uri.toString(), on = doc.languageId !== "serpent";
    if (on) before.set(key, doc.languageId);
    await vscode.languages.setTextDocumentLanguage(doc, on ? "serpent" : before.get(key) ?? "plaintext");
    vscode.window.setStatusBarMessage(on ? L("Dosya Serpent olarak açıldı", "File opened as Serpent") : L("Dosya Serpent olmaktan çıktı", "File is no longer read as Serpent"), 3000);
  }));
}
