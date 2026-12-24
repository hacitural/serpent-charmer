// Run buttons: starts Serpent on the main input in a terminal.

import * as vscode from "vscode";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { availableParallelism, homedir, userInfo } from "node:os";
import { openResults } from "./results.mjs";
import { L } from "../../../src/lang.ts";
import { cygwinAbove } from "../../../src/cygwin.ts";
import { commandExists, findOnWindows, findSerpent, isLinuxProgram, looksLikeSerpent, type Found } from "./serpent-find.mjs";
import { launch, launchCygwin, plotFiles, readKeff, runArgs, type Mode } from "./serpent-run.mjs";

const shell = () => process.env.SHELL ?? userInfo().shell ?? undefined;
const setting = () => vscode.workspace.getConfiguration("serpent.run").get<string>("command", "serpent");
const windows = process.platform === "win32";
let works: { setting: string; found: Found } | undefined; // the command that was found to exist; not asked again at every run
let choosing = false;

// The command of the setting; when it cannot be found, the one the user chooses instead.
async function serpentCommand(dir: string): Promise<Found | undefined> {
  const command = setting();
  if (/[\\/]/.test(command) || works?.setting !== command) {
    const found = await look(command, dir);
    if (!found) {
      const path = await chooseSerpent(command);
      return path ? await look(path, dir) ?? { command: path } : undefined;
    }
    works = { setting: command, found };
  }
  return works!.found;
}
const look = async (command: string, dir: string): Promise<Found | undefined> =>
  windows ? findOnWindows(command, dir) : await commandExists(command, dir, process.platform, shell() || "/bin/sh") ? { command } : undefined;

// Searches this computer, asks which program to use and writes it in the user settings.
async function chooseSerpent(missing?: string): Promise<string | undefined> {
  if (choosing) return;
  choosing = true;
  try {
    works = undefined;
    const found = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, cancellable: true, title: missing ? L(`"${missing}" bulunamadı, Serpent bilgisayarda aranıyor...`, `"${missing}" was not found, looking for Serpent on this computer...`) : L("Serpent bilgisayarda aranıyor...", "Looking for Serpent on this computer...") },
      (_, token) => findSerpent(process.platform, shell() || "/bin/sh", () => token.isCancellationRequested));
    const browse = { label: L("$(folder-opened) Dosyayı kendim seçeyim...", "$(folder-opened) Choose the file myself..."), description: "", path: "" };
    const pick = await vscode.window.showQuickPick([...found.map((f) => ({ label: basename(f), description: `${windows && cygwinAbove(f) ? "Cygwin · " : ""}${f}`, path: f })), browse], {
      title: L("Hangi Serpent kullanılsın?", "Which Serpent should be used?"), ignoreFocusOut: true, matchOnDescription: true,
      placeHolder: found.length ? L("Seçimin ayarlara yazılır, bir daha sorulmaz", "Your choice is saved in the settings, you will not be asked again") : L("Serpent bulunamadı. Kuruluysa yerini göster", "Serpent was not found. If it is installed, show where it is"),
    });
    let path = pick?.path;
    if (pick === browse) {
      path = (await vscode.window.showOpenDialog({ title: L("Serpent programını seç", "Choose the Serpent program"), openLabel: L("Bunu kullan", "Use this") }))?.[0]?.fsPath;
      if (path && windows && await isLinuxProgram(path)) return void vscode.window.showErrorMessage(L("Bu dosya Linux için derlenmiş, Windows'ta çalışmaz. Windows için derlenmiş Serpent'i seç (adı .exe ile biter).", "This file was built for Linux and does not run on Windows. Choose a Serpent built for Windows (its name ends in .exe)."));
      if (path && !(await looksLikeSerpent(path)) && !(await confirm(L("Bu dosya Serpent'e benzemiyor. Yine de kullanılsın mı?", "This file does not look like Serpent. Use it anyway?"), path, L("Kullan", "Use")))) return;
    }
    if (!path) return;
    await vscode.workspace.getConfiguration("serpent.run").update("command", path, vscode.ConfigurationTarget.Global);
    return path;
  } finally { choosing = false; }
}

type MainInputs = (uri: string) => Promise<string[]>;

const title = (mode: Mode) => ({ run: L("hesap", "calculation"), plot: L("geometri çizimi", "geometry plot"), check: L("input kontrolü", "input check") })[mode];
let current: vscode.TaskExecution | "starting" | undefined;

