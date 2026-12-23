// Results page: reading output files, finding runs, and the numbers it shows.
// Every value here is made up.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { draw, LIGHT, LOOK, toPx, toValue, type Look } from "../editors/vscode/src/results/chart.mts";
import { findRuns } from "../editors/vscode/src/results/find.mts";
import { drawMap, groups, joined, layouts, mapOf, planes, relative, widest } from "../editors/vscode/src/results/map.mts";
import { crossings, fit, peak, rho, withError } from "../editors/vscode/src/results/math.mts";
import { catalogue, consecutive, load, nameRuns, presets, series, summed, type Issue, type Panel, type Run, type View } from "../editors/vscode/src/results/model.mts";
import { parseDep, parseDet, parseHis, parseRes } from "../editors/vscode/src/results/parse.mts";

const test = (name: string, f: () => void) => { f(); console.log(`ok   ${name}`); };
const near = (a: number | undefined, b: number, tol = 1e-9) => assert.ok(a !== undefined && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

const step = (k: number, bu: number) => `
% Increase counter:

if (exist('idx', 'var'));
  idx = idx + 1;
else;
  idx = 1;
end;

% Burnup:

BURNUP                    (idx, [1:   2]) = [  ${bu.toExponential(5)}  ${bu.toExponential(5)} ];

% Criticality eigenvalues:

IMP_KEFF                  (idx, [1:   2]) = [  ${k.toExponential(5)} 0.00010 ];
`;
const dir = mkdtempSync(join(tmpdir(), "sonuc-"));
const put = (path: string, text: string) => { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), text); };
const runs = (paths: string[], text: (id: string) => string): Run[] => {
  const infos = findRuns(paths.map((p) => join(dir, p))).runs, names = nameRuns(infos);
  return infos.map((r, i) => {
    const run: Run = { ...r, auto: { label: names.labels[i] }, label: names.labels[i], param: names.params[i], visible: true, his: new Map(), det: new Map() };
    load(run, r.files.res!, text(r.id));
    return run;
  });
};
const panel = (p: Partial<Panel> = {}): Panel => ({ ys: ["res|IMP_KEFF|0"], transform: "value", log: false, fit: 0, lines: [], ...p });
const view = (v: Partial<View>): View => ({ x: "res|BURNUP|0", perRun: false, step: -1, join: false, relative: false, xLog: false, sigma: 1, lines: [], panels: [], ...v });

