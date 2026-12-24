<div align="center">

<img src="editors/vscode/images/logo.png" width="120" alt="">

# Serpent Charmer

**Write, check and run Serpent 2 inputs in VS Code, and see the results.**

[![Install from the VS Code Marketplace](https://img.shields.io/badge/VS_Code_Marketplace-install-0065A9)](https://marketplace.visualstudio.com/items?itemName=hacitural.serpent-charmer) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-3DA639)](LICENSE)

[Install](#install) · [User page](editors/vscode/README.md) · [Report a problem](https://github.com/hacitural/serpent-charmer/issues) · [Türkçe](README.tr.md)

<img src="editors/vscode/images/hover.png" width="600" alt="Resting the mouse on -10.4 shows that it means 10.4 g/cm³">

</div>

[Serpent 2](https://serpent.vtt.fi) is a Monte Carlo code for reactor physics. Its inputs are plain text, so a missing value or a wrong sign often shows up only when you run them. Serpent Charmer shows it while you write: rest the mouse on any card or number to see what it does, its unit and what your value stands for.

## What it does

<table>
<tr>
<td width="50%" valign="top">

**Catches mistakes**<br>
Misspelled names, missing values and wrong options are underlined as you type, often with a fix.

<img src="editors/vscode/images/errors.png" width="100%" alt="The misspelled material fule is underlined, with the suggestion fuel">

</td>
<td width="50%" valign="top">

**Writes with you**<br>
Choose a card, fill in the blanks. Click a colour box to pick the colour of a material.

<img src="editors/vscode/images/colours.png" width="100%" alt="The colour picker open under rgb 30 110 220, the colour of the water">

</td>
</tr>
<tr>
<td width="50%" valign="top">

**Draws your lattice**<br>
Rest the mouse on its name to see it as a coloured map, or open a large one beside the input.

<img src="editors/vscode/images/lattice.png" width="100%" alt="A 7 by 7 lattice drawn as a coloured map">

</td>
<td width="50%" valign="top">

**Shows the results**<br>
Run Serpent with <kbd>F5</kbd>, then see keff, burnup and detectors as charts, ready for a report.

<img src="editors/vscode/images/results.png" width="100%" alt="Chart of keff against burnup for two example fuels, with the burnup where each falls below 1">

</td>
</tr>
</table>

**Power maps:** a detector becomes a map of the core or an assembly, with the peaking factor and where it is.

<div align="center">

<img src="editors/vscode/images/map.png" width="600" alt="Power map of a made-up core, with the peaking factor above it">

</div>

Everything is in English and Turkish. The pictures use made-up results.

## Install

1. In VS Code, open Extensions (`Ctrl+Shift+X`), search for **Serpent Charmer** and press **Install**. Or start from its [Marketplace page](https://marketplace.visualstudio.com/items?itemName=hacitural.serpent-charmer).
2. Press `Ctrl+Shift+P` and type **Open Example Input**, or open an input of your own.
3. Rest the mouse on any word.

You do not need Serpent to write and check inputs, only to run them. Keys, settings and the rest are on the [user page](editors/vscode/README.md).

## Good to know

- **Serpent version:** written for 2.1.30; most of what is new in 2.2 has no description yet.
- **Physics:** it checks how the input is written, not whether the model is right.
- **Systems:** tried on Linux and Windows. On Windows it runs a Serpent built for Cygwin, see the [user page](editors/vscode/README.md#running-serpent). Not tried on macOS yet. If something is wrong, [open an issue](https://github.com/hacitural/serpent-charmer/issues).

## Contributing

A wrong description, a missing card or an idea? [Open an issue](https://github.com/hacitural/serpent-charmer/issues). To change the code or the descriptions yourself, see [CONTRIBUTING](CONTRIBUTING.md).

## License

[MIT](LICENSE). Unofficial: Serpent is a product of VTT Technical Research Centre of Finland, which has no connection to this project.
