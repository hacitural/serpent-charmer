// Results page: finds the output files, hands them to the page as text and
// tells it when Serpent writes them again. The page itself is in results/.

import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { findRuns, runOf, type FoundRun } from "./results/find.mts";
import { getLang, L } from "../../../src/lang.ts";
import { BODY } from "./results/page.mts";

const TYPE = "serpent.results", VIEWS = "results.views", LOOK = "results.look";
let context: vscode.ExtensionContext;
let mainInputs: (uri: string) => Promise<string[]> = async () => [];

export function registerResults(ctx: vscode.ExtensionContext, inputs: typeof mainInputs) {
  context = ctx;
  mainInputs = inputs;
  ctx.subscriptions.push(
    // From the explorer: the file clicked and everything selected with it.
    vscode.commands.registerCommand(TYPE, (uri?: vscode.Uri, all?: vscode.Uri[]) => {
      const active = vscode.window.activeTextEditor?.document.uri;
      const uris = Array.isArray(all) && all.length ? all : uri ? [uri] : active ? [active] : [];
      return openResults(uris.filter((u) => u.scheme === "file"));
    }),
    // Pages left open come back after VS Code restarts.
    vscode.window.registerWebviewPanelSerializer(TYPE, {
      async deserializeWebviewPanel(panel: vscode.WebviewPanel, state: { ids?: string[] } | undefined) { show(panel, findRuns(state?.ids ?? []).runs); },
    }),
  );
}

export async function openResults(uris: vscode.Uri[]) {
  let { runs, cut } = findRuns(uris.map((u) => u.fsPath));
  // A part file has no results of its own: use the input that includes it.
  if (!runs.length && uris.length === 1) ({ runs, cut } = findRuns(await mainInputs(uris[0].toString())));
  if (!uris.length) { // from the palette or the guide, with no file in front
    if (!(runs = await choose()).length) return;
  } else if (!runs.length) {
    const pick = await vscode.window.showWarningMessage(L("Burada Serpent sonucu (_res.m, _dep.m, _his0.m, _det0.m) bulunamadı.", "No Serpent results (_res.m, _dep.m, _his0.m, _det0.m) were found here."), L("Klasör ya da dosya seç", "Choose a folder"));
    if (!pick || !(runs = await choose()).length) return;
  }
  const title = runs.length === 1 ? runs[0].name : `${runs.length} ${L("koşu", "runs")}`;
  const panel = vscode.window.createWebviewPanel(TYPE, `${L("Sonuç", "Results")}: ${title}`, vscode.ViewColumn.Active, { retainContextWhenHidden: true });
  show(panel, runs);
  if (cut) void vscode.window.showInformationMessage(L(`Çok fazla koşu var; ilk ${runs.length} tanesi açıldı. Daha dar bir klasör seçebilirsin.`, `There are too many runs; the first ${runs.length} were opened. You can choose a narrower folder.`));
}

async function choose(from?: string): Promise<FoundRun[]> {
  // Linux dialogs pick either files or folders; a folder covers both.
  const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: true, openLabel: L("Koşuları ekle", "Add runs"), title: L("Sonuçların olduğu klasör", "Folder with the results"), defaultUri: from ? vscode.Uri.file(from) : undefined });
  return picked ? findRuns(picked.map((u) => u.fsPath)).runs : [];
}

function show(panel: vscode.WebviewPanel, runs: FoundRun[]) {
  const { webview } = panel, out = vscode.Uri.joinPath(context.extensionUri, "out"), nonce = randomBytes(16).toString("hex");
  const allowed = new Set<string>(), watched = new Map<string, vscode.Disposable>(), changed = new Set<string>();
  let timer: NodeJS.Timeout | undefined, closed = false;
  const send = (m: object) => { if (!closed) void webview.postMessage(m); };
  const files = (r: FoundRun) => [r.files.res, r.files.dep, ...r.files.his, ...r.files.det].filter((f): f is string => !!f);

  const watch = (folder: string) => {
    if (watched.has(folder)) return;
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(folder), "*_{res,dep,his*,det*}.m"));
    // Serpent rewrites its files while it runs: wait until it pauses.
    const touch = (u: vscode.Uri) => {
      changed.add(u.fsPath);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const paths = [...changed];
        changed.clear();
        const ids = new Set(runs.map((r) => r.id)), fresh = paths.filter((p) => !allowed.has(p) && ids.has(runOf(p)));
        if (fresh.length) { const now = findRuns(fresh).runs; publish(runs.map((r) => now.find((n) => n.id === r.id) ?? r)); }
        const known = paths.filter((p) => allowed.has(p) && !fresh.includes(p));
        if (known.length) send({ type: "changed", paths: known });
      }, 1000);
    };
    w.onDidChange(touch);
    w.onDidCreate(touch);
    watched.set(folder, w);
  };
  const publish = (list: FoundRun[]) => {
    runs = list;
    for (const r of runs) { files(r).forEach((f) => allowed.add(f)); watch(r.folder); }
    send({ type: "runs", runs, views: context.globalState.get(VIEWS, []), look: context.globalState.get(LOOK, {}) });
  };

  webview.onDidReceiveMessage(async (m) => {
    if (m.type === "ready") publish(runs);
    else if (m.type === "read" && allowed.has(m.path)) {
      try { send({ type: "text", path: m.path, text: await readFile(m.path, "utf8") }); } catch (e) { send({ type: "text", path: m.path }); send({ type: "note", text: `${L("Okunamadı", "Could not be read")}: ${(e as Error).message}` }); }
    } else if (m.type === "add") {
      const more = await choose(runs[0] && dirname(runs[0].folder)), have = new Set(m.ids as string[]);
      // Runs taken off the list in the page stay off.
      const kept = runs.filter((r) => have.has(r.id));
      if (more.length) publish([...kept, ...more.filter((r) => !have.has(r.id))]);
    } else if (m.type === "removed") runs = runs.filter((r) => r.id !== m.id);
    else if (m.type === "views") await context.globalState.update(VIEWS, m.views);
    else if (m.type === "look") await context.globalState.update(LOOK, m.look);
    else if (m.type === "save") {
      const to = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(join(runs[0]?.folder ?? "", m.name)) });
      if (!to) return;
      try { await vscode.workspace.fs.writeFile(to, Buffer.from(m.data, m.base64 ? "base64" : "utf8")); send({ type: "note", text: `${L("Kaydedildi", "Saved")}: ${to.fsPath}` }); } catch (e) { void vscode.window.showErrorMessage(`${L("Kaydedilemedi", "Could not be saved")}: ${(e as Error).message}`); }
    }
  });
  panel.onDidDispose(() => { closed = true; clearTimeout(timer); watched.forEach((w) => w.dispose()); });
  const icon = (f: string) => vscode.Uri.joinPath(context.extensionUri, "icons", f);
  panel.iconPath = { light: icon("serpent-light.svg"), dark: icon("serpent.svg") };
  webview.options = { enableScripts: true, localResourceRoots: [out] };
  const src = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(out, f));
  webview.html = `<!DOCTYPE html><html lang="${getLang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${src("results.css")}"><title>${L("Serpent sonuçları", "Serpent results")}</title></head><body>${BODY}<script nonce="${nonce}" src="${src("results.js")}"></script></body></html>`;
}
