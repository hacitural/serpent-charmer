# Contributing

Wrong or missing descriptions are the most useful thing to report: [open an issue](https://github.com/hacitural/serpent-charmer/issues) with the card and, if you can, a link to the Serpent wiki.

## How it fits together

A language server does the work; the VS Code extension connects to it. Everything it knows about Serpent comes from the card database in `data/`, and the syntax file is made from the same database.

| Path | What it is |
|---|---|
| `data/cards/*.yaml`, `data/set/*.yaml` | Cards and `set` options, with descriptions in both languages |
| `data/surface-types.yaml` | Surface types and their parameters |
| `data/keywords.yaml` | All Serpent keywords, with the version they came in |
| `data/schema.json` | The shape a card file must have |
| `src/` | The language server: `parser.ts` → `resolve.ts` → `features.ts` → `server.ts` |
| `src/lang.ts` | Texts of the interface, side by side: `L("Türkçe", "English")` |
| `tools/` | Checks the data, makes the syntax file, packs the extension |
| `editors/vscode/` | What belongs to VS Code |
| `test/` | Tests and their inputs |

## Work on it

You need Node.js (tested with version 26), which runs the TypeScript files directly.

```sh
npm install
npm test               # all tests
npm run typecheck
npm run build          # checks the data, makes the syntax file
npm run build:vscode   # makes editors/vscode/serpent-charmer.vsix
code --install-extension editors/vscode/serpent-charmer.vsix
```

## Add or correct a card

1. Edit its file in `data/cards/` or `data/set/`. `data/cards/mat.yaml` is the model to follow; the writing guide is [data/YAZIM.md](data/YAZIM.md) (in Turkish).
2. Write every text in both Turkish and English. If you know only one of them, say so in the pull request.
3. Use your own words; do not copy sentences from the Serpent wiki.
4. Run `npm run build` and `npm test`.

Please do not add inputs from real projects as tests; write a small one instead.

## Good to know

- Undefined names are reported only in a complete input: one with `set acelib`, `set pop` or `set nps`, whose included files can all be read. In a draft the check stays quiet.
- `npm run gen:icons` makes the file icon theme from the Seti theme of the VS Code installed on your computer.
