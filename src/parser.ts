// Splits a Serpent input into tokens and cards.
//
// Serpent has no line-based structure: a card runs until the next card
// keyword. Comments are "%" to end of line and "/* ... */". Quoted strings
// are single tokens. A comma separates values like a blank (tried with 2.1.30).

export interface Token {
  text: string;      // without quotes
  start: number;     // offset in the document
  end: number;
  quoted: boolean;
}

export interface CardNode {
  keyword: string;   // "mat", or "set pop" for set options
  head: Token[];     // the keyword token(s): one, or two for set
  values: Token[];   // everything after the keyword up to the next card
  start: number;
  end: number;       // end of the last token (or of the keyword)
}

// Only these separate values. Other blanks (a no-break space pasted from a PDF)
// are ordinary characters, for Serpent too; diagnostics point them out.
const isSpace = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\v" || c === "\f";

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (isSpace(c)) { i++; continue; }
    if (c === "%") { while (i < n && text[i] !== "\n") i++; continue; }
    if (c === "/" && text[i + 1] === "*") {
      const j = text.indexOf("*/", i + 2);
      i = j < 0 ? n : j + 2;
      continue;
    }
    if (c === '"') {
      const j = text.indexOf('"', i + 1);
      const end = j < 0 ? n : j + 1;
      out.push({ text: text.slice(i + 1, j < 0 ? n : j), start: i, end, quoted: true });
      i = end;
      continue;
    }
    // <what goes here>: a template placeholder, spaces included, is one token.
    const ph = c === "<" ? /^<[^<>"%\n]+>/.exec(text.slice(i, i + 300)) : null;
    if (ph) {
      out.push({ text: ph[0], start: i, end: i + ph[0].length, quoted: false });
      i += ph[0].length;
      continue;
    }
    const s = i;
    while (i < n && !isSpace(text[i]) && text[i] !== "%" && !(text[i] === "/" && text[i + 1] === "*")) i++;
    const word: Token = { text: text.slice(s, i), start: s, end: i, quoted: false };
    // "10,4" stays whole: most likely a decimal comma, which diagnostics point out.
    if (word.text.includes(",") && !isPair(word.text)) out.push(...splitCommas(word)); else out.push(word);
  }
  return out;
}

export const isPair = (s: string) => /^[+-]?\d+,\d+$/.test(s);
export const splitCommas = (t: Token): Token[] =>
  [...t.text.matchAll(/[^,]+/g)].map((m) => ({ text: m[0], start: t.start + m.index, end: t.start + m.index + m[0].length, quoted: false }));

// cardWords: every card keyword (including "set"); a token equal to one of
// them starts a new card, as in Serpent's own reader.
export function splitCards(tokens: Token[], cardWords: Set<string>): CardNode[] {
  const cards: CardNode[] = [];
  let cur: CardNode | null = null;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (!t.quoted && cardWords.has(t.text)) {
      const head = [t];
      let keyword = t.text;
      if (t.text === "set" && tokens[k + 1] && !tokens[k + 1].quoted && !cardWords.has(tokens[k + 1].text)) {
        head.push(tokens[++k]);
        keyword = `set ${tokens[k].text}`;
      }
      cur = { keyword, head, values: [], start: t.start, end: head[head.length - 1].end };
      cards.push(cur);
      continue;
    }
    if (cur) { cur.values.push(t); cur.end = t.end; }
  }
  return cards;
}

// Index of the card that contains offset (the last card starting at or
// before it), or -1.
export function cardAt(cards: CardNode[], offset: number): number {
  let lo = 0, hi = cards.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cards[mid].start <= offset) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

export const isNumber = (s: string) => /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s);
export const isInt = (s: string) => /^[+-]?\d+$/.test(s);
