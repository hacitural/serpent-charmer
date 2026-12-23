// The results page: runs on the left, controls and stacked charts on the right.
// Runs in the webview; files come from the host as text (../results.mts).

import { DARK, LIGHT, LOOK, draw, toPx, toValue, type Drawn, type DrawPanel, type Look, type Mark, type Spec } from "./chart.mts";
import { at, crossings, fit, format, peak, rho, transform, withError, type Fit, type Pt, type Transform } from "./math.mts";
import { activeStart, axisLabel, catalogue, DIM_NAMES, domainOf as domainIn, fits, load, nameRuns, presets, quantity as quantityIn, RUN, SCAN, series, summed, type Fix, type Issue, type Line, type Panel, type Preset, type Quantity, type Run, type RunInfo, type Series, type View } from "./model.mts";
import { drawMap, groups, joined, layouts, mapOf, others, PLANE_NAMES, planes, relative, shown as cellValue, widest, type DetMap, type DrawnMap, type Layout, type MapCell, type Plane, type Show } from "./map.mts";
import { DET_DIMS, type Det, type DetDim } from "./parse.mts";
import { L } from "../../../../src/lang.ts";

interface Info extends RunInfo { sizes: Record<string, number> }
interface Kept { label: string; param?: number; visible: boolean }
interface State { ids: string[]; view?: View; paramName: string; kept: Record<string, Kept>; tab: Tab; map?: MapView }
type Tab = "chart" | "map" | "summary" | "table";
// What the map shows; what is left out is chosen by itself (the widest detector, the first run).
// det: a detector, or "pins:" / "asm:" and the first detector of a group drawn together.
interface MapView { det?: string; back?: string; run?: string; step: number; plane?: Plane; pick: Partial<Record<DetDim, number>>; show: Show; layout?: number }
declare function acquireVsCodeApi(): { postMessage(m: unknown): void; getState(): State | undefined; setState(s: State): void };
const host = acquireVsCodeApi();

let runs: Run[] = [];
const sizes: Record<string, number> = {};
let list: Quantity[] = [], byId = new Map<string, Quantity>();
let view: View | undefined, paramName = RUN, tab: Tab = "chart", tool: "zoom" | "x" | "y" = "zoom";
let lineList: "x" | "y" | undefined; // whose lines are listed under the buttons; tool says what a click on the chart does
let saved: { name: string; view: View }[] = [], waiting = new Set<string>();
let mapView: MapView = { step: -1, pick: {}, show: "rel" };
let look: Look = { ...LOOK }; // kept by the host for every results page
let drawn: Drawn | undefined, shown: Series[][] = [], issues: Issue[][] = [];
const domainOf = (v: View) => domainIn(v, runs);
const quantity = (m: Map<string, Quantity>, id: string): Quantity => (id === "run" ? { id, label: paramName, group: "" } : quantityIn(m, id));
// A detector shown as the sum of its bins says so.
const sumNote = (id: string) => (view && summed(view, id, runs) ? L(", bin'lerin toplamı", ", sum of its bins") : "");
const slots = new Map<string, number>();

// ---------- small DOM helpers ----------

type Child = Node | string | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === "value" || k === "checked") (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c) e.append(c);
  return e;
}
const $ = (id: string) => document.getElementById(id)!;
const button = (text: string, title: string, onclick: () => void, on?: boolean) => h("button", { title, onclick, class: on ? "on" : undefined, "aria-pressed": on === undefined ? undefined : String(on) }, text);
const select = (title: string, value: string, options: [string, string, boolean?][], change: (v: string) => void) => {
  const s = h("select", { title, "aria-label": title, onchange: () => change(s.value) }, ...options.map(([v, t, off]) => h("option", { value: v, disabled: off }, t)));
  s.value = value;
  return s;
};
const number = (s: string) => { const v = Number(s.trim().replace(",", ".").replace("−", "-")); return s.trim() && Number.isFinite(v) ? v : undefined; };
const say = (text: string) => { $("note").textContent = text; };

// ---------- colours ----------

// A colour belongs to what a line is (a run, or a quantity) and stays with it
// while other lines come and go.
function assignColours(): void {
  const now = new Set(shown.flatMap((list, i) => list.map((s) => entity(s, view!.panels[i]))));
  for (const k of [...slots.keys()]) if (!now.has(k)) slots.delete(k);
  for (const k of now) if (!slots.has(k)) { let n = 0; while ([...slots.values()].includes(n)) n++; slots.set(k, n); }
}
const entity = (s: Series, p: Panel) => (!s.run ? s.y : p.ys.length === 1 ? s.run.id : runs.filter((r) => r.visible).length === 1 ? s.y : s.key);
const labelOf = (s: Series, p: Panel) => { const q = quantity(byId, s.y).label; return !s.run ? q : p.ys.length === 1 ? s.run.label : runs.filter((r) => r.visible).length === 1 ? q : `${s.run.label} · ${q}`; };

const TRANSFORMS: [Transform, string, string][] = [
  ["value", L("Değer", "Value"), ""], ["rho", L("Reaktivite ρ (pcm)", "Reactivity ρ (pcm)"), "pcm"], ["drho", L("Δρ, referansa göre (pcm)", "Δρ from the reference (pcm)"), "pcm"], ["diff", L("Fark, referansa göre", "Difference from the reference"), ""], ["pct", L("Fark %, referansa göre", "Difference %, from the reference"), "%"], ["max", L("En büyüğü 1", "Maximum = 1"), "1"], ["leth", L("Letarji başına", "Per unit lethargy"), ""], ["cm", L("cm başına", "Per cm"), ""],
];
const unitOf = (p: Panel) => TRANSFORMS.find(([t]) => t === p.transform)![2] || (p.ys.length ? quantity(byId, p.ys[0]).unit ?? "" : "");
const xUnit = () => /\(([^()]*)\)$/.exec(axisLabel(view!.x, byId, paramName))?.[1] ?? "";
function titleOf(p: Panel): string {
  const names = p.ys.map((y) => quantity(byId, y).label + sumNote(y)), base = names.length > 2 ? L(`${names.length} büyüklük`, `${names.length} quantities`) : names.join(", ");
  const ref = runs.find((r) => r.id === view!.reference)?.label;
  const how = { value: "", rho: L(", reaktivite", ", reactivity"), drho: L(`, ${ref ?? L("referans", "reference")} koşusuna göre Δρ`, `, Δρ from ${ref ?? "the reference"}`), diff: L(`, ${ref ?? L("referans", "reference")} koşusundan fark`, `, difference from ${ref ?? "the reference"}`), pct: L(`, ${ref ?? L("referans", "reference")} koşusundan fark`, `, difference from ${ref ?? "the reference"}`), max: L(", en büyüğü 1", ", maximum = 1"), leth: L(", letarji başına", ", per unit lethargy"), cm: L(", cm başına", ", per cm") }[p.transform];
  const u = p.transform === "max" ? "" : unitOf(p);
  return `${base}${how}${u ? ` (${u})` : ""}`;
}

// ---------- files ----------

function setRuns(infos: Info[], state?: State): void {
  const old = new Map(runs.map((r) => [r.id, r]));
  const names = nameRuns(infos);
  const usedNames = !old.size;
  runs = infos.map((r, i): Run => {
    const k = state?.kept[r.id], o = old.get(r.id);
    const auto = { label: names.labels[i], param: names.params[i] };
    // What the user typed stays when more runs arrive; automatic names are made again.
    const typed = o && o.label !== o.auto.label ? o.label : undefined, value = o && o.param !== o.auto.param ? o.param : auto.param;
    return { ...r, auto, label: k?.label ?? typed ?? auto.label, param: k ? k.param : value, visible: k?.visible ?? o?.visible ?? true, res: o?.res, dep: o?.dep, his: o?.his ?? new Map(), det: o?.det ?? new Map() };
  });
  paramName = state?.paramName ?? (usedNames || paramName === RUN ? names.paramName : paramName);
  if (state?.view) view = state.view;
  if (state?.map) mapView = state.map;
  for (const r of infos) Object.assign(sizes, r.sizes);
  const main = runs.flatMap((r) => [r.files.res, r.files.dep, ...r.files.his]).filter((f): f is string => !!f);
  const det = runs.flatMap((r) => r.files.det), detSize = det.reduce((a, f) => a + (sizes[f] ?? 0), 0);
  read(main);
  if (detSize < 25e6 || usesDet()) read(det);
  else say(L(`Detector dosyaları büyük (${Math.round(detSize / 1e6)} MB), okunmadı. X ekseninde bir detector ekseni seçince okunur.`, `The detector files are large (${Math.round(detSize / 1e6)} MB) and were not read. They are read when you choose a detector axis for X.`));
  render();
}
const usesDet = () => tab === "map" || !!view && [view.x, ...view.panels.flatMap((p) => p.ys)].some((id) => /^(bin:|det\|)/.test(id));
const readDet = () => { if (usesDet()) read(runs.flatMap((r) => r.files.det)); };
const loaded = (r: Run, f: string) => f === r.files.res ? !!r.res : f === r.files.dep ? !!r.dep : (r.files.his.includes(f) ? r.his : r.det).has(Number(/(\d+)\.m$/.exec(f)?.[1]));
function read(files: string[], again = false): void {
  for (const f of files) {
    const r = runs.find((x) => [x.files.res, x.files.dep, ...x.files.his, ...x.files.det].includes(f));
    if (!r || waiting.has(f) || (!again && loaded(r, f))) continue;
    waiting.add(f);
    host.postMessage({ type: "read", path: f });
  }
}
function arrived(path: string, text: string | undefined): void {
  waiting.delete(path);
  const run = runs.find((r) => [r.files.res, r.files.dep, ...r.files.his, ...r.files.det].includes(path));
  if (run && text !== undefined) try { load(run, path, text); } catch (e) { say(`${path} ${L("okunamadı", "could not be read")}: ${(e as Error).message}`); }
  if (waiting.size) { $("busy").textContent = L(`${waiting.size} dosya okunuyor…`, `Reading ${waiting.size} files…`); return; }
  $("busy").textContent = "";
  list = catalogue(runs);
  byId = new Map(list.map((q) => [q.id, q]));
  if (!view) view = firstView();
  render();
}
function firstView(): View | undefined {
  const all = presets(runs, byId), single = runs.every((r) => (r.res?.steps.length ?? 0) <= 1);
  const chosen = (single && all.find((p) => p.name === SCAN)) || all[0];
  return chosen && structuredClone(chosen.view);
}
function keep(): void {
  host.setState({ ids: runs.map((r) => r.id), view, paramName, tab, map: mapView, kept: Object.fromEntries(runs.map((r) => [r.id, { label: r.label, param: r.param, visible: r.visible }])) });
}

// ---------- choosing a quantity ----------

