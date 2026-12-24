**Write, check and run Serpent 2 inputs, and see the results, all in VS Code.**

For anyone who works with [Serpent 2](https://serpent.vtt.fi), the Monte Carlo code for reactor physics, whether it is your first input or your hundredth.

[Türkçe oku](README.tr.md)

## Quick start

You do not need Serpent for the first two steps.

1. Press `Ctrl+Shift+P`, type **Open Example Input** and press `Enter`. You can also open an input of your own.
2. Rest the mouse on any word to see what it means. Misspell a material name and watch it get underlined.
3. If Serpent is installed, save the file and press `F5` to run it.

On a Mac, press `Cmd` instead of `Ctrl` in this page, except in `Ctrl+F5`.

## What it does

<table>
<tr>
<td width="50%" valign="top"><b>Explains every value</b><br>Rest the mouse on a card or a number to see what it does, its unit and what your value stands for.<br><br><img src="images/hover.png" width="100%" alt="Resting the mouse on -10.4 shows that it means 10.4 g/cm³"></td>
<td width="50%" valign="top"><b>Catches mistakes</b><br>Misspelled names, missing values and wrong options are underlined while you type. <code>Ctrl+.</code> suggests a fix.<br><br><img src="images/errors.png" width="100%" alt="The misspelled material fule is underlined, with the suggestion fuel"></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Writes with you</b><br>Choose a card, fill in the blanks. Click a colour box to pick the colour of a material.<br><br><img src="images/colours.png" width="100%" alt="The colour picker open under rgb 30 110 220, the colour of the water"></td>
<td width="50%" valign="top"><b>Draws your lattice</b><br>Rest the mouse on its name to see it in colour. <b>Enlarge</b> opens a large map beside the input.<br><br><img src="images/lattice.png" width="100%" alt="A 7 by 7 lattice drawn as a coloured map above its lines in the input"></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Shows the results</b><br>Run Serpent with <code>F5</code>, then see keff, burnup and detectors as charts, ready for a report.<br><br><img src="images/results.png" width="100%" alt="Chart of keff against burnup for two example fuels, with the burnup where each falls below 1"></td>
<td width="50%" valign="top"><b>Maps the power</b><br>A detector becomes a map of the core or an assembly, with the peaking factor and its place.<br><br><img src="images/map.png" width="100%" alt="Power map of a made-up core, with the peaking factor above it"></td>
</tr>
</table>

The results in the pictures are made up.

## Looking at results

- **Ready views:** charts for the results you have, such as reactivity, fuel composition, spectrum and convergence.
- **Any quantity on either axis:** detectors too. If two do not match, the reason is written above the chart.
- **For a report:** click the title or an axis name to write your own, then export the chart as PNG or SVG.
- **Finding a point:** **Highest** and **Lowest** mark those points of every line. A horizontal line shows where the curve crosses a value, such as the burnup where keff falls below 1.
- **Axial profiles:** one detector per height (`ax01`, `ax02`...) is joined along z by itself.
- **Map tab:** x–y and hex meshes and lattice detectors, exported as PNG, SVG or CSV. Pin detectors written separately for each assembly join into a pin map of the whole core.

## Also included

- **Inputs in several files:** files brought in with `include` are checked together.
- **Blanks:** `Alt+→` goes to the next value to fill in (`Ctrl+Option+→` on a Mac).
- **Names:** `F12` goes to where a name is defined, `F2` renames it everywhere.

## Running Serpent

Serpent is not included; it must be installed on your computer. If the extension cannot find it, it searches and asks you which one to use.

| Key | What it does |
|---|---|
| `F5` | Runs the input |
| `Ctrl+F5` | Checks the input with Serpent, without starting the calculation |
| `Alt+F5` | Draws the geometry (needs a `plot` card) |
| `Shift+F5` | Stops the calculation |
| `F9` | Opens the results |

**On Windows:** a Serpent built for Cygwin (`.exe`) works. The extension looks for it in Cygwin, in PATH and on every drive, then starts it from inside Cygwin. You can leave the paths in the input as they are in Cygwin, such as `/home/name/xsdata/endfb7.xsdata`. It cannot start a Serpent inside WSL from Windows.

## Settings

Press `Ctrl+,` and type **serpent** to change them.

| Setting | What it is for | At first |
|---|---|---|
| `serpent.run.command` | The Serpent command, or the full path of the program | `serpent` |
| `serpent.run.omp` | Number of threads | `8` |
| `serpent.run.args` | Other options for Serpent, such as `-noplot` | none |
| `serpent.version` | The Serpent version you write for | `2.1.30` |
| `serpent.language` | Language of the descriptions: `auto`, `en` or `tr` | `auto` |
| `serpent.inlayHints` | Names of the parameters in front of values, such as `DENS:` | on |

## Good to know

- **Files:** `.sss`, `.sss2`, `.serp` and `.serpent` open by themselves. For others, such as `.txt`, press `Shift+Alt+S`.
- **Language:** Turkish if VS Code is Turkish, otherwise English. To change it, press `Ctrl+Shift+P` and type **Switch Language**.
- **Serpent version:** written for 2.1.30. For 2.2, write `2.2` in the setting `serpent.version`; most of what is new there has no description yet.
- **Cards:** the most used cards and `set` options are explained. The others are recognised, but have no description yet.
- **Physics:** the extension checks how the input is written, not whether the model is right. That part is yours.

## Help

- For everything else, press `Ctrl+Shift+P` and type **User Guide**.
- Something wrong or missing? [Open an issue](https://github.com/hacitural/serpent-charmer/issues).
- What changed: [CHANGELOG](CHANGELOG.md)

---

<sub>Unofficial: Serpent is a product of VTT Technical Research Centre of Finland, which has no connection to this extension. MIT license; the file icons build on the Seti theme.</sub>
