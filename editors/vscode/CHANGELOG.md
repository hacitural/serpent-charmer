# Changelog

## 1.0.2

- **Missing parameters:** only the last value is underlined, not the whole card
- **Missing parameters:** the message also says what is missing. For a `pin`, `particle` or `nest` without its outermost material, it says what to write

## 1.0.1

- **Windows:** runs a Serpent built for Cygwin. It is looked for in Cygwin, in PATH and on every drive
- **Windows:** paths written the Cygwin way, such as `/home/name/xsdata`, are understood in `set acelib` and `include`. `SERPENT_DATA` and `SERPENT_ACELIB` are read from Cygwin's `.bashrc`
- **Windows:** if you choose a Serpent built for Linux, a message says why it cannot run
- **Fixed on every system:** `Alt+F5` reported an error and opened nothing, even when Serpent had drawn the geometry

## 1.0.0

The first public version, a preview. Written for Serpent 2.1.30.

- **Write:** descriptions of cards and values, ready templates, the next parameter, a map of lattices, also as a large one beside the input
- **Colours:** ready colours for `rgb`, a colour box next to the numbers and a colour picker
- **Check:** missing parameters, undefined names, library tables, across included files
- **Run:** calculation, geometry plot and input check from the editor; Serpent is searched for when it is not found
- **Inspect:** charts of keff, burnup, detectors and parameter scans; any quantity on either axis, ready views, your own title and axis names, highest and lowest points, axial profiles also from one detector per height, and power maps with the peaking factor
- English and Turkish
