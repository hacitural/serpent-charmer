// The large map of a lattice: a tab beside the input that follows its changes.
// The page is lattice/app.mts; the elements come from the server.

import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { getLang, L } from "../../../src/lang.ts";
import type { Lattice } from "../../../src/lattice.ts";
import { STYLE } from "./lattice/style.mts";

type Ask = (method: string, params: object) => Promise<unknown>;
interface Open { panel: vscode.WebviewPanel; send(): void; show(): void }
const maps = new Map<string, Open>();

// Shows the open maps again, in the language chosen now.
export const refreshLattices = () => maps.forEach((m) => m.show());

export function registerLattice(context: vscode.ExtensionContext, ask: Ask) {
  const open = (uri: string, name: string) => {
    const key = JSON.stringify([uri, name]), there = maps.get(key);
    if (there) return there.panel.reveal(undefined, true);
    const panel = vscode.window.createWebviewPanel("serpent.lattice", "", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "out")] });
    let turn = 0;
    const send = async () => {
      const mine = ++turn, lattice = await ask("serpent/lattice", { uri, name }) as Lattice | null | undefined;
      if (mine === turn && maps.has(key)) void panel.webview.postMessage({ lattice: lattice ?? null });
    };
    const show = () => {
      const nonce = randomBytes(16).toString("hex"), { webview } = panel;
      panel.title = `${L("Harita", "Map")}: ${name}`;
      webview.html = `<!DOCTYPE html><html lang="${getLang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">${STYLE}</style></head><body><script nonce="${nonce}" src="${webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "out", "lattice.js"))}"></script></body></html>`;
    };
    maps.set(key, { panel, send, show });
    const icon = (f: string) => vscode.Uri.joinPath(context.extensionUri, "icons", f);
    panel.iconPath = { light: icon("serpent-light.svg"), dark: icon("serpent.svg") };
    panel.webview.onDidReceiveMessage((m) => { if (m === "ready") void send(); }); // the page asks when it has loaded
    let timer: NodeJS.Timeout | undefined;
    const typing = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== vscode.Uri.parse(uri).toString()) return;
      clearTimeout(timer);
      timer = setTimeout(send, 250);
    });
    panel.onDidDispose(() => { clearTimeout(timer); typing.dispose(); maps.delete(key); });
    show();
  };

  context.subscriptions.push(vscode.commands.registerCommand("serpent.lattice", async (uri?: unknown, name?: unknown) => {
    if (typeof uri === "string" && typeof name === "string") return open(uri, name);
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.languageId !== "serpent") return;
    const here = editor.document.uri.toString();
    const at = await ask("serpent/latticeAt", { uri: here, position: { line: editor.selection.active.line, character: editor.selection.active.character } }) as { names: string[]; found?: { uri: string; name: string } } | undefined;
    if (at?.found) return open(at.found.uri, at.found.name);
    if (!at?.names.length) return void vscode.window.showInformationMessage(L("Bu dosyada lattice yok.", "There is no lattice in this file."));
    const pick = at.names.length === 1 ? at.names[0] : await vscode.window.showQuickPick(at.names, { placeHolder: L("Hangi lattice?", "Which lattice?") });
    if (pick !== undefined) open(here, pick);
  }));
}