try {
  test("_res.m: steps, value and absolute error", () => {
    const r = parseRes(step(1.1, 0) + step(0.9, 10));
    assert.equal(r.steps.length, 2);
    near(r.steps[0].base.get("IMP_KEFF")!.nums[0], 1.1);
    near(r.steps[0].base.get("IMP_KEFF")!.errs![0], 1.1e-4);
    assert.deepEqual(r.steps[1].base.get("BURNUP")!.nums, [10, 10]); // two values, not a value and its error
  });
  test("a half written _res.m does not break the page", () => {
    const text = step(1.1, 0) + step(0.9, 10);
    for (let n = 0; n < text.length; n += 7) parseRes(text.slice(0, n));
    assert.equal(parseRes(text.slice(0, text.length - 20)).steps[0].base.get("IMP_KEFF")!.nums[0], 1.1);
  });
  test("_his0.m: inactive generations and running mean", () => {
    const h = parseHis("HIS_IMP_KEFF = [\n 1 1.0 1.0 0.0\n 2 1.2 1.1 0.1\n% ----- Begin active cycles -----\n 1 1.1 1.1 0.0\n];\n");
    assert.equal(h.inactive, 2);
    assert.equal(h.vars.get("HIS_IMP_KEFF")!.rows.length, 3);
  });
  test("_det0.m: bins and energy grid", () => {
    const d = parseDet("DETflux = [\n 1 1 1 1 1 1 1 1 1 1 2.0E+00 0.01\n 2 2 1 1 1 1 1 1 1 1 4.0E+00 0.02\n];\n\nDETfluxE = [\n 1.0E-09 1.0E-06 5.0E-07\n 1.0E-06 2.0E+01 1.0E+01\n];\n").get("flux")!;
    assert.equal(d.size.E, 2);
    near(d.grids.E![1].hi, 20);
  });

  for (const c of [500, 1000, 1500]) put(`bor/${c} ppm/pwr_res.m`, step(1, 0));
  const k = (c: number) => 1 / (1 - (15000 - 10 * c) * 1e-5); // ρ falls 10 pcm per ppm
  const scan = runs(["bor"], (id) => step(k(Number(/(\d+) ppm/.exec(id)![1])), 0));
  test("folder scan: names and values come from the folder names, in order", () => {
    assert.deepEqual(scan.map((r) => r.label), ["500 ppm", "1000 ppm", "1500 ppm"]);
    assert.deepEqual(scan.map((r) => r.param), [500, 1000, 1500]);
    assert.equal(nameRuns(scan).paramName, "Bor (ppm)");
  });
  test("parameter scan: one point per run, slope in pcm/ppm", () => {
    const s = series(view({ x: "run" }), panel({ transform: "rho" }), scan);
    assert.equal(s.length, 1);
    near(fit(s[0].pts, 1)!.coef[1], -10, 1e-4);
  });
  test("difference to the reference run; the reference itself is exactly 0", () => {
    const pts = series(view({ x: "run", reference: scan[0].id }), panel({ transform: "drho" }), scan)[0].pts;
    assert.equal(pts[0].y, 0);
    assert.equal(pts[0].e, undefined);
    near(pts[1].y, -5000, 1e-3);
    near(pts[1].e, Math.hypot(rho({ x: 0, y: k(500), e: k(500) * 1e-4 }).e!, rho({ x: 0, y: k(1000), e: k(1000) * 1e-4 }).e!), 1e-3);
  });

  put("c/cycle1/a_res.m", ""); put("c/cycle2/a_res.m", "");
  const cycles = runs(["c"], (id) => (id.includes("cycle1") ? step(1.1, 0) + step(0.9, 10) : step(1.1, 10) + step(0.9, 20)));
  test("cycles that follow each other are joined, with a gap between them", () => {
    assert.ok(consecutive(cycles) && !consecutive(scan));
    assert.equal(presets(cycles, new Map(catalogue(cycles).map((q) => [q.id, q])))[0].view.join, true);
    const pts = series(view({ join: true }), panel(), cycles)[0].pts;
    assert.deepEqual(crossings(pts, 1).map((c) => Math.round(c.x * 1e6) / 1e6), [5, 15]); // not at the jump
  });
  test("each cycle from its own start", () => {
    assert.deepEqual(series(view({ relative: true }), panel(), cycles).map((s) => s.pts.map((p) => p.x)), [[0, 10], [0, 10]]);
  });
  test("a crossing carries the error of k divided by the slope", () => {
    const [c] = crossings([{ x: 0, y: 1.1, e: 0.001 }, { x: 10, y: 0.9, e: 0.001 }], 1);
    near(c.x, 5); near(c.e, Math.hypot(0.0005, 0.0005) / 0.02);
  });
  test("one output file or one input finds only its own run", () => {
    put("iki/a_res.m", ""); put("iki/a_dep.m", ""); put("iki/b_res.m", "");
    assert.deepEqual(findRuns([join(dir, "iki/a_dep.m")]).runs.map((r) => r.name), ["a"]);
    assert.deepEqual(findRuns([join(dir, "iki/b")]).runs.map((r) => r.name), ["b"]);
    assert.ok(findRuns([join(dir, "iki/a")]).runs[0].files.dep);
  });

  // Every quantity on either axis. Made-up detectors: pow and flx on a 2×2 lattice, spec in 3 energies, one in a single bin.
  const row = (lat: number, e: number, v: number) => ` 1 ${e} 1 1 1 ${lat} 1 1 1 1 ${v} 0.01`;
  const det = (name: string, rows: string[]) => `DET${name} = [\n${rows.join("\n")}\n];\n`;
  put("d/a_res.m", ""); for (const n of [0, 1, 2]) put(`d/a_det${n}.m`, ""); put("d/a_his0.m", "");
  const burnt = runs(["d"], () => step(1.2, 0) + step(1.1, 5) + step(1.0, 10));
  const only = burnt[0];
  for (const n of [0, 1, 2]) only.det.set(n, parseDet(det("pow", [1, 2, 3, 4].map((i) => row(i, 1, i * (n + 1)))) + det("flx", [4, 3, 2, 1].map((i) => row(i, 1, 100 * i))) + det("spec", [1, 2, 3].map((e) => row(1, e, e))) + det("one", [row(1, 1, 7 + n)])));
  only.his.set(0, parseHis("HIS_IMP_KEFF = [\n 1 1.0 1.0 0.0\n 2 1.2 1.1 0.1\n% ----- Begin active cycles -----\n 1 1.1 1.1 0.0\n];\nHIS_ENTR_SPT = [\n 1 5 5 0\n 2 6 5.5 0\n 1 7 7 0\n];\n"));
  const K = "res|IMP_KEFF|0", BU = "res|BURNUP|0", pair = (x: string, y: string, v: Partial<View> = {}, list = burnt) => {
    const issues: Issue[] = [], p = panel({ ys: [y] }), w = view({ x, panels: [p], ...v }), s = series(w, p, list, issues);
    return { s, pts: s[0]?.pts ?? [], issues, w };
  };
  test("detector against burnup, and on X: the bins are added, with their error", () => {
    const y = pair(BU, "det|pow"), x = pair("det|pow", K);
    assert.deepEqual(y.pts.map((p) => [p.x, p.y]), [[0, 10], [5, 20], [10, 30]]);
    near(y.pts[0].e, 0.01 * Math.sqrt(1 + 4 + 9 + 16));
    assert.deepEqual(x.pts.map((p) => [p.x, p.y]), [[10, 1.2], [20, 1.1], [30, 1.0]]);
    near(x.pts[0].ex, y.pts[0].e!);
    assert.ok(summed(x.w, "det|pow", burnt) && !y.issues.length && !x.issues.length && !x.s[0].scatter);
  });
  test("two detectors with the same bins: bin by bin, whatever their order in the file", () => {
    const r = pair("det|pow", "det|flx");
    assert.deepEqual(r.pts.map((p) => [p.x, p.y]), [[3, 100], [6, 200], [9, 300], [12, 400]]);
    assert.ok(r.s[0].scatter && !summed(r.w, "det|pow", burnt));
    assert.deepEqual(pair("det|pow", "det|flx", { sum: true }).pts.map((p) => [p.x, p.y]), [[10, 1000], [20, 1000], [30, 1000]]);
  });
  test("what does not match is not drawn, says why and how to draw it", () => {
    const reason = (x: string, y: string) => { const r = pair(x, y); assert.equal(r.pts.length, 0, `${x} ${y}`); assert.equal(r.issues.length, 1); return r.issues[0]; };
    const bins = reason("det|pow", "det|spec");
    assert.match(bins.why, /bin'ler tutmuyor.*4.*3/);
    assert.equal(pair("det|pow", "det|spec", bins.fix as Partial<View>).pts.length, 3);
    assert.equal(reason(BU, "his|HIS_IMP_KEFF|0|v").fix?.x, "gen");
    assert.equal(reason("bin:Z", "det|pow").fix?.x, "bin:LAT");
    assert.equal(reason("bin:E", K).fix?.x, BU);
    assert.match(reason(BU, "det|none").why, /bu detector bu koşuda yok/);
    assert.match(pair("run", "det|pow", {}, scan).issues[0].why, /_det dosyası yok/);
    only.det.delete(2);
    try { const r = reason("det|pow", K); assert.match(r.why, /X'te 2, Y'de 3/); assert.ok(r.fix?.perRun); } finally { only.det.set(2, only.det.get(1)!); }
  });
  test("an axis of a detector and the generations can be on Y", () => {
    const a = pair("bin:LAT", "det|pow", { step: 0 }).pts, b = pair("det|pow", "bin:LAT", { step: 0 }).pts;
    assert.deepEqual(b.map((p) => [p.y, p.x, p.ex]), a.map((p) => [p.x, p.y, p.e]));
    assert.deepEqual(pair("his|HIS_IMP_KEFF|0|v", "gen").pts.map((p) => [p.x, p.y]), [[1, 1], [1.2, 2], [1.1, 3]]);
    assert.deepEqual(pair("his|HIS_IMP_KEFF|0|v", "his|HIS_ENTR_SPT|0|v").pts.map((p) => [p.x, p.y]), [[1, 5], [1.2, 6], [1.1, 7]]);
  });
  test("ready views: each one draws, and only where its results exist", () => {
    const listed = (list: Run[]) => presets(list, new Map(catalogue(list).map((q) => [q.id, q])));
    const check = (list: Run[]) => { for (const p of listed(list)) for (const q of p.view.panels) { const issues: Issue[] = []; assert.ok(series(p.view, q, list, issues).length && !issues.length, `${p.name}: ${JSON.stringify(issues)}`); } };
    for (const m of only.det.values()) m.set("ax", parseDet(det("ax", [1, 2, 3, 4].map((z) => ` 1 1 1 1 1 1 1 ${z} 1 1 ${z} 0.01`))).get("ax")!);
    only.dep = parseDep(`BU = [ 0 5 10 ];\nDAYS = [ 0 50 100 ];\n`.replace(/ = \[ (.*) \]/g, " = [\n $1\n]") + "NAMES = [\n'U235  '\n'Pu239 '\n'Xe135 '\n];\nTOT_MASS = [\n 3 2 1\n 0.1 1 2\n 0.1 0.2 0.2\n];\nTOT_ADENS = [\n 3 2 1\n 0.1 1 2\n 0.1 0.2 0.2\n];\n");
    only.files.dep = "d/a_dep.m";
    const names = listed(burnt).map((p) => p.name);
    for (const n of ["keff – burnup", "Reaktivite – burnup", "Uranyum ve plütonyum kütlesi", "Xe-135 ve Sm-149", "Eksenel dağılım (z)", "Lattice konumlarına göre dağılım", "İki detector, bin bin", "Detector – burnup", "Yakınsama"]) assert.ok(names.includes(n), `${n}: ${names}`);
    check(burnt); check(scan); check(cycles);
    assert.deepEqual(listed(scan).map((p) => p.name), ["Parametre taraması", "Referansa göre Δρ"]);
    assert.equal(new Set(names).size, names.length);
  });
  test("one detector per height becomes a profile along z, per cm where the heights differ", () => {
    const at = (n: string, lo: number, hi: number, v: number) => det(n, [` 1 1 1 1 1 1 1 1 1 1 ${v} 0.01`]) + `DET${n}Z = [\n ${lo} ${hi} ${(lo + hi) / 2}\n];\n`;
    const m = parseDet(at("ax3", 6, 10, 8) + at("ax1", 0, 2, 2) + at("ax2", 2, 6, 12)), name = "ax1 … ax3";
    assert.deepEqual([...m.keys()], [name, "ax3", "ax1", "ax2"]);
    const run = { ...only, res: undefined, dep: undefined, his: new Map(), det: new Map([[0, m]]) } as Run, list = [run];
    const p = presets(list, new Map(catalogue(list).map((q) => [q.id, q]))).find((q) => q.name === "Eksenel dağılım (z)")!;
    const pts = series(p.view, p.view.panels[0], list)[0].pts;
    assert.deepEqual(pts.map((q) => [q.x, q.y]), [[1, 1], [4, 3], [8, 2]]);
    near(pts[1].e, 0.03);
    // Two over each other, or only two: left as they are.
    assert.equal(parseDet(at("ax1", 0, 2, 1) + at("ax2", 1, 3, 1) + at("ax3", 3, 4, 1)).size, 3);
    assert.equal(parseDet(at("ax1", 0, 2, 1) + at("ax2", 2, 3, 1)).size, 2);
  });
  test("no pair of quantities breaks the page or stays empty without a reason", () => {
    const all = [...catalogue(burnt).map((q) => q.id), "step", "run", "gen", "bin:E", "bin:LAT", "bin:Z"];
    let drawn = 0;
    for (const x of all) for (const y of all) for (const v of [{}, { perRun: true }, { sum: true }, { relative: true }]) {
      const r = pair(x, y, v);
      assert.ok(r.pts.length || r.issues.length, `${x} ${y} ${JSON.stringify(v)}`);
      if (r.pts.length) { drawn++; assert.ok(!/NaN|Infinity|undefined/.test(draw({ xLabel: "x", xLog: false, sigma: 1, xLines: [], panels: [{ title: "", log: false, lines: [], series: r.s.map((q) => ({ ...q, label: "a", slot: 0 })) }] }, LIGHT, 600, 400).svg), `${x} ${y}`); }
    }
    assert.ok(drawn > 200, String(drawn));
  });
  test("an error on X counts in the crossing and in the slope", () => {
    near(crossings([{ x: 0, y: 1.1, ex: 1 }, { x: 10, y: 0.9, ex: 1 }], 1)[0].e, Math.hypot(0.5, 0.5));
    const line = [1, 2, 3, 4].map((x) => ({ x, y: 2 * x, e: 0.1 }));
    assert.ok(fit(line.map((p) => ({ ...p, ex: 0.2 })), 1)!.slopeErr! > 3 * fit(line, 1)!.slopeErr!);
  });
  test("difference of two detectors from the reference is taken bin by bin", () => {
    const p = panel({ ys: ["det|flx"], transform: "diff" }), pts = series(view({ x: "det|pow", panels: [p], reference: only.id }), p, burnt)[0].pts;
    assert.deepEqual(pts.map((q) => q.y), [0, 0, 0, 0]);
  });

  // A mesh detector as Serpent writes it: X changes fastest.
  const mesh = (name: string, nx: number, ny: number, half: number, f: (i: number, j: number) => [number, number]) => {
    const rows = Array.from({ length: nx * ny }, (_, n) => { const i = n % nx, j = Math.floor(n / nx), [v, e] = f(i, j); return ` ${n + 1} 1 1 1 1 1 1 1 ${j + 1} ${i + 1} ${v} ${e}`; });
    const grid = (d: string, n: number) => `DET${name}${d} = [\n${Array.from({ length: n }, (_, i) => ` ${-half + (2 * half * i) / n} ${-half + (2 * half * (i + 1)) / n} ${-half + (2 * half * (i + 0.5)) / n}`).join("\n")}\n];\n`;
    return `DET${name} = [\n${rows.join("\n")}\n];\n${grid("X", nx)}${grid("Y", ny)}`;
  };
  test("map: cells at their coordinates, empty ones out of the mean, peaking factor with its error", () => {
    const d = parseDet(mesh("core", 3, 3, 30, (i, j) => (i !== 1 && j !== 1 ? [0, 0] : i === 1 && j === 1 ? [4, 0.01] : i === 2 ? [2, 0.02] : [1, 0.02]))).get("core")!;
    assert.deepEqual(planes(d), ["xy"]);
    const m = mapOf(d, "xy");
    assert.equal(m.cells.length, 9);
    assert.equal(m.filled.length, 5);
    near(m.mean, 9 / 5);
    assert.deepEqual([m.max!.i, m.max!.j, m.max!.x, m.max!.y], [2, 2, 0, 0]);
    const right = m.filled.find((c) => c.v === 2)!; // the first index of the mesh is y, the last x
    assert.deepEqual([right.x, right.y], [20, 0]);
    // F = 5a/(a+b), with a and b independent: dF = 5·hypot(b·σa, a·σb)/(a+b)²
    const sa = 0.04, sb = Math.sqrt(0.04 ** 2 + 3 * 0.02 ** 2), top = relative(m, m.max!);
    near(top.v, 4 / 1.8);
    near(top.e, (5 * Math.hypot(5 * sa, 4 * sb)) / 81);
    const pic = drawMap(m, "rel", LIGHT, 700, 600, "<b>a & b</b>"), [[x0, y0], , [x1, y1]] = pic.toPx(right);
    assert.equal(pic.cellAt((x0 + x1) / 2, (y0 + y1) / 2), right);
    assert.equal(pic.cellAt(1, 1), undefined);
    assert.ok(pic.svg.includes(">2.222<") && !pic.svg.includes("<b>") && !/NaN|Infinity/.test(pic.svg));
  });
  test("map: cells that are all the same but for rounding still draw", () => {
    const m = mapOf(parseDet(mesh("p", 3, 3, 1, (i, j) => [1 + (i + j) / 7, 0.006])).get("p")!, "xy");
    assert.equal(drawMap(m, "err", LIGHT, 700, 600, "").svg.split(">0.60<").length - 1, 9);
  });
  test("map: detectors of the assemblies join into the whole core, a second set over them does not mix in", () => {
    // Two assemblies side by side, each 2×2 pins, of flux (f) and power (p); q has other pins, far has other z.
    const at = (name: string, x: number, v: number) => mesh(name, 2, 2, 1, (i, j) => [i === 0 && j === 0 ? 0 : v, 0.1]).replace(new RegExp(`(DET${name}X = \\[)([^\\]]*)`), (_, a, b) => a + b.replace(/-?[\d.]+/g, (t: string) => String(Number(t) + x)));
    const dets = parseDet(at("p1", -1, 1) + at("f1", -1, 5) + at("p2", 1, 2) + at("f2", 1, 6) + mesh("q", 5, 5, 1, () => [1, 0.1]));
    assert.deepEqual(groups(dets), [["p1", "p2"], ["f1", "f2"]]);
    const pins = joined(dets, ["p1", "p2"], {}, false), whole = joined(dets, ["p1", "p2"], {}, true);
    assert.deepEqual([pins.cells.length, pins.filled.length, pins.frames!.length], [8, 6, 2]);
    near(pins.mean, 1.5);
    assert.deepEqual([pins.box.x0, pins.box.x1, pins.max!.of], [-2, 2, "p2"]);
    assert.deepEqual(whole.cells.map((c) => [c.of, c.x, c.v]), [["p1", -1, 3], ["p2", 1, 6]]);
    near(whole.cells[0].e, 0.1 * Math.sqrt(3));
  });
  test("map: the core is chosen before one assembly; bins that are left over are summed or picked", () => {
    const dets = parseDet(mesh("a1", 17, 17, 10, () => [1, 0.1]) + mesh("core", 7, 7, 75, () => [1, 0.1]) + "DETflux = [\n 1 1 1 1 1 1 1 1 1 1 2 0.01\n];\n");
    assert.equal(widest(dets), "core");
    assert.deepEqual(planes(dets.get("flux")!), []);
    const two = parseDet("DETp = [\n" + [1, 2].flatMap((e) => [1, 2].flatMap((y) => [1, 2].map((x) => ` 1 ${e} 1 1 1 1 1 1 ${y} ${x} ${e * 10} 0.1`))).join("\n") + "\n];\n").get("p")!;
    assert.deepEqual(mapOf(two, "xy").cells.map((c) => c.v), [30, 30, 30, 30]);
    near(mapOf(two, "xy").cells[0].e, Math.hypot(1, 2));
    assert.deepEqual(mapOf(two, "xy", { E: 2 }).cells.map((c) => c.v), [20, 20, 20, 20]);
  });
  test("map: lattice positions, first row at the bottom; hex mesh from its centres; no map of a round mesh", () => {
    const lat = parseDet("DETp = [\n" + Array.from({ length: 9 }, (_, n) => ` 1 1 1 1 1 ${n + 1} 1 1 1 1 ${n + 1} 0.1`).join("\n") + "\n];\n").get("p")!;
    assert.deepEqual(planes(lat), ["lat"]);
    assert.deepEqual(layouts(9).slice(0, 3).map((l) => l.type), ["1", "2", "3"]);
    assert.deepEqual(layouts(12)[0], { type: "1", nx: 4, ny: 3 });
    const last = mapOf(lat, "lat").max!;
    assert.deepEqual([last.i, last.j, last.x, last.y], [3, 3, 2, 2]);
    const hex = (turn: boolean) => parseDet("DEThx = [\n" + Array.from({ length: 9 }, (_, n) => ` 1 1 1 1 1 1 1 1 ${Math.floor(n / 3) + 1} ${(n % 3) + 1} ${n + 1} 0.1`).join("\n") + "\n];\nDEThxCOORD = [\n"
      + Array.from({ length: 9 }, (_, n) => { const a = [2 * (Math.floor(n / 3) + (n % 3) / 2), (n % 3) * Math.sqrt(3)]; return (turn ? a.reverse() : a).join(" "); }).join("\n") + "\n];\n").get("hx")!;
    for (const turn of [false, true]) {
      const h = hex(turn), m = mapOf(h, "hex");
      assert.deepEqual(planes(h), ["hex"]);
      // Neighbours share a side: the flats are one pitch (2) apart.
      const xs = m.cells[0].pts.map((p) => p[turn ? 1 : 0]);
      near(Math.max(...xs) - Math.min(...xs), 2, 1e-6);
    }
    assert.deepEqual(planes(parseDet("DETc = [\n" + [1, 2].flatMap((y) => [1, 2].map((x) => ` 1 1 1 1 1 1 1 1 ${y} ${x} 1 0.1`)).join("\n") + "\n];\nDETcR = [\n 0 1 0.5\n 1 2 1.5\n];\n").get("c")!), []);
  });

  test("chart: untrusted names are escaped, pixels and values agree on a log axis", () => {
    const d = draw({ xLabel: "x", xLog: true, sigma: 1, xLines: [], legend: true, title: "<script>", panels: [{ title: "a & <b>", log: false, lines: [{ v: 1, name: "<i>" }], series: [{ key: '"><x', label: "<img>", slot: 0, pts: [{ x: 0.1, y: 1, e: 0.1 }, { x: 100, y: 2, e: 0.1 }] }] }] }, LIGHT, 800, 400);
    assert.ok(!/<(script|img|i|b|x)[\s>]/.test(d.svg));
    assert.ok(!/NaN|Infinity/.test(d.svg));
    near(toValue(d.x, toPx(d.x, 3)), 3, 1e-9);
  });
  test("highest and lowest point, those within the error of it, and which way a line is crossed", () => {
    const pts = [{ x: 0, y: 1, e: 0.01 }, { x: 1, y: 3, e: 0.1 }, { x: 2, y: 2.9, e: 0.1 }, { x: 3, y: NaN }, { x: 4, y: 0.5, e: 0.01 }];
    assert.deepEqual([peak(pts)!.p.x, peak(pts)!.ties, peak(pts, true)!.p.x, peak(pts, true)!.ties, peak([])], [1, 1, 4, 0, undefined]);
    assert.deepEqual(crossings([{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 0 }], 1).map((c) => [c.x, c.down]), [[0.5, false], [1.5, true]]);
  });
  test("chart: title, axis names and marks; the hint gives way to a title", () => {
    const d = (title?: string) => draw({ xLabel: "z (cm)", xLog: false, sigma: 0, xLines: [], title, hint: "ipucu", panels: [{ title: "Güç ".repeat(60), log: false, lines: [], marks: [{ x: 2, y: 5, slot: 0, text: "tepe", side: "above" }], series: [{ key: "a", label: "a", slot: 0, pts: [{ x: 1, y: 1 }, { x: 2, y: 5 }, { x: 3, y: 2 }] }] }] }, LIGHT, 680, 420);
    assert.ok(d().svg.includes("ipucu") && !d("Başlık").svg.includes("ipucu") && d("Başlık").svg.includes(">Başlık<"));
    assert.ok(/data-text="y:0"[^>]*rotate\(-90/.test(d().svg) && d().svg.includes(">tepe<") && d().svg.includes(">z (cm)<"));
    assert.ok(d().left > 46 + 30 && d().left < 340); // a long name takes more lines, not the chart
  });
  test("chart: no data and a single point still draw", () => {
    for (const pts of [[], [{ x: 5, y: 1 }]]) assert.ok(!/NaN|Infinity/.test(draw({ xLabel: "x", xLog: false, sigma: 2, xLines: [], panels: [{ title: "", log: false, lines: [], series: [{ key: "a", label: "a", slot: 0, pts }] }] }, LIGHT, 400, 300).svg));
  });
  test("chart: dots, line, grid and legend follow the chosen look", () => {
    const line = (key: string, count: number) => ({ key, label: key, slot: 0, pts: Array.from({ length: count }, (_, i) => ({ x: i, y: i % 7, e: 0.1 })) });
    const svg = (look: Partial<Look>, sigma: 0 | 1 = 0) => draw({ xLabel: "x", xLog: false, sigma, xLines: [], legend: true, look: { ...LOOK, ...look }, panels: [{ title: "", log: false, lines: [], series: [line("uzun", 300), line("kisa", 10)] }] }, LIGHT, 800, 400).svg;
    const count = (s: string, what: string) => s.split(what).length - 1;
    assert.equal(count(svg({}), "<circle"), 10);
    assert.equal(count(svg({ points: "all" }), "<circle"), 310);
    assert.equal(count(svg({ points: "none" }), "<circle"), 0);
    // A long line keeps its error band when its dots are on.
    assert.equal(count(svg({ points: "all" }, 1), 'opacity="0.18"'), 1);
    assert.match(svg({ dot: 5.5, line: 3.5 }), /r="5.5"/);
    assert.equal(count(svg({ line: 3.5 }), 'stroke-width="3.5"'), 2);
    const grid = (s: string) => count(s, `stroke="${LIGHT.grid}"`);
    assert.equal(grid(svg({ grid: "none" })), 0);
    assert.ok(grid(svg({})) > grid(svg({ grid: "y" }))); // both ways unless chosen otherwise
    assert.ok(svg({}).includes(">uzun<") && !svg({ legend: false }).includes(">uzun<"));
  });
  test("value and error are rounded together", () => assert.equal(withError(1.0280912, 0.0000812), "1.028091 ± 0.000081"));
} finally { rmSync(dir, { recursive: true, force: true }); }
