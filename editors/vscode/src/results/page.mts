// The page around the app: layout and style. Shared by the extension and the tests.

export const STYLE = `
body.vscode-dark, body.vscode-high-contrast { color-scheme: dark; } body.vscode-light, body.vscode-high-contrast-light { color-scheme: light; }
[hidden] { display: none !important; }
body { margin: 0; padding: 0; font: var(--vscode-font-size, 13px) var(--vscode-font-family, system-ui, sans-serif); color: var(--vscode-foreground); background: var(--vscode-editor-background); }
button, select, input { font: inherit; color: var(--vscode-input-foreground, inherit); background: var(--vscode-input-background, transparent); border: 1px solid var(--vscode-input-border, var(--vscode-widget-border, #8886)); border-radius: 4px; padding: 2px 7px; min-height: 24px; box-sizing: border-box; }
button, select { cursor: pointer; background: var(--vscode-button-secondaryBackground, transparent); color: var(--vscode-button-secondaryForeground, inherit); }
button:hover { background: var(--vscode-button-secondaryHoverBackground, #8883); }
button.on { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
input[type=checkbox] { min-height: 0; margin: 0 4px 0 0; vertical-align: -2px; }
:focus-visible { outline: 1px solid var(--vscode-focusBorder, #48f); outline-offset: 1px; }
select { background: var(--vscode-dropdown-background, inherit); color: var(--vscode-dropdown-foreground, inherit); }
small { opacity: .75; }
header { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--vscode-panel-border, #8884); }
#tabs, #actions { display: flex; flex-wrap: wrap; gap: 4px; }
#actions { margin-left: auto; }
.menu { position: relative; } .menu > summary { cursor: pointer; list-style: none; box-sizing: border-box; min-height: 24px; padding: 2px 7px; border: 1px solid var(--vscode-input-border, var(--vscode-widget-border, #8886)); border-radius: 4px; background: var(--vscode-button-secondaryBackground, transparent); color: var(--vscode-button-secondaryForeground, inherit); } .menu > summary::-webkit-details-marker { display: none; } .menu > summary:hover, .menu[open] > summary { background: var(--vscode-button-secondaryHoverBackground, #8883); }
.menu > div { position: absolute; right: 0; z-index: 5; display: flex; flex-wrap: wrap; gap: 5px; width: 230px; padding: 8px; background: var(--vscode-editorWidget-background, #222); border: 1px solid var(--vscode-widget-border, #8886); border-radius: 6px; }
#actions .look { width: 250px; } .look label { width: 100%; display: flex; justify-content: space-between; align-items: center; } .look select { width: 130px; }
.saved { width: 100%; display: flex; justify-content: space-between; align-items: center; }
#layout { display: grid; grid-template-columns: 250px minmax(0, 1fr); }
@media (max-width: 720px) { #layout { grid-template-columns: minmax(0, 1fr); } #runs { max-height: 180px; border-right: 0 !important; border-bottom: 1px solid var(--vscode-panel-border, #8884); } }
#runs { padding: 10px; border-right: 1px solid var(--vscode-panel-border, #8884); overflow: auto; box-sizing: border-box; }
.run { display: flex; align-items: center; gap: 4px; margin-top: 4px; } .run.off { opacity: .5; }
.run .label { flex: 1 1 60px; min-width: 40px; } .run .value { width: 58px; flex: none; }
.run button { padding: 0 5px; border-color: transparent; background: transparent; color: inherit; }
.run .label, .run .value { border-color: transparent; background: transparent; color: inherit; } .run input:hover, .run input:focus { border-color: var(--vscode-input-border, #8888); }
.param input { width: 104px; }
.dot { flex: none; display: inline-block; width: 9px; height: 9px; border-radius: 50%; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 9px; margin-bottom: 7px; } #runs .row { justify-content: space-between; }
.row > b { min-width: 28px; }
#main { padding: 10px 14px; min-width: 0; }
.pick { max-width: 330px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip { display: inline-flex; } .chip button + button { margin-left: -1px; }
.sep { flex: 1; } .add-line .row { justify-content: flex-end; } .add-line .value { width: 88px; } .add-line .name { width: 130px; }
#stage { position: relative; } #plot { border-radius: 6px; overflow: hidden; touch-action: none; user-select: none; line-height: 0; } #plot svg { display: block; }
#plot[data-tool=x], #plot[data-tool=y] { cursor: crosshair; }
#plot [data-text] { cursor: text; } #plot [data-text]:hover { text-decoration: underline; } #edit { position: absolute; z-index: 4; box-sizing: border-box; background: var(--vscode-input-background, #fff); }
#actions .texts { width: 330px; } .texts label { width: 100%; display: grid; gap: 2px; } .texts input { width: 100%; }
#cross { position: absolute; width: 0; border-left: 1px solid #8b8b8b; pointer-events: none; }
#zoom { position: absolute; background: #338ced33; border: 1px solid #338ced; pointer-events: none; box-sizing: border-box; }
#tip { position: absolute; z-index: 3; pointer-events: none; max-width: 360px; padding: 7px 10px; border-radius: 6px; font-size: 12px; background: var(--vscode-editorHoverWidget-background, #252526); color: var(--vscode-editorHoverWidget-foreground, inherit); border: 1px solid var(--vscode-editorHoverWidget-border, #8886); }
.tip-x, .tip-head { opacity: .8; margin-bottom: 3px; } .tip-head { margin-top: 6px; }
.tip-row { display: flex; align-items: center; gap: 7px; white-space: nowrap; } .tip-row i { width: 12px; height: 3px; border-radius: 2px; } .tip-row span { opacity: .8; overflow: hidden; text-overflow: ellipsis; }
#readings { margin-top: 10px; } .line { display: flex; align-items: flex-start; gap: 7px; padding: 4px 0; border-top: 1px solid var(--vscode-panel-border, #8883); }
.line > b { min-width: 52px; padding-top: 4px; white-space: nowrap; } .line .value { width: 88px; } .line .name { width: 96px; }
.readings { flex: 1; display: flex; flex-wrap: wrap; gap: 3px 16px; padding-top: 4px; } .reading { display: inline-flex; align-items: center; gap: 5px; }
#note { min-height: 17px; margin: 4px 0; opacity: .8; }
#issues > div { margin: 0 0 6px; padding: 4px 9px; border-radius: 4px; background: var(--vscode-inputValidation-warningBackground, #8a6d0033); color: var(--vscode-inputValidation-warningForeground, inherit); } #issues button { margin-left: 4px; }
.picker { position: fixed; z-index: 10; padding: 8px; box-sizing: border-box; border-radius: 6px; background: var(--vscode-editorWidget-background, #252526); border: 1px solid var(--vscode-widget-border, #8886); box-shadow: 0 4px 16px #0006; }
.picker input { width: 100%; } .items { max-height: 320px; overflow: auto; margin-top: 6px; }
.group { padding: 7px 6px 2px; opacity: .65; font-size: 11px; } .item { padding: 3px 6px; border-radius: 4px; cursor: pointer; } .item .about { display: block; }
.item.active { background: var(--vscode-list-activeSelectionBackground, #04395e); color: var(--vscode-list-activeSelectionForeground, #fff); }
.stats { display: flex; flex-wrap: wrap; gap: 6px 28px; margin: 4px 0 10px; } .stat { display: grid; } .stat b { font-size: 17px; }
.map-note { margin: 0 0 8px; opacity: .8; max-width: 90ch; } #map.open { cursor: pointer; }
.map-stage { position: relative; } #map { line-height: 0; width: max-content; max-width: 100%; border-radius: 6px; overflow: hidden; } #map-tip { position: absolute; z-index: 3; pointer-events: none; padding: 7px 10px; border-radius: 6px; font-size: 12px; white-space: nowrap; background: var(--vscode-editorHoverWidget-background, #252526); color: var(--vscode-editorHoverWidget-foreground, inherit); border: 1px solid var(--vscode-editorHoverWidget-border, #8886); }
.scroll { overflow: auto; max-height: 72vh; } table { border-collapse: collapse; font-variant-numeric: tabular-nums; } th, td { text-align: left; padding: 4px 12px 4px 0; white-space: nowrap; border-bottom: 1px solid var(--vscode-panel-border, #8883); } th { position: sticky; top: 0; background: var(--vscode-editor-background); }
`;
export const BODY = `<header><div id="tabs"></div><span id="busy"></span><div id="actions"></div></header>
<div id="layout"><aside id="runs"></aside><main id="main">
<section id="chart-tab"><div id="controls"></div><div id="note" role="status"></div><div id="issues" role="status"></div><div id="stage"><div id="plot"></div><div id="cross" hidden></div><div id="zoom" hidden></div><div id="tip" hidden></div></div><div id="readings"></div></section>
<section id="other-tab" hidden></section></main></div>`;
