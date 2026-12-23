// VS Code client: starts the bundled Serpent language server.

import * as vscode from "vscode";
import { LanguageClient, TransportKind, type LanguageClientOptions, type ServerOptions } from "vscode-languageclient/node";
import { getLang, setLang } from "../../../src/lang.ts";
import { refreshOmp, registerRun } from "./run.mjs";
import { registerPlaceholders } from "./placeholder.mjs";
import { registerResults } from "./results.mjs";
import { refreshGuide, registerGuide } from "./guide.mjs";
import { refreshLattices, registerLattice } from "./lattice.mjs";
import { registerLanguage } from "./language.mjs";

// "auto": Turkish when VS Code itself is Turkish, English otherwise.
function readLanguage() {
  const chosen = vscode.workspace.getConfiguration("serpent").get<string>("language", "auto");
  setLang((chosen === "auto" ? vscode.env.language.startsWith("tr") : chosen === "tr") ? "tr" : "en");
}

let client: LanguageClient | undefined;

function start(context: vscode.ExtensionContext) {
  const module = context.asAbsolutePath("out/server.js");
  const serverOptions: ServerOptions = {
    run: { module, transport: TransportKind.ipc },
    debug: { module, transport: TransportKind.ipc },
  };
  const config = vscode.workspace.getConfiguration("serpent");
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ language: "serpent" }],
    // The hover may run only this command, the link that enlarges a lattice map.
    markdown: { isTrusted: { enabledCommands: ["serpent.lattice"] } },
    initializationOptions: {
      serpentVersion: config.get<string>("version", "2.1.30"),
      inlayHints: config.get<boolean>("inlayHints", true),
      snippets: "tabstop",
      latticeImage: true,
      latticeLink: true,
      language: getLang(),
    },
  };
  client = new LanguageClient("serpent", "Serpent Charmer", serverOptions, clientOptions);
  return client.start();
}

export async function activate(context: vscode.ExtensionContext) {
  readLanguage();
  registerGuide(context);
  registerLanguage(context);
  registerPlaceholders(context);
  registerResults(context, async (uri) => {
    try { return (await client?.sendRequest<string[]>("serpent/mainInputs", { uri })) ?? []; } catch { return []; }
  });
  registerLattice(context, async (method, params) => { try { return await client?.sendRequest(method, params); } catch { return undefined; } });
  // Before the server starts, so the buttons work even if it cannot.
  registerRun(context, async (uri) => {
    try { return (await client?.sendRequest<string[]>("serpent/mainInputs", { uri })) ?? []; } catch { return []; }
  });
  await start(context);
  // Settings are read when the server starts; restart it when they change.
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (!["serpent.version", "serpent.inlayHints", "serpent.language"].some((s) => e.affectsConfiguration(s))) return;
      if (e.affectsConfiguration("serpent.language")) { readLanguage(); refreshGuide(); refreshOmp(); }
      await client?.stop();
      await start(context);
      refreshLattices();
    }),
  );
}

export function deactivate() {
  return client?.stop();
}
