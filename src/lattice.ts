// The lattice the large map shows: where it is, and its elements as the input
// has them. Asked by the VS Code client (serpent/lattice).

import type { Doc } from "./features.ts";
import { cardAt, type CardNode } from "./parser.ts";
import { findDefAround, useAt, type Scope } from "./names.ts";
import { MOST, TITLES } from "./latmap.ts";

export interface Lattice { name: string; type: string; nx: number; ny: number; unis: string[]; given: number }

export const latticeNames = (doc: Doc): string[] => [...new Set(doc.cards.filter((c) => c.keyword === "lat" && c.values[0]).map((c) => c.values[0].text))];

// unis is empty when the number of elements does not match; given says how many there are.
export function readLattice(card: CardNode): Lattice | undefined {
  const v = card.values.map((t) => t.text), nx = Number(v[4]), ny = Number(v[5]);
  if (card.keyword !== "lat" || !TITLES.includes(v[1]) || ![nx, ny].every((n) => Number.isInteger(n) && n >= 1 && n <= MOST)) return;
  const unis = v.slice(7);
  return { name: v[0], type: v[1], nx, ny, unis: unis.length === nx * ny ? unis : [], given: unis.length };
}

export const latticeNamed = (doc: Doc, name: string) => doc.cards.find((c) => c.keyword === "lat" && c.values[0]?.text === name);

// The lattice at the cursor: its own card, or a name that stands for it. path is set when it is in another file.
export function latticeAt(doc: Doc, scope: Scope, offset: number): { name: string; path?: string } | undefined {
  const card = doc.cards[cardAt(doc.cards, offset)], use = useAt(doc, offset);
  const def = use && !use.def ? findDefAround(scope, use.kinds, use.name) : undefined;
  if (def) {
    const at = def.file.doc.cards[cardAt(def.file.doc.cards, def.token.start)];
    if (at?.keyword === "lat") return { name: use!.name, ...(def.file.doc === doc ? {} : { path: def.file.path }) };
  }
  if (card?.keyword === "lat" && card.values[0] && offset <= card.values.at(-1)!.end) return { name: card.values[0].text };
}
