// The guide in its webview: search, the section in view, and keys as this computer names them.

declare function acquireVsCodeApi(): { getState(): { query?: string; top?: number } | undefined; setState(s: object): void };
const vscode = acquireVsCodeApi(), saved = vscode.getState();
const search = document.querySelector<HTMLInputElement>("#search")!, none = document.querySelector<HTMLElement>("#none")!;
const sections = [...document.querySelectorAll<HTMLElement>("section")], links = [...document.querySelectorAll<HTMLAnchorElement>("nav a[href^='#']")];

if (/mac/i.test(navigator.platform)) document.querySelectorAll<HTMLElement>("kbd").forEach((k) => { k.textContent = k.dataset.mac!; });

// "silindir", "Sılındır" and "SİLİNDİR" are the same word.
const fold = (s: string) => s.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/\p{M}/gu, "");
const texts = new Map<Element, string>();
const textOf = (e: Element) => texts.get(e) ?? texts.set(e, fold(e.textContent!)).get(e)!;

function filter() {
  const words = fold(search.value).split(/\s+/).filter(Boolean), has = (t: string) => words.every((w) => t.includes(w));
  for (const s of sections) {
    const rows = [...s.querySelectorAll<HTMLElement>("tbody tr, details")];
    const other = [...s.querySelectorAll("h2, p, li, figure")].filter((e) => !e.closest("details, table"));
    // Words of the section's own text keep all of it; words of single rows keep those rows.
    const whole = other.some((e) => has(textOf(e))), hits = rows.filter((r) => has(textOf(r)));
    s.hidden = !whole && !hits.length;
    rows.forEach((r) => { r.hidden = hits.length > 0 && !hits.includes(r); });
    s.querySelectorAll<HTMLElement>("table").forEach((t) => {
      t.hidden = !t.querySelector("tbody tr:not([hidden])");
      if (t.previousElementSibling?.tagName === "H3") (t.previousElementSibling as HTMLElement).hidden = t.hidden;
    });
    s.querySelectorAll("details").forEach((d) => { d.open = words.length > 0 && hits.includes(d); });
  }
  links.forEach((a, i) => { a.hidden = sections[i].hidden; });
  none.hidden = sections.some((s) => !s.hidden);
  here();
}

function here() {
  const shown = sections.filter((s) => !s.hidden), end = innerHeight + scrollY >= document.body.scrollHeight - 2 && scrollY > 0;
  const now = end ? shown.at(-1) : shown.findLast((s) => s.getBoundingClientRect().top < 120) ?? shown[0];
  links.forEach((a) => a.classList.toggle("here", a.hash === `#${now?.id}`));
}

const keep = () => vscode.setState({ query: search.value, top: scrollY });
search.addEventListener("input", () => { filter(); scrollTo(0, 0); keep(); });
search.addEventListener("keydown", (e) => { if (e.key === "Escape") { search.value = ""; filter(); keep(); } });
addEventListener("scroll", () => { here(); keep(); }, { passive: true });
search.value = saved?.query ?? "";
filter();
scrollTo(0, saved?.top ?? 0);