export function registerRun(context: vscode.ExtensionContext, mainInputs: MainInputs) {
  const running = (e: typeof current) => {
    current = e;
    void vscode.commands.executeCommand("setContext", "serpent.running", !!e);
  };
  running(undefined);
  registerOmp(context);

  const run = (mode: Mode) => async (uri?: vscode.Uri) => {
    const file = uri ?? vscode.window.activeTextEditor?.document.uri;
    if (!file || file.scheme !== "file") return void vscode.window.showWarningMessage(L("Önce dosyayı kaydet, sonra çalıştır.", "Save the file first, then run it."));
    if (choosing) return;
    if (current) return void vscode.window.showWarningMessage(L("Serpent zaten çalışıyor. Önce durdur ya da bitmesini bekle.", "Serpent is already running. Stop it first or wait for it to finish."));
    if (!(await vscode.workspace.saveAll(false))) return;

    // A part file (include) is not an input by itself: run the file that includes it.
    const inputs = await mainInputs(file.toString());
    const main = inputs.length <= 1 ? inputs[0] ?? file.fsPath : await vscode.window.showQuickPick(
      inputs.map((p) => ({ label: basename(p), description: relative(dirname(file.fsPath), dirname(p)) || ".", path: p })),
      { placeHolder: L(`${basename(file.fsPath)} birden çok input'ta kullanılıyor. Hangisi çalışsın?`, `${basename(file.fsPath)} is used in several inputs. Which one should run?`) },
    ).then((p) => p?.path);
    if (!main) return;

    const dir = dirname(main);
    const errors = vscode.languages.getDiagnostics().filter(([u]) => inDir(u.fsPath, dir))
      .flatMap(([u, list]) => list.filter((d) => d.source === "serpent" && d.severity === vscode.DiagnosticSeverity.Error).map((d) => `${basename(u.fsPath)}:${d.range.start.line + 1} ${d.message}`));
    if (errors.length && !(await confirm(L(`Açık dosyalarda ${errors.length} hata var. Yine de çalışsın mı?`, `The open files have ${errors.length} error(s). Run anyway?`), errors.slice(0, 5).join("\n")))) return;
    if (mode === "run" && existsSync(`${main}_res.m`)
      && !(await confirm(L("Bu input'un eski sonucu var. Üzerine yazılsın mı?", "This input already has results. Overwrite them?"), L(`${basename(main)}_res.m ve diğer çıktılar yenileriyle değişir.`, `${basename(main)}_res.m and the other output files will be replaced.`)))) return;

    const serpent = await serpentCommand(dir);
    if (!serpent || current) return;
    const config = vscode.workspace.getConfiguration("serpent.run");
    const args = runArgs(basename(main), mode, config.get<number>("omp", 8), config.get<string[]>("args", []));
    // With no folder open, VS Code starts a terminal only in the home folder; the shell goes to the input itself.
    const noFolder = !vscode.workspace.workspaceFolders?.length;
    if (noFolder && windows && !serpent.cygwin) return void vscode.window.showWarningMessage(L("Çalıştırmak için önce input'un klasörünü aç (Dosya → Klasör Aç).", "To run it, first open the folder of the input (File → Open Folder)."));
    const cygwin = serpent.cygwin ? launchCygwin(serpent.cygwin, serpent.command, args, dir) : undefined;
    const [program, programArgs] = cygwin ? [cygwin.program, cygwin.args] : launch(serpent.command, args, process.platform, shell(), noFolder ? dir : undefined);
    const task = new vscode.Task({ type: "serpent", mode }, vscode.TaskScope.Workspace, `${basename(main)} (${title(mode)})`, "Serpent", new vscode.ProcessExecution(program, programArgs, { cwd: noFolder ? homedir() : dir, env: cygwin?.env }), []);
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, clear: true };
    const started = Date.now();

    let done = false;
    const finish = (code: number | undefined) => {
      if (done) return;
      done = true;
      listeners.forEach((l) => l.dispose());
      running(undefined);
      void report(main, mode, started, code, () => run(mode)(vscode.Uri.file(main)));
    };
    let execution: vscode.TaskExecution | undefined;
    const listeners = [
      vscode.tasks.onDidEndTaskProcess((e) => { if (e.execution === execution) finish(e.exitCode); }),
      // Also when the process could not be started at all.
      vscode.tasks.onDidEndTask((e) => { if (e.execution === execution) setTimeout(() => finish(undefined), 300); }),
    ];
    running("starting"); // the buttons change at once, even when the terminal is slow to open
    try {
      execution = await vscode.tasks.executeTask(task);
      if (!done) running(execution);
    } catch (e) {
      listeners.forEach((l) => l.dispose());
      running(undefined);
      void vscode.window.showErrorMessage(`${L("Serpent başlatılamadı", "Serpent could not be started")}: ${(e as Error).message}`);
    }
  };

  context.subscriptions.push(
    // VS Code looks for the provider of a task type before it runs one.
    vscode.tasks.registerTaskProvider("serpent", { provideTasks: () => [], resolveTask: () => undefined }),
    vscode.commands.registerCommand("serpent.run", run("run")),
    vscode.commands.registerCommand("serpent.plot", run("plot")),
    vscode.commands.registerCommand("serpent.check", run("check")),
    vscode.commands.registerCommand("serpent.find", async () => {
      const path = await chooseSerpent();
      if (path) void vscode.window.showInformationMessage(L(`Artık bu kullanılacak: ${path}`, `This will be used from now on: ${path}`));
    }),
    vscode.commands.registerCommand("serpent.stop", () => { if (current && current !== "starting") current.terminate(); }),
  );
}

