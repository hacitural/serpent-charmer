// Counts what each card still misses by data/YAZIM.md ("Zorunlu olanlar").
// Only reports; the exit code is always 0.
//
// Usage: node tools/check-texts.ts [card ...]   (e.g. trans "set rfr")

import { loadDatabase, type Card, type Param } from "../src/data.ts";

const db = loadDatabase("data");
const only = process.argv.slice(2);
const cards = [...db.cards, ...db.set].filter((c) => !only.length || only.includes(c.card));

function missing(c: Card): { n: number; out: string[] } {
  const out: string[] = [];
  let n = 0;
  if (!c.summary?.tr) out.push("card summary");
  if (!c.forms.some((f) => f.example)) out.push("example");
  const seen = new Set<Param>(); // YAML anchors share one param between forms
  c.forms.forEach((f, i) => {
    const where = c.forms.length > 1 ? `${i + 1}. form: ` : "";
    if (c.forms.length > 1 && !f.summary) out.push(`${i + 1}. form summary`);
    const params = [...f.params, ...(f.repeat?.params ?? []), ...(f.repeat?.last ?? []), ...(f.counted ?? []).flatMap((c) => [c.count, c.item])];
    // Numbered runs (α1 α2 α3 ..., UNI1 UNI2 UNI3): only the first needs a brief.
    const base = (p?: Param) => p?.name.replace(/\d+$/, "");
    const inRun = (j: number) => j > 0 && /\d$/.test(params[j].name) && base(params[j]) === base(params[j - 1]);
    const noBrief = params.filter((p, j) => p.type !== "keyword" && !p.brief && !seen.has(p) && !inRun(j));
    params.forEach((p) => seen.add(p));
    if (noBrief.length) out.push(`${where}brief yok: ${noBrief.map((p) => p.name).join(", ")}`);
    n += noBrief.length - (noBrief.length ? 1 : 0);
    const bare = (f.options ?? []).filter((o) => !o.brief).map((o) => o.key);
    if (bare.length) { out.push(`${where}option brief yok: ${bare.join(", ")}`); n += bare.length - 1; }
  });
  return { n: n + out.length, out };
}

// Written against the guide: letters with a hat, words the hover's groups already say.
const texts = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(texts) : []);
for (const c of cards) for (const t of texts(c)) if (/[âîû]|genelde yazılmaz|isteğe bağlı/.test(t)) console.log(`! ${c.card}: "${t.slice(0, 70)}"`);

const rows = cards.map((c) => ({ card: c.card, ...missing(c) })).sort((a, b) => b.n - a.n);
const width = Math.max(...rows.map((r) => r.card.length));
for (const r of rows) {
  const head = `${r.card.padEnd(width)}  ${r.n ? `${r.n} eksik` : "tamam ✓"}`;
  console.log(r.n ? `${head}\n${r.out.map((m) => `    - ${m}`).join("\n")}` : head);
}
const done = rows.filter((r) => !r.n).length;
console.log(`\n${done}/${rows.length} card tamam, toplam ${rows.reduce((a, r) => a + r.n, 0)} eksik.`);
