// package.json of the VS Code extension with its %keys% replaced by the texts of one
// language, as VS Code itself does it.

import { readFileSync } from "node:fs";
import type { Lang } from "../src/lang.ts";

const DIR = "editors/vscode/";
export const nls = (lang: Lang): Record<string, string> => JSON.parse(readFileSync(`${DIR}package.nls${lang === "tr" ? ".tr" : ""}.json`, "utf8"));
export function loadManifest(lang: Lang): any {
  const texts = nls(lang);
  return JSON.parse(readFileSync(`${DIR}package.json`, "utf8"), (_, v) => {
    const key = typeof v === "string" ? /^%([\w.]+)%$/.exec(v)?.[1] : undefined;
    if (key && !(key in texts)) throw new Error(`${key} has no ${lang} text`);
    return key ? texts[key] : v;
  });
}