// Writes the status bar again, e.g. in another language.
export let refreshOmp = () => {};

// The thread count: a button next to the run button, and the value in the status bar.
function registerOmp(context: vscode.ExtensionContext) {
  const value = () => vscode.workspace.getConfiguration("serpent.run").get<number>("omp", 8);
  const status = vscode.window.createStatusBarItem("serpent.omp", vscode.StatusBarAlignment.Right, 100);
  status.name = "Serpent omp";
  status.command = "serpent.omp";
  const tooltip = () => L("Serpent thread sayısı (-omp). Değiştirmek için tıkla.", "Serpent thread count (-omp). Click to change.");
  status.tooltip = tooltip();
  const refresh = () => {
    status.text = `omp ${value() || L("yok", "none")}`;
    if (vscode.window.activeTextEditor?.document.languageId === "serpent") status.show(); else status.hide();
  };
  const choose = async () => {
    const cores = availableParallelism(), now = value();
    const typed = await vscode.window.showInputBox({
      title: L("Serpent thread sayısı (-omp)", "Serpent thread count (-omp)"),
      prompt: L(`Bilgisayarda ${cores} thread var.`, `This computer has ${cores} threads.`),
      value: String(now),
      validateInput: (t) => {
        if (!/^[1-9]\d{0,3}$/.test(t.trim())) return L("1 ya da daha büyük bir tam sayı yaz.", "Write an integer of 1 or more.");
        if (Number(t) > cores) return { message: L(`Bilgisayarda ${cores} thread var; fazlası hesabı hızlandırmaz.`, `This computer has ${cores} threads; more will not speed up the calculation.`), severity: vscode.InputBoxValidationSeverity.Warning };
      },
    });
    const n = Number(typed);
    if (!typed || n === now) return;
    const config = vscode.workspace.getConfiguration("serpent.run");
    const inWorkspace = config.inspect("omp")?.workspaceValue !== undefined;
    await config.update("omp", n, inWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
  };
  refreshOmp = () => { status.tooltip = tooltip(); refresh(); };
  refresh();
  context.subscriptions.push(status, vscode.commands.registerCommand("serpent.omp", choose),
    vscode.window.onDidChangeActiveTextEditor(refresh), vscode.workspace.onDidCloseTextDocument(refresh), vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("serpent.run.omp")) refresh(); }));
}

const inDir = (path: string, dir: string) => path.startsWith(dir + "/") || path.startsWith(dir + "\\");
const confirm = async (message: string, detail: string, yes = L("Çalıştır", "Run")) => (await vscode.window.showWarningMessage(message, { modal: true, detail }, yes)) === yes;

async function report(main: string, mode: Mode, started: number, code: number | undefined, again: () => Promise<unknown>) {
  if (code === undefined) return; // stopped, or never started: the terminal says why
  // The shell's own codes: the program is missing (127, also a missing library) or cannot be run (126).
  if (code === 127 || code === 126) {
    const other = L("Başka Serpent seç", "Choose another Serpent");
    const pick = await vscode.window.showErrorMessage(L("Serpent başlatılamadı. Nedeni terminalde yazar.", "Serpent could not be started. The terminal says why."), other);
    if (pick === other && await chooseSerpent()) await again();
    return;
  }
  const dir = dirname(main);
  const isNew = (f: string) => statSync(join(dir, f)).mtimeMs >= started - 1000;
  const plots = mode === "plot" ? plotFiles(readdirSync(dir), basename(main)).filter(isNew) : [];
  // Serpent ends with 255 after -plot also when all went well: the plots tell.
  if (code !== 0 && !plots.length) return void vscode.window.showErrorMessage(L(`Serpent hata ile bitti (${basename(main)}). Nedeni terminalin son satırlarında.`, `Serpent ended with an error (${basename(main)}). The last lines of the terminal say why.`));
  if (mode === "plot") {
    if (!plots.length) return void vscode.window.showWarningMessage(L("Çizim çıkmadı. Input'ta plot card'ı var mı?", "No plot was made. Does the input have a plot card?"));
    for (const f of plots.slice(0, 6)) await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(join(dir, f)), { viewColumn: vscode.ViewColumn.Beside, preview: false, preserveFocus: true });
    return;
  }
  if (mode === "check") return void vscode.window.showInformationMessage(`${basename(main)}: ${L("Serpent input'u hatasız okudu.", "Serpent read the input without errors.")}`);
  const res = `${basename(main)}_res.m`;
  const keff = existsSync(join(dir, res)) && isNew(res) ? readKeff(readFileSync(join(dir, res), "utf8")) : undefined;
  const choice = await vscode.window.showInformationMessage(`${basename(main)} ${L("bitti", "finished")}.${keff ? ` keff = ${keff}` : ""}`, ...(keff ? [L("Sonuçları incele", "Inspect results"), L("Dosyayı aç", "Open file")] : []));
  if (choice === L("Sonuçları incele", "Inspect results")) await openResults([vscode.Uri.file(main)]);
  else if (choice) await vscode.window.showTextDocument(vscode.Uri.file(join(dir, res)));
}