// Only one box is open at a time: a menu (details) or the picker. A click or the
// focus going elsewhere, or Escape, closes it.
let closePicker = () => {}, pickerBox: HTMLElement | undefined, pickerFor: HTMLElement | undefined;
const openMenu = () => document.querySelector<HTMLDetailsElement>("details.menu[open]");
function closeOutside(target: Node): boolean {
  const menu = openMenu();
  let closed = false;
  if (menu && !menu.contains(target)) { menu.open = false; closed = true; }
  if (pickerBox && !pickerBox.contains(target) && !pickerFor!.contains(target)) { closePicker(); closed = true; }
  return closed;
}
function setupBoxes(): void {
  // First in line: a click on the chart that closes a box must not also zoom or add a line.
  document.addEventListener("pointerdown", (e) => { if (closeOutside(e.target as Node) && $("plot").contains(e.target as Node)) e.stopPropagation(); }, true);
  document.addEventListener("focusin", (e) => { closeOutside(e.target as Node); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const menu = openMenu(), anchor = pickerFor;
    if (anchor) { closePicker(); anchor.focus(); }
    else if (menu) { menu.open = false; menu.querySelector("summary")!.focus(); }
    else if (lineList) { lineList = undefined; tool = "zoom"; renderControls(); }
  });
}
function menu(name: string, title: string, box: HTMLElement): HTMLDetailsElement {
  const d = h("details", { class: "menu", ontoggle: () => {
    // Opens to the left of its button's right edge; pushed back when that leaves the page.
    box.style.right = "0";
    const left = box.getBoundingClientRect().left;
    if (d.open && left < 8) box.style.right = `${left - 8}px`;
  } }, h("summary", { title }, `${name} ▾`), box);
  return d;
}
function picker(anchor: HTMLElement, items: Quantity[], choose: (id: string) => void): void {
  const again = pickerFor === anchor;
  closePicker();
  if (again) return; // a second click on the same button closes it
  const plain = (s: string) => s.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "");
  const input = h("input", { type: "search", placeholder: L("Ara: keff, beta, U235, flux…", "Search: keff, beta, U235, flux…"), "aria-label": L("Büyüklük ara", "Search quantities") }), ul = h("div", { class: "items", role: "listbox" });
  const box = h("div", { class: "picker", role: "dialog" }, input, ul);
  let active = 0, current: Quantity[] = [];
  const mark = () => [...ul.querySelectorAll(".item")].forEach((e, i) => { e.classList.toggle("active", i === active); if (i === active) e.scrollIntoView({ block: "nearest" }); });
  const done = (id: string) => { closePicker(); choose(id); };
  const fill = () => {
    const words = plain(input.value).split(/\s+/).filter(Boolean);
    const has = (t: string) => { const p = plain(t); return words.every((w) => p.includes(w)); };
    // What the label says comes before what only the code name or the description says.
    const named = items.filter((q) => has(q.label)), other = items.filter((q) => !has(q.label) && has(`${q.label} ${q.id} ${q.group} ${q.about ?? ""}`)), hits = [...named, ...other];
    current = hits.slice(0, 200);
    ul.replaceChildren();
    let group = "";
    current.forEach((q, i) => {
      if (q.group !== group) { group = q.group; ul.append(h("div", { class: "group" }, group)); }
      ul.append(h("div", { class: "item", role: "option", onclick: () => done(q.id), onpointermove: () => { if (active !== i) { active = i; mark(); } } }, h("span", {}, q.label, q.unit ? h("small", {}, ` ${q.unit}`) : undefined), q.about ? h("small", { class: "about" }, q.about) : undefined));
    });
    if (hits.length > current.length) ul.append(h("div", { class: "group" }, L(`${hits.length - current.length} tane daha: aramayı daralt`, `${hits.length - current.length} more: narrow the search`)));
    if (!hits.length) ul.append(h("div", { class: "group" }, L("Bulunamadı", "Not found")));
    active = 0;
    mark();
  };
  input.addEventListener("input", fill);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && current[active]) done(current[active].id);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { active = Math.max(0, Math.min(current.length - 1, active + (e.key === "ArrowDown" ? 1 : -1))); mark(); e.preventDefault(); }
  });
  document.body.append(box);
  const r = anchor.getBoundingClientRect(), w = Math.min(430, innerWidth - 16);
  box.style.width = `${w}px`;
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  box.style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - 380))}px`;
  pickerBox = box;
  pickerFor = anchor;
  closePicker = () => { closePicker = () => {}; pickerBox = pickerFor = undefined; box.remove(); };
  fill();
  input.focus();
}

// Axes that are not results themselves; first on X, last on Y.
function axes(group: string): Quantity[] {
  const g = group, out: Quantity[] = [];
  if (byId.has("res|BURNUP|0") || runs.some((r) => r.dep)) out.push({ id: "res|BURNUP|0", label: "Burnup", unit: "MWd/kgU", group: g }, { id: "res|BURN_DAYS|0", label: L("Zaman", "Time"), unit: L("gün", "days"), group: g });
  if (runs.length > 1) out.push({ id: "run", label: paramName, group: g, about: L("Her koşudan bir nokta; değerler soldaki listeden.", "One point per run; the values come from the list on the left.") });
  out.push({ id: "step", label: L("Burnup adımı", "Burnup step"), group: g });
  if (runs.some((r) => r.files.his.length)) out.push({ id: "gen", label: "Generation", group: g, about: L("keff ve entropy yakınsaması (_his dosyası).", "Convergence of keff and entropy (_his file).") });
  if (runs.some((r) => r.files.det.length)) {
    const sizes = runs.flatMap((r) => [...r.det.values()].flatMap((m) => [...m.values()]));
    for (const d of DET_DIMS) if (!sizes.length ? d === "E" : sizes.some((s) => s.size[d] > 1)) out.push({ id: `bin:${d}`, label: `Detector: ${DIM_NAMES[d][0]}`, unit: DIM_NAMES[d][1], group: g });
  }
  return out;
}
// Every quantity can go on either axis; what cannot be paired says why (series()).
const xChoices = (): Quantity[] => { const first = axes(L("X ekseni", "X axis")); return [...first, ...list.filter((q) => !first.some((o) => o.id === q.id))]; };
const yChoices = (): Quantity[] => { const d = domainOf(view!), last = axes(L("Eksenler", "Axes")).filter((q) => !byId.has(q.id)); return [...list.filter((q) => fits(d, q.id)), ...list.filter((q) => !fits(d, q.id)), ...last]; };

// After a change of what is on the axes: old zooms and settings that no longer mean anything go.
function axesChanged(before: string): void {
  const v = view!;
  if (v.x !== before) {
    v.lines = [];
    if (/^(run$|gen$|bin:|his\|)/.test(v.x)) v.perRun = false;
    if (v.x === "bin:E") v.xLog = true; else if (before.startsWith("bin:")) v.xLog = false;
  }
  v.range = undefined;
  for (const p of v.panels) {
    p.range = undefined;
    // The line at keff = 1 says nothing about anything else.
    if (!p.ys.some((y) => quantity(byId, y).k)) p.lines = p.lines.filter((l) => l.name !== L("kritik", "critical"));
    if ((["rho", "drho"].includes(p.transform) && !p.ys.every((y) => quantity(byId, y).k)) || (p.transform === "leth" && v.x !== "bin:E") || (p.transform === "cm" && !/^bin:[XYZ]$/.test(v.x))) p.transform = "value";
  }
  readDet();
  say("");
  render();
}
function setX(x: string): void { const before = view!.x; view!.x = x; axesChanged(before); }
function addY(p: Panel, id: string): void { if (!p.ys.includes(id)) p.ys.push(id); axesChanged(view!.x); }
function swapAxes(): void {
  const v = view!, p = v.panels.find((q) => q.ys.length);
  if (!p) return;
  const before = v.x, [y, ...rest] = p.ys;
  v.x = y;
  p.ys = [...new Set([before, ...rest])];
  p.lines = [];
  const log = v.xLog;
  axesChanged(before);
  v.xLog = p.log; p.log = log;
  render();
}
function repair(fix: Fix): void {
  const v = view!, before = v.x;
  if (fix.x) v.x = fix.x;
  if (fix.sum) v.sum = true;
  axesChanged(before);
  if (fix.perRun) { v.perRun = true; render(); }
}
const fixName = (f: Fix) => (f.x ? L(`X'i "${quantity(byId, f.x).label}" yap`, `Set X to "${quantity(byId, f.x).label}"`) : f.sum ? L("Toplamlarıyla çiz", "Draw their totals") : L("Koşu başına bir nokta çiz", "Draw one point per run"));

// What is not in the chart, and why.
function renderIssues(): void {
  const v = view, rows: HTMLElement[] = [];
  if (v && !waiting.size) v.panels.forEach((p, i) => {
    const visible = runs.filter((r) => r.visible).length;
    for (const { y, runs: who, why, fix } of issues[i]) rows.push(h("div", {}, `⚠ ${v.panels.length > 1 ? `${panelName(i)}: ` : ""}${quantity(byId, y).label}: ${why}${who.length < visible ? ` (${who.slice(0, 3).join(", ")}${who.length > 3 ? L(` ve ${who.length - 3} koşu daha`, ` and ${who.length - 3} more runs`) : ""})` : ""}. `, fix && button(fixName(fix), L("Bu değişikliği yap", "Make this change"), () => repair(fix))));
    // A logarithmic axis has no place for zero and below.
    const pts = shown[i].flatMap((s) => s.pts.filter((q) => Number.isFinite(q.x + q.y))), low = pts.filter((q) => (v.xLog && q.x <= 0) || (p.log && q.y <= 0)).length;
    if (low) rows.push(h("div", {}, `⚠ ${L(`Logaritmik eksende 0 ve altı gösterilemez; ${pts.length} noktanın ${low} tanesi çizilmedi.`, `A logarithmic axis cannot show 0 and below; ${low} of ${pts.length} points are not drawn.`)}`));
  });
  $("issues").replaceChildren(...rows);
}

// ---------- page ----------

function render(): void {
  if (view && !view.reference) view.reference = runs[0]?.id;
  renderTop();
  $("chart-tab").hidden = tab !== "chart";
  $("other-tab").hidden = tab === "chart";
  compute();
  renderRuns(); // after compute(): the dots use the colours it assigns
  if (tab === "chart") { renderControls(); redraw(); } else $("other-tab").replaceChildren(tab === "map" ? mapPage() : tab === "summary" ? summary() : table());
  keep();
}

function openTab(t: Tab): void { tab = t; if (t === "map") readDet(); render(); }

