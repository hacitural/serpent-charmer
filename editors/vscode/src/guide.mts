// Help for the user: the guide page, the list of shortcuts, the first-steps tour,
// an example input, and one welcome message. The page itself is in guide/.

import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { example } from "./guide/example.mts";
import { getLang, L } from "../../../src/lang.ts";
import { LINKS } from "./guide/page.mts";
import { macKey, shortcutList, type Shortcut } from "./guide/shortcuts.mts";

const TYPE = "serpent.guide", WELCOMED = "guide.welcomed";

const title = () => L("Serpent Charmer Kılavuzu", "Serpent Charmer Guide");
// Shows an open guide again, in the language chosen now.
export let refreshGuide = () => {};

export function registerGuide(context: vscode.ExtensionContext) {
  const id = context.extension.id;
  const known = () => context.globalState.update(WELCOMED, true);
  let panel: vscode.WebviewPanel | undefined;

  refreshGuide = () => { if (panel) { panel.title = title(); show(panel); } };
  const show = (p: vscode.WebviewPanel) => {
    panel = p;
    p.onDidDispose(() => { if (panel === p) panel = undefined; });
    const out = vscode.Uri.joinPath(context.extensionUri, "out"), nonce = randomBytes(16).toString("hex");
    const icon = (f: string) => vscode.Uri.joinPath(context.extensionUri, "icons", f), src = (f: string) => p.webview.asWebviewUri(vscode.Uri.joinPath(out, f));
    p.iconPath = { light: icon("serpent-light.svg"), dark: icon("serpent.svg") };
    p.webview.options = { enableScripts: true, enableCommandUris: LINKS, localResourceRoots: [out] };
    p.webview.html = `<!DOCTYPE html><html lang="${getLang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${p.webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${src("guide.css")}"><title>${L("Serpent Charmer kılavuzu", "Serpent Charmer guide")}</title></head><body>${readFileSync(vscode.Uri.joinPath(out, `guide-${getLang()}.html`).fsPath, "utf8")}<script nonce="${nonce}" src="${src("guide.js")}"></script></body></html>`;
  };
  const guide = () => {
    void known();
    if (panel) return panel.reveal();
    show(vscode.window.createWebviewPanel(TYPE, title(), vscode.ViewColumn.Active, { enableFindWidget: true }));
  };
  const walkthrough = () => { void known(); return vscode.commands.executeCommand("workbench.action.openWalkthrough", `${id}#basla`, false); };

  context.subscriptions.push(
    vscode.commands.registerCommand("serpent.guide", guide),
    vscode.commands.registerCommand("serpent.walkthrough", walkthrough),
    vscode.commands.registerCommand("serpent.shortcuts", shortcuts),
    // Writing the setting is enough: everything that shows text follows it.
    vscode.commands.registerCommand("serpent.switchLanguage", () => {
      const config = vscode.workspace.getConfiguration("serpent");
      const inWorkspace = config.inspect("language")?.workspaceValue !== undefined;
      return config.update("language", getLang() === "tr" ? "en" : "tr", inWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
    }),
    vscode.commands.registerCommand("serpent.settings", () => vscode.commands.executeCommand("workbench.action.openSettings", `@ext:${id}`)),
    vscode.commands.registerCommand("serpent.example", async () => vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: "serpent", content: example() }))),
    vscode.window.registerWebviewPanelSerializer(TYPE, { async deserializeWebviewPanel(p: vscode.WebviewPanel) { show(p); } }),
  );

  // Once, with the first Serpent file.
  const welcome = async () => {
    if (context.globalState.get(WELCOMED) || vscode.window.activeTextEditor?.document.languageId !== "serpent") return;
    await known();
    const pick = await vscode.window.showInformationMessage(L("Serpent Charmer hazır. Neler yapabildiğine bakmak ister misin?", "Serpent Charmer is ready. Would you like to see what it can do?"), L("Kılavuzu aç", "Open guide"), L("Kısayollar", "Shortcuts"));
    if (pick) await vscode.commands.executeCommand(pick === L("Kısayollar", "Shortcuts") ? "serpent.shortcuts" : "serpent.guide");
  };
  void welcome();
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(welcome));
}

type Item = vscode.QuickPickItem & { shortcut?: Shortcut };

function shortcuts() {
  const mac = process.platform === "darwin";
  const pick = vscode.window.createQuickPick<Item>();
  const change: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon("gear"), tooltip: L("Kısayolları değiştir", "Change shortcuts") };
  const book: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon("book"), tooltip: L("Kılavuzu aç", "Open guide") };
  pick.title = L("Serpent Charmer kısayolları", "Serpent Charmer shortcuts");
  pick.placeholder = L("Ara ya da birini seçip çalıştır", "Search, or choose one to run it");
  pick.matchOnDescription = pick.matchOnDetail = true;
  pick.buttons = [book, change];
  pick.items = shortcutList().flatMap((g): Item[] => [
    { label: g.group, kind: vscode.QuickPickItemKind.Separator },
    ...g.items.map((s) => ({ label: s.title, description: mac ? macKey(s) : s.key, detail: s.about, shortcut: s })),
  ]);
  pick.onDidTriggerButton((b) => {
    pick.hide();
    void (b === book ? vscode.commands.executeCommand("serpent.guide") : vscode.commands.executeCommand("workbench.action.openGlobalKeybindings", "Serpent Charmer"));
  });
  pick.onDidAccept(async () => {
    const s = pick.selectedItems[0]?.shortcut;
    if (!s) return;
    pick.hide();
    if (!s.command) return void vscode.window.showInformationMessage(`${s.title}: ${L("sonuç sayfasında çalışır", "works on the results page")}.`);
    if (!s.anywhere && vscode.window.activeTextEditor?.document.languageId !== "serpent") return void vscode.window.showInformationMessage(`${s.title}: ${L("önce bir Serpent dosyası aç", "open a Serpent file first")}.`);
    // Editor commands act on the editor that has the focus.
    if (!s.anywhere) await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
    await vscode.commands.executeCommand(s.command);
  });
  pick.onDidHide(() => pick.dispose());
  pick.show();
}
