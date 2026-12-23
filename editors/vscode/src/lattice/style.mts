export const STYLE = `
html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; }
body { display: flex; flex-direction: column; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 6px 12px; border-bottom: 1px solid var(--vscode-panel-border, transparent); }
header .what { flex: 1; min-width: 120px; }
button { font: inherit; min-width: 28px; padding: 3px 9px; border: 1px solid var(--vscode-button-border, transparent); border-radius: 3px; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); cursor: pointer; }
button:hover { background: var(--vscode-button-secondaryHoverBackground); }
button:focus-visible, canvas:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
#note { padding: 5px 12px; color: var(--vscode-inputValidation-warningForeground, inherit); background: var(--vscode-inputValidation-warningBackground); }
main { flex: 1; min-height: 0; display: flex; }
#area { flex: 1; min-width: 0; position: relative; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; cursor: grab; touch-action: none; }
canvas.drag { cursor: grabbing; }
#legend { flex: none; max-width: 40%; box-sizing: border-box; overflow: auto; margin: 0; padding: 10px 14px; list-style: none; font-family: var(--vscode-editor-font-family); }
#legend li { display: flex; align-items: center; gap: 7px; padding: 2px 0; white-space: nowrap; }
#legend canvas { position: static; flex: none; width: 13px; height: 13px; cursor: default; }
#legend .n { opacity: .75; }
#tip { position: absolute; z-index: 1; pointer-events: none; padding: 4px 8px; white-space: nowrap; border: 1px solid var(--vscode-editorHoverWidget-border); border-radius: 3px; color: var(--vscode-editorHoverWidget-foreground); background: var(--vscode-editorHoverWidget-background); }
[hidden] { display: none !important; }
`;
