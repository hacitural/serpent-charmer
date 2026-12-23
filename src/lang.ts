// The language of what the user reads. Both texts stand next to each other where
// they are used: L("satır", "line"). The database keeps them as { tr, en }.

import type { Text } from "./data.ts";

export type Lang = "tr" | "en";

// A webview says its language in <html lang>, so constants there are right from the
// start. Elsewhere setLang() comes first and texts must be asked for when shown.
let lang: Lang = typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "tr";
export const setLang = (l: Lang) => { lang = l; };
export const getLang = () => lang;

export const L = (tr: string, en: string) => (lang === "en" ? en : tr);
export const inLang = (t?: Text) => (t ? (lang === "en" ? t.en ?? t.tr : t.tr) : "");
export const exampleOf = (x: { example?: string; exampleEn?: string }) => (lang === "en" ? x.exampleEn ?? x.example : x.example);
// Units are written in Turkish in the database only where they are words.
const UNITS: Record<string, string> = { derece: "degrees", radyan: "radians", veya: "or", "parçacık": "particles", atom: "atoms" };
export const unitOf = (u: string) => (lang === "en" ? u.replace(/\p{L}+/gu, (w) => UNITS[w] ?? w) : u);
