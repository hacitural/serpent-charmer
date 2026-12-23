// The colour of a material in geometry plots: "rgb R G B" in mat and mix.
// The editor draws a small box with the colour, and a few ready colours can be chosen.

import type { Resolved } from "./resolve.ts";
import { L } from "./lang.ts";
import { isInt } from "./parser.ts";

export type Rgb = [number, number, number];
export interface Colour { start: number; end: number; rgb: Rgb }

export const inRange = (v: string) => isInt(v) && Number(v) >= 0 && Number(v) <= 255;

// Complete and valid rgb options of a file.
export function colours(resolved: Resolved[]): Colour[] {
  return resolved.flatMap((r) => r.slots.flatMap((s, i) => {
    if (s.kind !== "option-key" || s.option?.key !== "rgb") return [];
    const v = r.slots.slice(i + 1, i + 4);
    if (v.length < 3 || !v.every((x) => x.kind === "option-param" && inRange(x.token.text))) return [];
    return [{ start: v[0].token.start, end: v[2].token.end, rgb: v.map((x) => Number(x.token.text)) as Rgb }];
  }));
}

export const hex = (c: Rgb) => `#${c.map((x) => x.toString(16).padStart(2, "0")).join("")}`;

// Black, pure red and pure green are left out: a Serpent plot uses them for void, overlap and undefined regions.
export const palette = (): { name: string; rgb: Rgb }[] => [
  { name: L("Turuncu", "Orange"), rgb: [255, 140, 0] },
  { name: L("Sarı", "Yellow"), rgb: [255, 215, 0] },
  { name: L("Koyu kırmızı", "Dark red"), rgb: [178, 34, 34] },
  { name: L("Pembe", "Pink"), rgb: [255, 130, 170] },
  { name: L("Mor", "Purple"), rgb: [128, 60, 170] },
  { name: L("Lacivert", "Navy"), rgb: [25, 50, 120] },
  { name: L("Mavi", "Blue"), rgb: [30, 110, 220] },
  { name: L("Açık mavi", "Light blue"), rgb: [150, 205, 255] },
  { name: L("Turkuaz", "Turquoise"), rgb: [0, 170, 170] },
  { name: L("Yeşil", "Green"), rgb: [46, 139, 87] },
  { name: L("Kahverengi", "Brown"), rgb: [139, 90, 43] },
  { name: L("Koyu gri", "Dark grey"), rgb: [90, 90, 90] },
  { name: L("Açık gri", "Light grey"), rgb: [190, 190, 190] },
  { name: L("Beyaz", "White"), rgb: [255, 255, 255] },
];