// An open menu stays as it is while result files come in; force: its own content changed.
function renderTop(force = false): void {
  const tabs: [Tab, string][] = [["chart", L("Grafik", "Chart")], ["map", L("Harita", "Map")], ["summary", L("Özet", "Summary")], ["table", L("Tablo", "Table")]];
  $("tabs").replaceChildren(...tabs.map(([t, name]) => button(name, name, () => openTab(t), tab === t)));
  if (openMenu() && !force) return;
  const dets = L("Detector'lar", "Detectors"), ready = presets(runs, byId), at = ready.findIndex((p) => p.group === dets);
  // The map is a page of its own; in the list it stands first among the detectors.
  if (at >= 0 && runs.some((r) => [...r.det.values()].some((m) => widest(m) !== undefined))) ready.splice(at, 0, { name: L("Harita: core ya da assembly", "Map: core or assembly"), group: dets, about: L("Detector'ın renkli haritası ve peaking factor.", "The detector as a coloured map, with the peaking factor."), view: MAP });
  const all: Preset[] = [...ready, ...saved.map((s) => ({ ...s, group: L("Kaydettiklerin", "Saved by you"), about: L("Kaydettiğin görünüm", "A view you saved") }))];
  const pickView = select(L("Hazır görünümler", "Ready views"), "", [["", L("Hazır görünüm seç…", "Choose a ready view…")], ...all.map((p, i): [string, string] => [String(i), p.name])], (i) => {
    const p = all[Number(i)];
    if (p.view === MAP) return openTab("map");
    view = structuredClone(p.view);
    tab = "chart";
    readDet();
    say(p.about);
    render();
  });
  // Under headings, and with what each one shows when the mouse rests on it.
  const options = [...pickView.querySelectorAll("option")].slice(1);
  for (const g of new Set(all.map((p) => p.group))) {
    const box = document.createElement("optgroup");
    box.label = g;
    all.forEach((p, i) => { if (p.group === g) { options[i].title = p.about; box.append(options[i]); } });
    pickView.append(box);
  }
  const name = h("input", { placeholder: L("görünüm adı", "view name"), size: 12, "aria-label": L("Görünüm adı", "View name"), onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") store(); } });
  const store = () => {
    const n = name.value.trim();
    if (!n || !view) return name.focus();
    const { reference: _, ...rest } = view; // the reference belongs to these runs, not to the view
    saved = [...saved.filter((s) => s.name !== n), { name: n, view: structuredClone(rest) }];
    host.postMessage({ type: "views", views: saved });
    say(L(`"${n}" kaydedildi; başka koşularda da hazır görünümler listesinde çıkar.`, `"${n}" saved; it is also in the list of ready views for other runs.`));
    renderTop(true);
  };
  const out = select(L("Dışa aktar", "Export"), "", [["", L("Dışa aktar…", "Export…")], ["png", L("PNG (beyaz zemin, rapor için)", "PNG (white background, for reports)")], ["svg", "SVG"], ["csv", L("CSV (çizilen veriler)", "CSV (the data drawn)")]], (kind) => { void exportAs(kind); out.value = ""; });
  $("actions").replaceChildren(pickView, ...(tab === "chart" && view ? [textMenu()] : []), tab === "chart" ? lookMenu() : "", menu(L("Görünümü kaydet", "Save view"), L("Eksenleri, grafikleri ve çizgileri bir adla sakla", "Keep the axes, charts and lines under a name"), h("div", {}, name, button(L("Kaydet", "Save"), L("Eksenleri, grafikleri ve çizgileri bu adla sakla", "Keep the axes, charts and lines under this name"), store),
    ...saved.map((s) => h("div", { class: "saved" }, s.name, button("×", L(`${s.name} görünümünü sil`, `Delete the view ${s.name}`), () => { saved = saved.filter((x) => x !== s); host.postMessage({ type: "views", views: saved }); renderTop(true); }))))), out);
}

// ---------- title and axis names ----------

// The texts of the chart: written by themselves, or by the user. key: title, x, y:0, y:1...
interface ChartText { key: string; name: string; auto: string; own: string; set(text: string): void }
const xKey = (v: View) => `${v.x}${v.relative ? " relative" : ""}`, yKey = (p: Panel) => [...p.ys, p.transform].join(" ");
const xAuto = (v: View) => `${axisLabel(v.x, byId, paramName)}${v.relative && domainOf(v) === "steps" ? L(", koşunun başından", ", from start of run") : ""}${sumNote(v.x)}`;
const yAuto = (p: Panel) => (p.ys.length ? titleOf(p) : L("Y için bir büyüklük seç", "Choose a quantity for Y"));
function texts(): ChartText[] {
  const v = view!, own = (o: { of: string; text: string } | undefined, key: string) => (o?.of === key ? o.text : "");
  const typed = (key: string, auto: string, t: string) => (t && t !== auto ? { of: key, text: t } : undefined);
  return [{ key: "title", name: L("Başlık", "Title"), auto: "", own: v.title ?? "", set: (t) => { v.title = t || undefined; } },
    ...v.panels.map((p, i): ChartText => ({ key: `y:${i}`, name: v.panels.length > 1 ? `Y, ${panelName(i)}` : L("Y ekseni", "Y axis"), auto: yAuto(p), own: own(p.text, yKey(p)), set: (t) => { p.text = typed(yKey(p), yAuto(p), t); } })),
    { key: "x", name: L("X ekseni", "X axis"), auto: xAuto(v), own: own(v.text, xKey(v)), set: (t) => { v.text = typed(xKey(v), xAuto(v), t); } }];
}
const textOf = (key: string) => { const t = texts().find((q) => q.key === key)!; return t.own || t.auto; };
function textMenu(): HTMLElement {
  return menu(L("Başlık ve eksenler", "Title and axes"), L("Grafiğin başlığını ve eksen adlarını yaz", "Write the title of the chart and the names of its axes"), h("div", { class: "texts" },
    ...texts().map((t) => h("label", {}, t.name, h("input", { value: t.own, placeholder: t.auto || L("başlık yok", "no title"), oninput: (e: Event) => { texts().find((q) => q.key === t.key)?.set((e.target as HTMLInputElement).value.trim()); redraw(); keep(); } }))),
    h("small", {}, L("Boş bırakılan eksen adı kendiliğinden yazılır. Yazıya grafikte tıklayarak da değiştirebilirsin.", "An axis name left empty is written by itself. You can also click a text in the chart to change it."))));
}
// A click on a text of the chart opens a box at that place. Enter or leaving it keeps the text, Escape does not.
function editText(key: string, over: Element): void {
  const t = texts().find((q) => q.key === key);
  if (!t) return;
  const stage = $("stage").getBoundingClientRect(), r = over.getBoundingClientRect(), width = Math.min(420, stage.width - 8);
  let open = true;
  const close = (store: boolean) => { if (!open) return; open = false; const text = box.value.trim(); box.remove(); if (store) { t.set(text); render(); } };
  const box = h("input", { id: "edit", value: t.own || t.auto, placeholder: t.auto || L("Grafiğin başlığı", "Title of the chart"), "aria-label": t.name, onblur: () => close(true), onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") close(true); else if (e.key === "Escape") { e.stopPropagation(); close(false); } } });
  box.style.cssText = `width:${width}px;left:${Math.max(4, Math.min(stage.width - width - 4, (r.left + r.right) / 2 - stage.left - width / 2))}px;top:${(r.top + r.bottom) / 2 - stage.top - 13}px`;
  $("stage").append(box);
  box.focus();
  box.select();
}

// Only the chart is drawn again on a change, so the menu stays open.
function lookMenu(): HTMLElement {
  const box = h("div", { class: "look" });
  const changed = () => { host.postMessage({ type: "look", look }); redraw(); };
  const row = (name: string, title: string, value: string, options: [string, string][], set: (v: string) => void) => h("label", { title }, name, select(name, value, options, (v) => { set(v); changed(); }));
  const fill = () => box.replaceChildren(
    row(L("Noktalar", "Points"), L("Otomatik: noktalar birbirine binecekse yalnız çizgi çizilir", "Automatic: only the line is drawn when points would overlap"), look.points, [["auto", L("otomatik", "automatic")], ["all", L("hep göster", "always")], ["none", L("gösterme", "never")]], (v) => { look.points = v as Look["points"]; }),
    row(L("Nokta boyu", "Point size"), L("Noktaların büyüklüğü", "Size of the points"), String(look.dot), [["2.5", L("küçük", "small")], ["4", L("orta", "medium")], ["5.5", L("büyük", "large")]], (v) => { look.dot = Number(v); }),
    row(L("Çizgi", "Line"), L("Eğrilerin kalınlığı", "Width of the curves"), String(look.line), [["1", L("ince", "thin")], ["2", L("orta", "medium")], ["3.5", L("kalın", "thick")]], (v) => { look.line = Number(v); }),
    row(L("Izgara", "Grid"), L("Arkadaki kılavuz çizgiler", "Guide lines in the background"), look.grid, [["y", L("yatay", "horizontal")], ["xy", L("yatay + dikey", "horizontal + vertical")], ["none", L("yok", "none")]], (v) => { look.grid = v as Look["grid"]; }),
    row(L("Açıklama", "Legend"), L("Grafiğin üstündeki renk ve ad listesi", "List of colours and names above the chart"), look.legend ? "1" : "", [["1", L("göster", "show")], ["", L("gizle", "hide")]], (v) => { look.legend = !!v; }),
    button(L("Varsayılana dön", "Reset"), L("Görünüm ayarlarını sıfırla", "Reset the appearance settings"), () => { look = { ...LOOK }; fill(); changed(); }));
  fill();
  return menu(L("Görünüm", "Appearance"), L("Nokta, çizgi, ızgara ve açıklama ayarları", "Settings for points, lines, grid and legend"), box);
}

function renderRuns(): void {
  const colour = (r: Run) => { const n = slots.get(r.id); return n === undefined ? "transparent" : theme().series[n] ?? theme().other; };
  const shownCount = runs.filter((r) => r.visible).length;
  $("runs").replaceChildren(
    h("div", { class: "row" }, h("b", {}, `${L("Koşular", "Runs")} (${runs.length})`), button(L("+ Ekle", "+ Add"), L("Başka koşu ya da klasör ekle", "Add another run or folder"), () => host.postMessage({ type: "add", ids: runs.map((r) => r.id) }))),
    runs.length > 1 && h("div", { class: "row" }, h("label", { class: "param", title: L("Koşuları ayıran değer, ör. Bor (ppm). X ekseninde bu ad çıkar.", "The value that tells the runs apart, e.g. Boron (ppm). This name appears on the X axis.") }, L("Parametre ", "Parameter "), h("input", { value: paramName, size: 12, onchange: (e: Event) => { paramName = (e.target as HTMLInputElement).value.trim() || RUN; render(); } })),
      button(shownCount === runs.length ? L("Hiçbiri", "None") : L("Hepsi", "All"), L("Koşuların hepsini göster ya da gizle", "Show or hide all runs"), () => { const on = shownCount !== runs.length; runs.forEach((r) => { r.visible = on; }); render(); })) || "",
    ...runs.map((r) => h("div", { class: `run${r.visible ? "" : " off"}`, title: r.id },
      h("input", { type: "checkbox", checked: r.visible, "aria-label": L(`${r.label} göster`, `Show ${r.label}`), onchange: () => { r.visible = !r.visible; render(); } }),
      h("i", { class: "dot", style: `background:${colour(r)}` }),
      h("input", { class: "label", value: r.label, "aria-label": L("Koşu adı", "Run name"), onchange: (e: Event) => { r.label = (e.target as HTMLInputElement).value.trim() || r.name; render(); } }),
      runs.length > 1 && h("input", { class: "value", value: r.param === undefined ? "" : String(r.param), placeholder: L("değer", "value"), title: `${paramName}: ${L("bu koşunun değeri", "value of this run")}`, "aria-label": L(`${r.label} parametre değeri`, `Parameter value of ${r.label}`), onchange: (e: Event) => { r.param = number((e.target as HTMLInputElement).value); render(); } }),
      runs.length > 1 && button(view?.reference === r.id ? "★" : "☆", view?.reference === r.id ? L("Referans koşu", "Reference run") : L("Referans koşu yap (farklar buna göre)", "Make this the reference run (differences are taken from it)"), () => { if (view) view.reference = r.id; render(); }),
      button("×", L("Listeden çıkar (dosyaya dokunmaz)", "Take off the list (files are not touched)"), () => { runs = runs.filter((x) => x !== r); host.postMessage({ type: "removed", id: r.id }); if (view?.reference === r.id) view.reference = undefined; list = catalogue(runs); byId = new Map(list.map((q) => [q.id, q])); render(); }))));
}

function renderControls(): void {
  const v = view;
  if (!v) { $("controls").replaceChildren(waiting.size ? "" : L("Bu koşularda çizilecek sonuç bulunamadı.", "These runs hold no results to draw.")); return; }
  const domain = domainOf(v), check = (text: string, title: string, on: boolean, set: (b: boolean) => void) => h("label", { title }, h("input", { type: "checkbox", checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); render(); } }), text);
  const steps = domain === "gen" ? Math.max(0, ...runs.map((r) => r.files.his.length)) : domain === "det" || domain === "bins" ? Math.max(0, ...runs.map((r) => r.files.det.length)) : domain === "runs" ? Math.max(0, ...runs.map((r) => r.res?.steps.length ?? 0)) : 0;
  const x = h("button", { class: "pick", title: L("X eksenini seç", "Choose the X axis"), onclick: () => picker(x, xChoices(), setX) }, `${axisLabel(v.x, byId, paramName)} ▾`);
  const row = h("div", { class: "row" }, h("b", {}, "X"), x,
    v.panels.some((p) => p.ys.length) && button("⇄", L("X ile Y'yi yer değiştir", "Swap X and Y"), swapAxes),
    steps > 1 && select(L("Hangi burnup adımı", "Which burnup step"), String(v.step), [["-1", L("son adım", "last step")], ...Array.from({ length: steps }, (_, i): [string, string] => [String(i), `${L("adım", "step")} ${i}`])], (s) => { v.step = Number(s); render(); }),
    check("log", L("X ekseni logaritmik", "Logarithmic X axis"), v.xLog, (b) => { v.xLog = b; v.range = undefined; }),
    domain === "steps" && runs.length > 1 && check(L("tek çizgi", "single line"), L("Koşuları uç uca ekler (ardışık cycle'lar)", "Joins the runs end to end (consecutive cycles)"), v.join, (b) => { v.join = b; }),
    domain === "steps" && check(L("koşunun başından say", "count from start of run"), L("Her koşunun ilk noktası 0 olur; cycle'ları üst üste karşılaştırmak için", "The first point of every run becomes 0; for comparing cycles on top of each other"), v.relative, (b) => { v.relative = b; v.range = undefined; }),
    runs.length > 1 && v.x !== "run" && (domain === "steps" || domain === "runs") && check(L("koşu başına bir nokta", "one point per run"), L("Her koşudan seçilen adımın değeri", "The value of the chosen step from each run"), v.perRun, (b) => { v.perRun = b; v.range = undefined; }),
    (domain === "bins" || (v.sum && v.x.startsWith("det|"))) && check(L("bin'leri topla", "sum the bins"), L("Detector'ları bin bin değil, toplamlarıyla karşılaştırır: her nokta bir burnup adımı", "Compares the totals of the detectors, not bin by bin: every point is a burnup step"), !!v.sum, (b) => { v.sum = b; v.range = undefined; v.panels.forEach((p) => { p.range = undefined; }); }),
    select(L("Hata çubuğu", "Error bars"), String(v.sigma), [["0", L("hata yok", "no errors")], ["1", "±1σ"], ["2", "±2σ"]], (s) => { v.sigma = Number(s) as 0 | 1 | 2; render(); }));
  const rows = v.panels.map((p, i) => {
    const allK = p.ys.every((y) => quantity(byId, y).k);
    const add = h("button", { title: L("Bu grafiğe büyüklük ekle", "Add a quantity to this chart"), onclick: () => picker(add, yChoices(), (id) => addY(p, id)) }, p.ys.length ? "+" : L("Büyüklük seç ▾", "Choose a quantity ▾"));
    return h("div", { class: "row" }, h("b", {}, v.panels.length > 1 ? panelName(i) : "Y"),
      ...p.ys.map((y, k) => {
        const name = h("button", { class: "pick", title: L("Değiştir", "Change"), onclick: () => picker(name, yChoices(), (id) => { p.ys[k] = id; p.ys = [...new Set(p.ys)]; axesChanged(v.x); }) }, quantity(byId, y).label);
        return h("span", { class: "chip" }, name, p.ys.length > 1 && button("×", L("Çıkar", "Remove"), () => { p.ys.splice(k, 1); render(); }));
      }), add,
      select(L("Nasıl gösterilsin", "How to show it"), p.transform, TRANSFORMS.filter(([t]) => (t !== "leth" || v.x === "bin:E") && (t !== "cm" || /^bin:[XYZ]$/.test(v.x)) && (runs.length > 1 || !["drho", "diff", "pct"].includes(t))).map(([t, name]) => [t, name, (t === "rho" || t === "drho") && !allK]), (t) => { p.transform = t as Transform; p.range = undefined; p.lines = []; render(); }),
      select(L("Eğri uydur", "Fit a curve"), String(p.fit), [["0", L("fit yok", "no fit")], ["1", L("doğru fit", "linear fit")], ["2", L("parabol fit", "parabolic fit")]], (s) => { p.fit = Number(s) as 0 | 1 | 2; render(); }),
      check("log", L("Y ekseni logaritmik", "Logarithmic Y axis"), p.log, (b) => { p.log = b; p.range = undefined; }),
      v.panels.length > 1 && button("×", L("Bu grafiği kaldır", "Remove this chart"), () => { v.panels.splice(i, 1); render(); }));
  });
  const more = v.panels.length < 3 && button(L("+ Alta grafik ekle", "+ Add chart below"), L("Aynı X ekseniyle altına yeni grafik", "A new chart below with the same X axis"), () => { v.panels.push({ ys: [], transform: "value", log: false, fit: 0, lines: [] }); render(); });
  const set = (t: typeof tool) => () => { lineList = t === "zoom" || lineList === t ? undefined : t; tool = lineList ?? "zoom"; renderControls(); $("controls").querySelector<HTMLInputElement>(".new-line input")?.select(); };
  $("controls").replaceChildren(row, ...rows, h("div", { class: "row tools" }, more,
    h("span", { class: "sep" }), button(L("Yakınlaştır", "Zoom"), L("Grafikte sürükleyerek alan seç; çift tık sığdırır", "Drag on the chart to choose an area; double-click fits everything"), set("zoom"), tool === "zoom"), button(L("│ Dikey çizgi", "│ Vertical line"), L("Dikey çizgileri göster, sil ya da yenisini ekle", "Show or delete vertical lines, or add a new one"), set("x"), lineList === "x"), button(L("─ Yatay çizgi", "─ Horizontal line"), L("Eğrinin bir değeri nerede geçtiğini bulur, ör. keff'in 1'in altına düştüğü burnup", "Finds where the curve passes a value, e.g. the burnup where keff falls below 1"), set("y"), lineList === "y"),
    button(L("▲ En yüksek", "▲ Highest"), L("Her eğrinin en yüksek noktasını işaretler; yakınlaştırınca yalnız görünen aralığa bakar", "Marks the highest point of every line; when zoomed in, only of the part you see"), () => { v.max = !v.max; renderControls(); redraw(); keep(); }, !!v.max), button(L("▼ En düşük", "▼ Lowest"), L("Her eğrinin en düşük noktasını işaretler; yakınlaştırınca yalnız görünen aralığa bakar", "Marks the lowest point of every line; when zoomed in, only of the part you see"), () => { v.min = !v.min; renderControls(); redraw(); keep(); }, !!v.min),
    button(L("Sığdır", "Fit view"), L("Bütün veriyi göster", "Show all the data"), reset)), ...(lineList ? [lineForm(lineList)] : []));
  $("plot").dataset.tool = tool;
}
// A line at a typed value; clicking the chart does the same by eye.
function lineForm(axis: "x" | "y"): HTMLElement {
  const v = view!, critical = (p: Panel) => p.transform === "value" && p.ys.length > 0 && p.ys.every((y) => quantity(byId, y).k);
  let target = Math.max(0, v.panels.findIndex(critical));
  const start = () => (axis === "y" && critical(v.panels[target]) && !v.panels[target].lines.some((l) => l.v === 1) ? "1" : "");
  const value = h("input", { class: "value", value: start(), placeholder: L("değer", "value"), "aria-label": L("Yeni çizginin değeri", "Value of the new line") }), name = h("input", { class: "name", placeholder: L("ad (isteğe bağlı)", "name (optional)"), "aria-label": L("Yeni çizginin adı", "Name of the new line") });
  const add = () => {
    const n = number(value.value), p = v.panels[target];
    if (n === undefined) { say(L("Çizgi için bir sayı yaz, ör. 1", "Write a number for the line, e.g. 1")); return value.focus(); }
    if (n <= 0 && (axis === "x" ? v.xLog : p.log)) { say(L("Eksen logaritmik: çizginin değeri 0'dan büyük olmalı.", "The axis is logarithmic: the value of the line must be above 0.")); return value.focus(); }
    const line: Line = { v: n, name: name.value.trim() || (axis === "y" && n === 1 && critical(p) ? L("kritik", "critical") : "") };
    if ((axis === "x" ? v.lines : p.lines).some((l) => l.v === n)) { say(L(`${format(n)} değerinde zaten bir çizgi var.`, `There is already a line at ${format(n)}.`)); return value.select(); }
    // A zoomed axis that would leave the new line outside goes back to its full range.
    const out = (r?: [number, number]) => !!r && (n < r[0] || n > r[1]);
    if (axis === "x") { v.lines.push(line); if (out(v.range)) v.range = undefined; } else { p.lines.push(line); if (out(p.range)) p.range = undefined; }
    say("");
    tool = "zoom";
    linesChanged();
    $("controls").querySelector<HTMLInputElement>(".new-line input")?.focus();
  };
  const onkeydown = (e: KeyboardEvent) => { if (e.key === "Enter") add(); };
  value.addEventListener("keydown", onkeydown);
  name.addEventListener("keydown", onkeydown);
  // The lines already there: change, delete.
  const row = (l: Line, where: string, remove: () => void) => h("div", { class: "row" }, h("span", {}, `${where} =`),
    h("input", { class: "value", value: String(l.v), "aria-label": L("Var olan çizginin değeri", "Value of the existing line"), onchange: (e: Event) => { const n = number((e.target as HTMLInputElement).value); if (n !== undefined) l.v = n; linesChanged(); } }),
    h("input", { class: "name", value: l.name, placeholder: L("ad", "name"), "aria-label": L("Var olan çizginin adı", "Name of the existing line"), onchange: (e: Event) => { l.name = (e.target as HTMLInputElement).value; linesChanged(); } }),
    button(L("Sil", "Delete"), L("Bu çizgiyi sil", "Delete this line"), () => { remove(); linesChanged(); }));
  const rows = axis === "x" ? v.lines.map((l) => row(l, axisLabel(v.x, byId, paramName), () => { v.lines = v.lines.filter((x) => x !== l); }))
    : v.panels.flatMap((p, i) => p.lines.map((l) => row(l, `${v.panels.length > 1 ? `${panelName(i)}: ` : ""}${titleOf(p)}`, () => { p.lines = p.lines.filter((x) => x !== l); })));
  return h("div", { class: "add-line" }, ...rows, h("div", { class: "row new-line" }, h("span", {}, rows.length ? L("Yeni çizgi:", "New line:") : ""), h("b", {}, axis === "x" ? `${axisLabel(v.x, byId, paramName)} =` : v.panels.length > 1 ? "" : `${titleOf(v.panels[0])} =`),
    axis === "y" && v.panels.length > 1 && select(L("Hangi grafik", "Which chart"), String(target), v.panels.map((p, i): [string, string] => [String(i), `${panelName(i)}: ${titleOf(p)}`]), (i) => { target = Number(i); value.value = start(); value.focus(); }),
    axis === "y" && v.panels.length > 1 && "=", value, name, button(L("Çizgiyi ekle", "Add line"), L("Kesikli çizgi (Enter)", "Dashed line (Enter)"), add), tool === axis && h("small", {}, L("ya da grafiğe tıkla", "or click on the chart"))));
}
// After a line is added, changed or deleted, in the list or under the chart.
const linesChanged = () => { if (lineList) renderControls(); redraw(); keep(); };
const panelName = (i: number) => [L("Üst", "Top"), view!.panels.length > 2 ? L("Orta", "Middle") : L("Alt", "Bottom"), L("Alt", "Bottom")][i];
const reset = () => { if (!view) return; view.range = undefined; view.panels.forEach((p) => { p.range = undefined; }); redraw(); keep(); };

// ---------- chart ----------

const theme = () => (document.body.classList.contains("vscode-light") || document.body.classList.contains("vscode-high-contrast-light") ? LIGHT : DARK);
function compute(): void {
  issues = view ? view.panels.map(() => []) : [];
  shown = view ? view.panels.map((p, i) => series(view!, p, runs, issues[i])) : [];
  if (view) assignColours();
}
const inRange = (pts: Pt[]) => (view!.range ? pts.filter((p) => p.x >= view!.range![0] && p.x <= view!.range![1]) : pts);
const fitOf = (s: Series, p: Panel): Fit | undefined => (p.fit ? fit(inRange(s.pts), p.fit) : undefined);
// The highest and lowest points asked for, and where the curves cross the horizontal lines.
// Texts only while there are few of them; the readings under the chart have them all.
function marksOf(p: Panel, i: number): Mark[] {
  const v = view!, out: Mark[] = [], few = shown[i].length <= 3;
  for (const s of shown[i]) {
    const slot = slots.get(entity(s, p)) ?? 99;
    for (const low of [false, true]) if (low ? v.min : v.max) { const m = peak(seen(s, p), low); if (m) out.push({ x: m.p.x, y: m.p.y, slot, text: few ? format(m.p.y, 5) : "", side: low ? "below" : "above" }); }
    if (!s.scatter) for (const l of p.lines) { const c = crossings(s.pts, l.v); if (c.length <= 4) for (const q of c) out.push({ x: q.x, y: l.v, slot, text: few ? format(q.x, 4) : "", side: q.down ? "left" : "right" }); }
  }
  return out;
}
// The points in view; a logarithmic axis has none at 0 and below.
const seen = (s: Series, p: Panel) => inRange(s.pts).filter((q) => (!p.log || q.y > 0) && (!view!.xLog || q.x > 0));
function spec(): Spec {
  const v = view!, active = activeStart(v, runs);
  return {
    title: v.title, xLabel: textOf("x"), xLog: v.xLog, sigma: v.sigma, xRange: v.range, look, legend: true,
    xLines: [...v.lines, ...(active === undefined ? [] : [{ v: active, name: L("aktif generation'lar →", "active generations →"), fixed: true }])],
    panels: v.panels.map((p, i): DrawPanel => ({ title: textOf(`y:${i}`), marks: marksOf(p, i), log: p.log, lines: p.lines, range: p.range, empty: issues[i].length ? L("Çizilemedi, nedeni yukarıda yazıyor", "Could not be drawn; the reason is above") : undefined, series: shown[i].map((s) => ({ key: s.key, label: labelOf(s, p), slot: slots.get(entity(s, p)) ?? 99, pts: s.pts, scatter: s.scatter, fit: fitOf(s, p) })) })),
  };
}
function redraw(): void {
  if (!view) { $("plot").replaceChildren(); return; }
  const w = Math.max(360, $("plot").clientWidth), height = Math.max(300, Math.min(innerHeight - 250, 620), 230 * view.panels.length + 40);
  drawn = draw({ ...spec(), hint: L("Başlık eklemek için tıkla", "Click to add a title") }, theme(), w, height);
  $("cross").hidden = $("tip").hidden = true;
  $("plot").innerHTML = drawn.svg; // every text in it is escaped by draw()
  $("plot").firstElementChild!.setAttribute("role", "img");
  $("plot").firstElementChild!.setAttribute("aria-label", L("Sonuç grafiği; sayılar Tablo sekmesinde", "Chart of the results; the numbers are in the Table tab"));
  renderReadings();
  renderIssues();
}

const ALONE = () => L("noktalar tek tek, aralarında çizgi yok; eğilim için fit seç", "the points stand alone with no line between them; choose a fit for the trend");
// What the lines and the fits say, as text.
function renderReadings(): void {
  const v = view!, rows: HTMLElement[] = [], xu = xUnit();
  const one = (color: number | undefined, text: string) => h("span", { class: "reading" }, h("i", { class: "dot", style: `background:${theme().series[color ?? 99] ?? theme().other}` }), text);
  const line = (kind: string, l: Line, readings: HTMLElement[], remove: () => void) => h("div", { class: "line" }, h("b", {}, kind),
    h("input", { class: "value", value: String(l.v), "aria-label": L("Çizginin değeri", "Value of the line"), onchange: (e: Event) => { const n = number((e.target as HTMLInputElement).value); if (n !== undefined) l.v = n; linesChanged(); } }),
    h("input", { class: "name", value: l.name, placeholder: L("ad", "name"), "aria-label": L("Çizginin adı", "Name of the line"), onchange: (e: Event) => { l.name = (e.target as HTMLInputElement).value; linesChanged(); } }),
    h("span", { class: "readings" }, ...readings), button("×", L("Çizgiyi sil", "Delete the line"), () => { remove(); linesChanged(); }));
  const colour = (s: Series, p: Panel) => slots.get(entity(s, p));
  const many = (s: Series, p: Panel, i: number) => (shown[i].length > 1 ? `${labelOf(s, p)}: ` : "");
  v.lines.forEach((l) => rows.push(line("X =", l, v.panels.flatMap((p, i) => shown[i].map((s) => {
    const q = s.scatter ? undefined : at(s.pts, l.v), name = many(s, p, i) || (v.panels.length > 1 ? `${titleOf(p)}: ` : "");
    return one(colour(s, p), `${name}${q ? withError(q.y, q.e) : s.scatter ? ALONE() : L("bu X'te veri yok", "no data at this X")}`);
  })), () => { v.lines = v.lines.filter((x) => x !== l); })));
  v.panels.forEach((p, i) => p.lines.forEach((l) => rows.push(line(v.panels.length > 1 ? `${panelName(i)} Y =` : "Y =", l, shown[i].map((s) => {
    if (s.scatter) return one(colour(s, p), `${many(s, p, i)}${ALONE()}`);
    const c = crossings(s.pts, l.v), more = c.length > 4 ? L(` ve ${c.length - 4} yer daha`, ` and ${c.length - 4} more`) : "";
    return one(colour(s, p), `${many(s, p, i)}${c.length ? `${c.slice(0, 4).map((q) => `${q.down ? L("altına iniyor:", "falls below at") : L("üstüne çıkıyor:", "rises above at")} ${withError(q.x, q.e)}`).join(" · ")}${more} ${xu}`.trim() : L("kesmiyor", "does not cross")}`);
  }), () => { p.lines = p.lines.filter((x) => x !== l); }))));
  for (const low of [false, true]) if (low ? v.min : v.max) v.panels.forEach((p, i) => {
    if (!shown[i].length) return;
    rows.push(h("div", { class: "line" }, h("b", {}, `${v.panels.length > 1 ? `${panelName(i)}: ` : ""}${low ? L("En düşük", "Lowest") : L("En yüksek", "Highest")}`), h("span", { class: "readings" }, ...shown[i].map((s) => {
      const m = peak(seen(s, p), low);
      return one(colour(s, p), `${many(s, p, i)}${m ? `${withError(m.p.y, m.p.e)}, X = ${withError(m.p.x, m.p.ex)} ${xu}`.trim() + (m.ties ? L(` (${m.ties} nokta daha 2σ içinde aynı)`, ` (${m.ties} more within 2σ of it)`) : "") : L("bu aralıkta nokta yok", "no points in this range")}`);
    }))));
  });
  v.panels.forEach((p, i) => { if (p.fit) for (const s of shown[i]) {
    const f = fitOf(s, p), per = [unitOf(p), xu].filter(Boolean).join("/");
    const t = !f ? L("fit için yeterli nokta yok", "not enough points for a fit") : p.fit === 1 ? `${L("eğim", "slope")} ${withError(f.coef[1], f.slopeErr)} ${xu ? per || `1/${xu}` : unitOf(p)}` : `y = ${format(f.coef[2], 5)}·x² ${f.coef[1] < 0 ? "−" : "+"} ${format(Math.abs(f.coef[1]), 5)}·x ${f.coef[0] < 0 ? "−" : "+"} ${format(Math.abs(f.coef[0]), 6)}`;
    const bad = f?.chi2 !== undefined && f.chi2 > 4;
    rows.push(h("div", { class: "line" }, h("b", {}, "Fit"), h("span", { class: "readings" }, one(colour(s, p), `${many(s, p, i)}${t.trim()}`), f && h("small", { title: L("R²: 1'e yakınsa eğri noktalara oturuyor. χ²/dof: 1 civarıysa sapma hata çubuklarıyla açıklanıyor.", "R²: near 1 the curve follows the points. χ²/dof: around 1 the error bars explain the scatter.") }, `R² = ${format(f.r2, 5)}${f.chi2 === undefined ? "" : `, χ²/dof = ${format(f.chi2, 3)}`}, ${f.n} ${L("nokta", "points")}`),
      bad && h("small", {}, L(`⚠ Noktalar ${p.fit === 1 ? "doğrudan" : "paraboldan"} hata çubuklarının açıklayabileceğinden fazla sapıyor${p.fit === 1 ? "; eğim X'e göre değişiyor olabilir" : ""}.`, `⚠ The points are further from the ${p.fit === 1 ? "line" : "parabola"} than the error bars explain${p.fit === 1 ? "; the slope may change with X" : ""}.`)))));
  } });
  $("readings").replaceChildren(...rows);
}

// ---------- mouse ----------

function setupMouse(): void {
  const plot = $("plot"), cross = $("cross"), tip = $("tip"), zoom = $("zoom");
  const pos = (e: PointerEvent) => { const r = plot.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
  const panelAt = (py: number) => drawn!.panels.findIndex((p) => py >= p.top - 2 && py <= p.bottom + 2);
  // A value read off the screen is no more precise than a pixel.
  const round = (v: number, s: Drawn["x"], px: number) => { const d = Math.abs(toValue(s, px + 1) - v); return d > 0 ? Number(v.toFixed(Math.max(0, Math.min(12, -Math.floor(Math.log10(d)))))) : v; };
  let drag: { px: number; py: number; panel: number; line?: Line; axis?: "x" | "y"; before?: View["range"][] } | undefined;
  const placed = () => { tool = "zoom"; renderControls(); redraw(); keep(); };
  const hide = () => { cross.hidden = tip.hidden = true; };

  plot.addEventListener("click", (e) => { const t = (e.target as Element).closest?.("[data-text]"); if (t) editText(t.getAttribute("data-text")!, t); });
  plot.addEventListener("pointerdown", (e) => {
    if (!drawn || !view || e.button) return;
    const { px, py } = pos(e), panel = panelAt(py), id = (e.target as Element).closest?.("[data-line]")?.getAttribute("data-line")?.split(":");
    if (id) drag = id[0] === "x" ? { px, py, panel, axis: "x", line: view.lines[Number(id[1])] } : { px, py, panel: Number(id[1]), axis: "y", line: view.panels[Number(id[1])].lines[Number(id[2])] };
    else if (panel < 0 || px < drawn.left || px > drawn.right) return;
    else if (tool === "x") { view.lines.push({ v: round(toValue(drawn.x, px), drawn.x, px), name: "" }); return placed(); }
    else if (tool === "y") { const s = drawn.panels[panel].y; view.panels[panel].lines.push({ v: round(toValue(s, py), s, py), name: "" }); return placed(); }
    else drag = { px, py, panel };
    hide();
    plot.setPointerCapture(e.pointerId);
  });
  plot.addEventListener("pointermove", (e) => {
    if (!drawn || !view) return;
    const { px, py } = pos(e);
    if (drag?.line) {
      const s = drag.axis === "x" ? drawn.x : drawn.panels[drag.panel].y, p = drag.axis === "x" ? Math.max(drawn.left, Math.min(drawn.right, px)) : Math.max(drawn.panels[drag.panel].top, Math.min(drawn.panels[drag.panel].bottom, py));
      // Keep the axes still while the line moves.
      if (!drag.before) { drag.before = [view.range, ...view.panels.map((q) => q.range)]; view.range ??= [drawn.x.lo, drawn.x.hi]; view.panels.forEach((q, i) => { q.range ??= [drawn!.panels[i].y.lo, drawn!.panels[i].y.hi]; }); }
      drag.line.v = round(toValue(s, p), s, p);
      return redraw();
    }
    if (drag) {
      const b = drawn.panels[drag.panel], x0 = Math.max(drawn.left, Math.min(drag.px, px)), x1 = Math.min(drawn.right, Math.max(drag.px, px)), y0 = Math.max(b.top, Math.min(drag.py, py)), y1 = Math.min(b.bottom, Math.max(drag.py, py));
      const flat = y1 - y0 < 12; // a sideways drag zooms X only
      zoom.hidden = false;
      zoom.style.cssText = `left:${x0}px;width:${x1 - x0}px;top:${flat ? b.top : y0}px;height:${flat ? b.bottom - b.top : y1 - y0}px`;
      return;
    }
    hover(px, py);
  });
  plot.addEventListener("pointerup", (e) => {
    if (!drag || !drawn || !view) return;
    const { px, py } = pos(e), d = drag;
    drag = undefined;
    zoom.hidden = true;
    if (d.line) {
      if (d.before) { view.range = d.before[0]; view.panels.forEach((q, i) => { q.range = d.before![i + 1]; }); return linesChanged(); }
      // Pressed without moving: show this line in the list.
      lineList = d.axis;
      renderControls();
      const lines = d.axis === "x" ? view.lines : view.panels.flatMap((q) => q.lines);
      return $("controls").querySelectorAll<HTMLInputElement>(".add-line .row:not(.new-line) .value")[lines.indexOf(d.line)]?.select();
    }
    const b = drawn.panels[d.panel], order = (a: number, c: number): [number, number] => [Math.min(a, c), Math.max(a, c)];
    if (Math.abs(px - d.px) > 6) view.range = order(toValue(drawn.x, Math.max(drawn.left, Math.min(d.px, px))), toValue(drawn.x, Math.min(drawn.right, Math.max(d.px, px))));
    if (Math.abs(py - d.py) >= 12) view.panels[d.panel].range = order(toValue(b.y, Math.max(b.top, Math.min(d.py, py))), toValue(b.y, Math.min(b.bottom, Math.max(d.py, py))));
    redraw();
    keep();
  });
  plot.addEventListener("dblclick", () => { if (tool === "zoom") reset(); });
  plot.addEventListener("pointerleave", () => { if (!drag) hide(); });

  // The crosshair snaps to the nearest X that has data; one box lists every line there.
  function hover(px: number, py: number): void {
    const d = drawn!, v = view!;
    if (px < d.left || px > d.right || panelAt(py) < 0) return hide();
    let best: number | undefined, dist = Infinity, alone: { s: Series; q: Pt } | undefined;
    // Points in no order are chosen by how near they are, not only along X.
    shown.forEach((list, i) => { for (const s of list) for (const p of s.pts) { const dx = toPx(d.x, p.x) - px, q = s.scatter ? Math.hypot(dx, toPx(d.panels[i].y, p.y) - py) : Math.abs(dx); if (Number.isFinite(p.x + p.y) && q < dist) { dist = q; best = p.x; alone = s.scatter ? { s, q: p } : undefined; } } });
    if (best === undefined || toPx(d.x, best) < d.left - 1 || toPx(d.x, best) > d.right + 1) return hide();
    const x = best, sx = toPx(d.x, x), near = Math.abs(toValue(d.x, sx + 1) - x) / 2;
    cross.hidden = false;
    cross.style.cssText = `left:${sx}px;top:${d.panels[0].top}px;height:${d.panels.at(-1)!.bottom - d.panels[0].top}px`;
    const rows = v.panels.flatMap((p, i) => {
      const hits = shown[i].flatMap((s) => { if (alone) return alone.s === s ? [{ s, q: alone.q }] : []; const q = s.pts.filter((t) => Math.abs(t.x - x) <= near && Number.isFinite(t.y)); return q.length ? [{ s, q: q[0] }] : []; });
      const cut = hits.slice(0, 12);
      return [v.panels.length > 1 && cut.length ? h("div", { class: "tip-head" }, titleOf(p)) : undefined,
        ...cut.map(({ s, q }) => h("div", { class: "tip-row" }, h("i", { style: `background:${theme().series[slots.get(entity(s, p)) ?? 99] ?? theme().other}` }), h("b", {}, withError(q.y, q.e)), h("span", {}, [s.run || p.ys.length > 1 ? labelOf(s, p) : "", q.tag].filter(Boolean).join(" · ")))),
        hits.length > cut.length ? h("div", { class: "tip-head" }, L(`ve ${hits.length - cut.length} çizgi daha`, `and ${hits.length - cut.length} more lines`)) : undefined];
    });
    tip.replaceChildren(h("div", { class: "tip-x" }, `${axisLabel(v.x, byId, paramName)} = ${format(x)}`), ...rows.filter((r): r is HTMLDivElement => !!r));
    tip.hidden = false;
    const w = tip.offsetWidth, hgt = tip.offsetHeight;
    tip.style.left = `${sx + 14 + w > d.width ? Math.max(0, sx - w - 14) : sx + 14}px`;
    tip.style.top = `${Math.max(0, Math.min(py - hgt / 2, d.height - hgt))}px`;
  }
}

// ---------- map ----------

const MAP: View = { x: "", perRun: false, step: -1, join: false, relative: false, xLog: false, sigma: 0, lines: [], panels: [] }; // stands for the map in the list of ready views
const SHOWS: [Show, string][] = [["rel", L("Ortalamaya göre (ortalama = 1)", "Relative to the mean (mean = 1)")], ["value", L("Değer", "Value")], ["err", L("Hata (1σ, %)", "Error (1σ, %)")]];
interface Mapped { map: DetMap; det: Det; group?: string[]; whole: boolean; name: string; run: Run; step: number; steps: number[]; plane: Plane; list: Layout[]; title: string }
let drawnMap: { d: DrawnMap; at: Mapped } | undefined;

// The run, step and detector to draw, as chosen or, where nothing fits the choice, the nearest thing.
function mapped(): Mapped | undefined {
  const with_ = runs.filter((r) => r.visible && [...r.det.values()].some((m) => widest(m) !== undefined)), run = with_.find((r) => r.id === mapView.run) ?? with_[0];
  if (!run) return;
  const steps = [...run.det.keys()].sort((a, b) => a - b).filter((n) => widest(run.det.get(n)!) !== undefined);
  const step = steps.includes(mapView.step) ? mapView.step : steps.at(-1)!, dets = run.det.get(step)!;
  const [kind, lead] = /^(pins|asm):(.*)$/s.exec(mapView.det ?? "")?.slice(1) ?? [], all = groups(dets), asked = mapView.det !== undefined && dets.has(mapView.det) && planes(dets.get(mapView.det)!).length ? mapView.det : undefined;
  // Nothing chosen: a detector over the whole core, or else those of the assemblies together.
  let group = kind ? all.find((g) => g[0] === lead) : undefined;
  if (!group && asked === undefined) group = all.find((g) => g.includes(widest(dets)!));
  const whole = !!group && kind === "asm", det = dets.get(group?.[0] ?? asked ?? widest(dets)!)!;
  const name = group ? groupName(group, whole) : asked ?? widest(dets)!;
  const plane = planes(det).find((p) => p === mapView.plane) ?? planes(det)[0], list = plane === "lat" ? layouts(det.size.LAT) : [];
  const map = group ? joined(dets, group, picked(det, "xy"), whole) : mapOf(det, plane, picked(det, plane), list[mapView.layout ?? 0]);
  const bins = others(det, plane).filter((d) => picked(det, plane)[d]).map((d) => `${DIM_NAMES[d][0]} ${binName(det, d, picked(det, plane)[d]!)}`);
  const title = [name, with_.length > 1 ? run.label : "", steps.length > 1 ? stepName(run, step) : "", ...bins, SHOWS.find(([s]) => s === mapView.show)![1]].filter(Boolean).join(" · ");
  return { map, det, group, whole, name, run, step, steps, plane, list, title };
}
const groupName = (g: string[], whole: boolean) => `${whole ? L("Bütün core, assembly assembly", "Whole core, by assembly") : L("Bütün core, pin pin", "Whole core, pin by pin")} (${g[0]} … ${g.at(-1)})`;
const stepName = (r: Run, n: number) => { const b = r.res?.steps[n]?.base.get("BURNUP")?.nums[0]; return `${L("adım", "step")} ${n}${b === undefined ? "" : ` (${format(b, 4)} MWd/kgU)`}`; };
const binName = (d: Det, dim: DetDim, n: number) => { const g = d.grids[dim]?.[n - 1]; return g ? `${format(g.lo, 3)} – ${format(g.hi, 3)}${DIM_NAMES[dim][1] ? ` ${DIM_NAMES[dim][1]}` : ""}` : String(n); };
// Responses are different things, so they are not added up by themselves.
const picked = (d: Det, plane: Plane) => Object.fromEntries(others(d, plane).map((x) => { const n = mapView.pick[x] ?? (x === "REA" ? 1 : 0); return [x, n <= d.size[x] ? n : 0]; })) as Partial<Record<DetDim, number>>;
const place = (m: Mapped, c: MapCell) => `${c.of === undefined ? "" : `${c.of} · `}${m.whole ? "" : m.plane === "lat" || m.plane === "hex" || m.plane === "xy" ? L(`sütun ${c.i}, satır ${c.j}`, `column ${c.i}, row ${c.j}`) : ""}${m.plane === "lat" ? "" : `${!m.whole && (m.plane === "hex" || m.plane === "xy") ? " · " : ""}${m.plane === "yz" ? "y" : "x"} = ${format(c.x, 4)}, ${m.plane === "xz" || m.plane === "yz" ? "z" : "y"} = ${format(c.y, 4)} cm`}`;

function mapPage(): HTMLElement {
  drawnMap = undefined;
  const m = mapped();
  if (!m) return h("div", {}, waiting.size ? L("Detector dosyaları okunuyor…", "Reading the detector files…") : h("div", {},
    h("p", {}, runs.some((r) => r.visible && r.det.size) ? L("Bu koşulardaki detector'lar harita olarak çizilemiyor: x ve y yönünde (ya da lattice konumlarına göre) bin'leri olan bir detector gerekiyor.", "The detectors of these runs cannot be drawn as a map: a detector with bins along x and y (or over the positions of a lattice) is needed.") : L("Seçili koşularda detector dosyası (_det0.m) yok.", "The runs shown have no detector file (_det0.m).")),
    h("p", {}, L("Örnek: 7×7 assembly'lik bir core'da assembly güçleri. Sınırlar core'unki, sayı her yöndeki assembly sayısı:", "Example: assembly powers of a core of 7×7 assemblies. The limits are those of the core, the number is that of the assemblies each way:")), h("pre", {}, "det power dr -8 void\n    dx -75.25 75.25 7\n    dy -75.25 75.25 7")));
  const change = (v: Partial<MapView>) => { Object.assign(mapView, v); render(); };
  const dets = m.run.det.get(m.step)!, core = L("Bütün core", "Whole core");
  const items: Quantity[] = [...groups(dets).flatMap((g) => [false, true].map((whole): Quantity => ({ id: `det|${whole ? "asm" : "pins"}:${g[0]}`, label: groupName(g, whole), group: core, about: L(`${g.length} detector, koordinatlarına göre yan yana`, `${g.length} detectors, side by side at their coordinates`) }))),
    ...[...dets].filter(([, d]) => planes(d).length).map(([n]) => quantity(byId, `det|${n}`))];
  const choose = (det: string, back?: string) => change({ det, back, ...(back === undefined && mapView.back !== det ? { plane: undefined, pick: {}, layout: undefined } : {}) });
  const able = runs.filter((r) => r.visible && [...r.det.values()].some((x) => widest(x) !== undefined));
  const pick = h("button", { class: "pick", title: L("Detector seç", "Choose a detector"), onclick: () => picker(pick, items, (id) => choose(id.slice(4))) }, `${m.name} ▾`);
  const controls = h("div", { class: "row" }, h("b", {}, "Detector"), mapView.back !== undefined && !m.group && button(`← ${core}`, L("Bütün core haritasına dön", "Back to the map of the whole core"), () => choose(mapView.back!)), pick,
    able.length > 1 && select(L("Hangi koşu", "Which run"), m.run.id, able.map((r): [string, string] => [r.id, r.label]), (id) => change({ run: id })),
    m.steps.length > 1 && select(L("Hangi burnup adımı", "Which burnup step"), String(m.step), m.steps.map((n): [string, string] => [String(n), stepName(m.run, n)]), (n) => change({ step: Number(n) })),
    planes(m.det).length > 1 && select(L("Hangi yönden", "From which side"), m.plane, planes(m.det).map((p): [string, string] => [p, PLANE_NAMES[p]]), (p) => change({ plane: p as Plane })),
    m.list.length > 1 && select(L("Lattice dizilimi: sonuç dosyasında yazmaz, input'takini seç", "Layout of the lattice: the output file does not tell it, choose the one in the input"), String(mapView.layout ?? 0), m.list.map((l, i): [string, string] => [String(i), `${l.nx}×${l.ny} ${l.type === "1" ? L("kare", "square") : l.type === "2" ? "X-type hex" : "Y-type hex"}`]), (i) => change({ layout: Number(i) })),
    ...others(m.det, m.plane).map((d) => select(DIM_NAMES[d][0], String(picked(m.det, m.plane)[d]), [["0", `${DIM_NAMES[d][0]}: ${L("toplam", "sum")}`], ...Array.from({ length: m.det.size[d] }, (_, i): [string, string] => [String(i + 1), `${DIM_NAMES[d][0]}: ${binName(m.det, d, i + 1)}`])], (n) => change({ pick: { ...mapView.pick, [d]: Number(n) } }))),
    select(L("Kutularda ne yazsın", "What the cells show"), mapView.show, SHOWS, (s) => change({ show: s as Show })));
  const { map } = m, zero = map.cells.length - map.filled.length;
  if (!map.max || !map.min) return h("div", {}, controls, h("p", {}, L("Bu detector'ın bütün değerleri 0.", "All values of this detector are 0.")));
  const top = relative(map, map.max), low = relative(map, map.min), worst = map.filled.reduce((a, c) => Math.max(a, Math.abs(c.e / c.v)), 0);
  const stat = (name: string, value: string, about: string, title: string) => h("div", { class: "stat", title }, h("small", {}, name), h("b", {}, value), h("small", {}, about));
  const stats = h("div", { class: "stats" },
    stat("Peaking factor", withError(top.v, top.e), place(m, map.max), L("En yüksek kutu / kutuların ortalaması. Detector güç ya da fission sayıyorsa peaking factor budur; flux sayıyorsa flux'ınki.", "The highest cell over the mean of the cells. It is the power peaking factor when the detector scores power or fission; for flux, that of the flux.")),
    stat(L("En düşük / ortalama", "Lowest / mean"), withError(low.v, low.e), place(m, map.min), L("En düşük kutu / kutuların ortalaması", "The lowest cell over the mean of the cells")),
    stat(L("Kutu ortalaması", "Mean of the cells"), format(map.mean, 4), `${L(`${map.filled.length} kutu`, `${map.filled.length} cells`)}${zero ? L(`; 0 olan ${zero} kutu sayılmadı`, `; ${zero} cells with 0 left out`) : ""}`, L("Değeri 0 olan kutular (core dışı, guide tube) ortalamaya girmez", "Cells with the value 0 (outside the core, guide tubes) do not enter the mean")),
    stat(L("En büyük hata", "Largest error"), `${(100 * worst).toFixed(1)}%`, "1σ", L("Kutuların bağıl istatistik hatalarının en büyüğü", "The largest relative statistical error of the cells")));
  // What the numbers above hide.
  const notes = [
    m.group && L("Bir assembly'ye tıklayınca tek başına açılır.", "Click an assembly to open it alone."),
    m.whole && L("Assembly hataları pin hatalarından, pin'ler birbirinden bağımsız sayılarak hesaplandı; gerçek hata daha büyük olabilir.", "The errors of the assemblies come from those of their pins, taken as independent; the real error can be larger."),
    map.filled.length > 100 && map.max.e / map.max.v > 0.02 && L(`⚠ En yüksek kutunun hatası %${(100 * map.max.e / map.max.v).toFixed(1)}: bu kadar hatayla ${map.filled.length} kutunun en yükseği, gerçek peaking factor'den büyük çıkma eğilimindedir. Daha çok nötronla koş.`, `⚠ The error of the highest cell is ${(100 * map.max.e / map.max.v).toFixed(1)}%: with such errors the highest of ${map.filled.length} cells tends to come out above the real peaking factor. Run with more neutrons.`),
  ].filter((t): t is string => !!t);
  const box = h("div", { id: "map", class: m.group ? "open" : undefined }), tip = h("div", { id: "map-tip", hidden: true }), mark = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const w = Math.max(320, $("main").clientWidth - 28);
  const d = drawMap(map, mapView.show, theme(), Math.min(w, 1000), Math.max(340, Math.min(innerHeight - 190, 900)), m.title);
  drawnMap = { d, at: m };
  box.innerHTML = d.svg; // every text in it is escaped by drawMap()
  const svg = box.firstElementChild!;
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${L("Harita", "Map")}: ${m.title}. Peaking factor ${withError(top.v, top.e)}, ${place(m, map.max)}`);
  mark.setAttribute("fill", "none"); mark.setAttribute("stroke", theme().series[0]); mark.setAttribute("stroke-width", "2");
  svg.append(mark);
  box.addEventListener("pointermove", (e) => {
    const r = box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, c = d.cellAt(x, y);
    tip.hidden = !c;
    mark.setAttribute("d", c ? `M${d.toPx(c).map((p) => p.join(",")).join("L")}Z` : "");
    if (!c) return;
    const q = relative(map, c);
    tip.replaceChildren(h("div", { class: "tip-x" }, place(m, c)), ...(c.v === 0 ? [h("div", {}, L("0 (ortalamaya girmez)", "0 (not in the mean)"))] : [h("div", { class: "tip-row" }, h("b", {}, withError(q.v, q.e)), h("span", {}, L("ortalamaya göre", "relative to the mean"))), h("div", { class: "tip-row" }, h("b", {}, withError(c.v, c.e)), h("span", {}, L("değer", "value")))]));
    tip.style.left = `${x + 16 + tip.offsetWidth > w ? Math.max(0, x - tip.offsetWidth - 12) : x + 16}px`;
    tip.style.top = `${Math.max(0, y - tip.offsetHeight / 2)}px`;
  });
  if (m.group) box.addEventListener("click", (e) => { const r = box.getBoundingClientRect(), of = d.cellAt(e.clientX - r.left, e.clientY - r.top)?.of; if (of !== undefined) choose(of, `${m.whole ? "asm" : "pins"}:${m.group![0]}`); });
  box.addEventListener("pointerleave", () => { tip.hidden = true; mark.setAttribute("d", ""); });
  return h("div", {}, controls, stats, ...notes.map((t) => h("p", { class: "map-note" }, t)), h("div", { class: "map-stage" }, box, tip));
}

// ---------- summary and table ----------

function summary(): HTMLElement {
  const v = view, step = v?.step ?? -1, ref = runs.find((r) => r.id === v?.reference);
  const get = (r: Run, name: string, i = 0): Pt | undefined => { const s = r.res?.steps, b = s?.length ? s[step < 0 ? s.length - 1 : Math.min(step, s.length - 1)].base.get(name) : undefined; return b?.nums[i] === undefined ? undefined : { x: 0, y: b.nums[i], e: b.errs?.[i] }; };
  const text = (r: Run, name: string) => r.res?.steps.at(-1)?.base.get(name)?.text ?? "";
  const val = (p?: Pt, k = 1) => (p ? withError(p.y * k, p.e === undefined ? undefined : p.e * k) : "–");
  const kOf = (r: Run) => get(r, "IMP_KEFF") ?? get(r, "ANA_KEFF");
  const delta = (r: Run): string => {
    const a = kOf(r), b = ref && kOf(ref);
    if (r === ref) return L("referans", "reference");
    if (!a || !b) return "–";
    const d = transform("drho", [a], [b])[0];
    return `${withError(d.y, d.e)}${d.e && Math.abs(d.y) < 2 * d.e ? L(" · 2σ içinde, fark kanıtlanmış değil", " · within 2σ, not a proven difference") : ""}`;
  };
  const beta = (r: Run) => { const n = ["ADJ_IFP_IMP_BETA_EFF", "ADJ_NAUCHI_BETA_EFF", "ADJ_MEULEKAMP_BETA_EFF"].map((x) => get(r, x)).find((p) => p && p.y > 0); return val(n, 1e5); };
  const warn = (r: Run) => [
    r.res?.steps.length && get(r, "SIMULATION_COMPLETED")?.y === 0 ? L("koşu tamamlanmamış", "run not completed") : "", (get(r, "LOST_PARTICLES")?.y ?? 0) > 0 ? L(`${get(r, "LOST_PARTICLES")!.y} kayıp parçacık (geometriye bak)`, `${get(r, "LOST_PARTICLES")!.y} lost particles (check the geometry)`) : "", !r.files.res ? L("_res.m yok", "no _res.m") : !kOf(r) ? L("keff yok: koşu sürüyor ya da yarıda kalmış", "no keff: the run is still going or was cut short") : "",
  ].filter(Boolean).map((t) => `⚠ ${t}`).join(", ");
  const minutes = (r: Run) => { const t = r.res?.steps.at(-1)?.base.get("RUNNING_TIME")?.nums[0]; return t === undefined ? "–" : t < 1 ? `${Math.round(t * 60)} s` : t < 120 ? `${t.toFixed(1)} ${L("dk", "min")}` : `${(t / 60).toFixed(1)} ${L("sa", "h")}`; };
  const cols: [string, string, (r: Run) => string][] = [
    [RUN, "", (r) => r.label], ["keff", "IMP_KEFF ±1σ", (r) => val(kOf(r))], ["ρ (pcm)", L("Reaktivite, (k−1)/k", "Reactivity, (k−1)/k"), (r) => { const k = kOf(r); return k ? val(rho(k)) : "–"; }],
    ...(runs.length > 1 ? [["Δρ (pcm)", L("Referans koşuya göre fark", "Difference from the reference run"), delta] as [string, string, (r: Run) => string]] : []),
    ["β_eff (pcm)", L("IFP, yoksa Nauchi ya da Meulekamp", "IFP, otherwise Nauchi or Meulekamp"), beta], ["Λ (s)", "Generation time, IFP", (r) => val(get(r, "ADJ_IFP_GEN_TIME"))],
    ["Burnup (MWd/kgU)", L("Seçili adımda", "At the chosen step"), (r) => { const b = get(r, "BURNUP"); return b ? format(b.y) : "–"; }], [L("Adım", "Steps"), L("Burnup adımı sayısı", "Number of burnup steps"), (r) => String(r.res?.steps.length ?? 0)],
    [L("Nötron × aktif + inaktif", "Neutrons × active + inactive"), "set pop", (r) => [get(r, "POP"), get(r, "CYCLES"), get(r, "SKIP")].map((p) => (p ? format(p.y) : "?")).reduce((a, b, i) => a + (i === 1 ? " × " : " + ") + b)],
    [L("Süre", "Time"), "", minutes], [L("Kütüphane", "Library"), "", (r) => text(r, "XS_DATA_FILE_PATH").split("/").pop()!], [L("Durum", "Status"), "", (r) => warn(r) || "✓"],
  ];
  const max = Math.max(1, ...runs.map((r) => r.res?.steps.length ?? 0));
  return h("div", {}, h("div", { class: "row" }, max > 1 && v && select(L("Hangi burnup adımı", "Which burnup step"), String(v.step), [["-1", L("son adım", "last step")], ...Array.from({ length: max }, (_, i): [string, string] => [String(i), `${L("adım", "step")} ${i}`])], (s) => { v.step = Number(s); render(); }), h("small", {}, L("± değerleri 1σ.", "± values are 1σ."))),
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ...cols.map(([n, t]) => h("th", { title: t }, n)))), h("tbody", {}, ...runs.map((r) => h("tr", {}, ...cols.map(([, , f]) => h("td", {}, f(r)))))))));
}

// One table per chart: X, then value and σ of every line.
type Cell = number | string | undefined;
function columns(i: number): { head: string[]; rows: Cell[][] } {
  // Where X has an error or comes twice, every point gets its own row.
  if (shown[i].some((s) => s.scatter || s.pts.some((q) => q.ex) || new Set(s.pts.filter((q) => Number.isFinite(q.y)).map((q) => q.x)).size < s.pts.filter((q) => Number.isFinite(q.y)).length)) {
    const p = view!.panels[i], x = axisLabel(view!.x, byId, paramName) + sumNote(view!.x);
    return { head: [L("Eğri", "Line"), L("Nokta", "Point"), x, `σ ${x}`, titleOf(p), `σ ${titleOf(p)}`], rows: shown[i].flatMap((s) => s.pts.filter((q) => Number.isFinite(q.x + q.y)).map((q): Cell[] => [labelOf(s, p), q.tag, q.x, q.ex, q.y, q.e])) };
  }
  const p = view!.panels[i], xs = [...new Set(shown[i].flatMap((s) => s.pts.filter((q) => Number.isFinite(q.y)).map((q) => q.x)))].sort((a, b) => a - b);
  const maps = shown[i].map((s) => new Map(s.pts.filter((q) => Number.isFinite(q.y)).map((q) => [q.x, q])));
  const sigma = shown[i].map((s) => s.pts.some((q) => q.e !== undefined));
  return { head: [axisLabel(view!.x, byId, paramName), ...shown[i].flatMap((s, k) => { const n = shown[i].length > 1 ? `${labelOf(s, p)}` : titleOf(p); return sigma[k] ? [n, `σ ${n}`] : [n]; })], rows: xs.map((x) => [x, ...maps.flatMap((m, k) => (sigma[k] ? [m.get(x)?.y, m.get(x)?.e] : [m.get(x)?.y]))]) };
}
function table(): HTMLElement {
  if (!view) return h("div", {}, L("Veri yok.", "No data."));
  return h("div", {}, ...view.panels.map((p, i) => {
    const { head, rows } = columns(i);
    return h("section", {}, h("h3", {}, titleOf(p)), h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ...head.map((t) => h("th", {}, t)))), h("tbody", {}, ...rows.slice(0, 1000).map((r) => h("tr", {}, ...r.map((v) => h("td", {}, v === undefined ? "" : typeof v === "string" ? v : format(v, 7)))))))), rows.length > 1000 ? h("small", {}, L(`İlk 1000 satır; tamamı (${rows.length}) CSV'de.`, `First 1000 rows; all ${rows.length} are in the CSV.`)) : undefined);
  }));
}

