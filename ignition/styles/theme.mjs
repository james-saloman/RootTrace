// Theme for the operator screens: every colour lives in TOKENS. Rules: docs/DESIGN.md. Edit here, not in gateway/.
// The style classes that use these colours are in styles.css.
export const TOKENS={
 // process-diagram style: light page, dark bars, coloured lines, boxed equipment and values
 'bg-app':'#EEF2F5','bg-panel':'#F5F7F9','bg-raised':'#DDE3E8','border':'#C9D3DC',
 'text-primary':'#27313C','text-secondary':'#3D4B5A','text-muted':'#5B6875','text-disabled':'#8A96A3','accent':'#4A86E8',
 'bar':'#27313C','bar-btn':'#374655','white':'#FFFFFF','frame':'#5C7A9E','value-bg':'#DAE1E5','live':'#3A444F','dead':'#C2CAD2',
 // lines: grid and warm water, generator and chilled water, battery
 'supply':'#9E6A6A','return':'#5C7A9E','battery':'#6FA35A',
 'ok':'#0A9A2C','sev-critical':'#D6104A','sev-high':'#E8590C','sev-medium':'#F2B705','sev-low':'#4A86E8','state-ok':'#0A9A2C','state-comm':'#8A2A8F','ai':'#5C7A9E',
 // chart pens: not alarm colours (docs/DESIGN.md 2.1)
 'pen-1':'#2563C9','pen-2':'#B0505A','pen-3':'#3E8E41','pen-4':'#00796B','pen-5':'#7A4E8C'};
export const PENS=['pen-1','pen-2','pen-3','pen-4','pen-5'].map(k=>TOKENS[k]);

// Perspective's own neutral scale, remapped so built-in components (tables, buttons) follow our greys
const NEUTRAL={10:'bg-app',20:'bg-panel',30:'bg-raised',40:'border',50:'text-disabled',60:'text-disabled',70:'text-muted',80:'text-secondary',90:'text-secondary',100:'text-primary'};
// copy of the built-in light theme, then our variables
export const THEME_NAME='roottrace';
export const THEME_FILES={
 'config.json':{entrypoint:'index.css',isPrivate:false},
 'index.css':`@import "./variables.css";
@import "../light/fonts.css";
@import "../light/globals.css";
@import "../light/app/index.css";
@import "../light/common/index.css";
@import "../light/designer/index.css";
@import "../light/palette/index.css";
`,
 'variables.css':`@import "../light/variables.css";

:root {
${Object.entries(NEUTRAL).map(([n,k])=>`    --neutral-${n}: var(--${k});`).join('\n')}
${Object.entries(TOKENS).map(([k,v])=>`    --${k}: ${v};`).join('\n')}
}
`};
// --neutral-* must be real values (the built-in scale is used before ours loads), so repeat them as hex
THEME_FILES['variables.css']=THEME_FILES['variables.css'].replace(/--neutral-(\d+): var\(--([a-z-]+)\);/g,(_,n,k)=>`--neutral-${n}: ${TOKENS[k]};`);