async function exportAs(kind: string): Promise<void> {
  if (!kind || (tab === "map" ? !drawnMap : !view)) return;
  const save = (name: string, data: string, base64 = false) => host.postMessage({ type: "save", name, data, base64 });
  if (tab === "map") {
    const { at: m } = drawnMap!, file = `${L("harita", "map")}-${m.group ? `core-${m.whole ? "assembly" : "pin"}` : m.name}`;
    if (kind === "csv") {
      const side = m.plane === "xz" || m.plane === "yz" ? "z" : "y", first = m.plane === "yz" ? "y" : "x", space = m.plane !== "lat";
      const head = [...(m.group ? ["detector"] : []), L("sütun", "column"), L("satır", "row"), ...(space ? [`${first} (cm)`, `${side} (cm)`] : []), L("değer", "value"), "σ", L("ortalamaya göre", "relative to the mean"), L("σ (ortalamaya göre)", "σ (relative to the mean)")];
      return save(`${file}.csv`, [head.join(","), ...m.map.cells.map((c) => { const q = relative(m.map, c); return [...(m.group ? [c.of] : []), c.i, c.j, ...(space ? [c.x, c.y] : []), c.v, c.e, q.v, q.e].join(","); })].join("\n") + "\n");
    }
    const pic = drawMap(m.map, mapView.show, LIGHT, 900, 800, m.title);
    return kind === "svg" ? save(`${file}.svg`, pic.svg) : save(`${file}.png`, await png(pic.svg, pic.width, pic.height), true);
  }
  const v = view!;
  if (kind === "csv") {
    const cell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    return save(L("sonuc.csv", "results.csv"), v.panels.map((_, i) => { const { head, rows } = columns(i); return [head.map(cell).join(","), ...rows.map((r) => r.map((v) => (typeof v === "string" ? cell(v) : v ?? "")).join(","))].join("\n"); }).join("\n\n") + "\n");
  }
  // Narrow enough that the letters are still readable at the width of a page.
  const w = 680, height = Math.max(420, 250 * v.panels.length + 60), { svg } = draw(spec(), LIGHT, w, height);
  if (kind === "svg") return save(L("sonuc.svg", "results.svg"), svg);
  save(L("sonuc.png", "results.png"), await png(svg, w, height, 4), true);
}
// Several times the size, for print.
async function png(svg: string, w: number, height: number, times = 3): Promise<string> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const c = h("canvas", { width: w * times, height: height * times }), g = c.getContext("2d")!;
  g.scale(times, times);
  g.drawImage(img, 0, 0);
  return c.toDataURL("image/png").split(",")[1];
}

// ---------- start ----------

window.addEventListener("message", ({ data: m }) => {
  if (m.type === "runs") {
    // More runs join the ones already here.
    const state = host.getState(), first = !runs.length, same = first && state?.ids.some((id) => m.runs.some((r: Info) => r.id === id));
    saved = m.views ?? saved;
    look = { ...LOOK, ...m.look };
    setRuns(m.runs, first ? (same ? state : undefined) : { ids: [], paramName: paramName === RUN ? nameRuns(m.runs).paramName : paramName, kept: {}, tab });
    if (same && state) openTab(state.tab);
  } else if (m.type === "text") arrived(m.path, m.text);
  else if (m.type === "changed") read(m.paths, true);
  else if (m.type === "views") { saved = m.views; renderTop(); }
  else if (m.type === "note") say(m.text);
});
setupBoxes();
setupMouse();
let timer = 0;
new ResizeObserver(() => { cancelAnimationFrame(timer); timer = requestAnimationFrame(() => { if (tab === "chart" && view) redraw(); else if (tab === "map" && !openMenu() && !pickerBox) $("other-tab").replaceChildren(mapPage()); }); }).observe($("main"));
new MutationObserver(() => { if (view || tab === "map") render(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
render();
host.postMessage({ type: "ready" });
