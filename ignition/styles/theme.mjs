// Colours and theme of the operator screens. Rules: docs/DESIGN.md 2.1. Edit here, not in gateway/.
// This file is the only place a colour value is written. styles.css and the screens use var(--token) only.

// 1. PALETTE: every colour, once. Greys from light to dark, then the hues round the colour wheel.
//    Change a colour here and every token that uses it follows.
export const PALETTE={
 // slate greys
 'white':'#FFFFFF',
 'slate-50':'#F5F7F9',
 'slate-100':'#EEF2F5',
 'slate-150':'#DDE3E8',
 'slate-200':'#DAE1E5',
 'slate-250':'#C9D3DC',
 'slate-300':'#C2CAD2',
 'slate-500':'#8A96A3',
 'slate-600':'#5B6875',
 'slate-700':'#3D4B5A',
 'slate-750':'#374655',
 'slate-800':'#3A444F',
 'slate-900':'#27313C',
 // hues
 'rose':'#9E6A6A',
 'brick':'#B0505A',
 'crimson':'#D6104A',
 'orange':'#E8590C',
 'amber':'#F2B705',
 'leaf':'#6FA35A',
 'forest':'#3E8E41',
 'green':'#0A9A2C',
 'teal':'#00796B',
 'steel':'#5C7A9E',
 'sky':'#4A86E8',
 'cobalt':'#2563C9',
 'plum':'#7A4E8C',
 'purple':'#8A2A8F'};

// 2. ROLES: what each colour is for, as palette names. Each role becomes a variable, --bg-app and so on.
export const ROLES={
 // surfaces
 'bg-app':'slate-100',       // page behind everything
 'bg-panel':'slate-50',      // cards, quiet table rows
 'bg-raised':'slate-150',    // hover fill
 'value-bg':'slate-200',     // boxed value on a diagram
 'border':'slate-250',       // card edge
 'white':'white',            // equipment boxes, value boxes, text on dark or coloured fills
 // text
 'text-primary':'slate-900',
 'text-secondary':'slate-700',
 'text-muted':'slate-600',
 'text-disabled':'slate-500',
 // bars and controls
 'bar':'slate-900',          // top and bottom bars
 'bar-btn':'slate-750',      // tabs, buttons, the "off" pill
 'accent':'sky',             // current tab, chosen button
 // diagram: process-diagram style, boxed equipment and coloured lines
 'frame':'steel',            // box and value edges
 'live':'slate-800',         // breaker and ring outlines
 'dead':'slate-300',         // a line with no power or no flow
 'supply':'rose',            // utility power, warm water
 'return':'steel',           // generator power, chilled water
 // states and alarm priorities: always with a word and a shape (docs/DESIGN.md 4)
 'ok':'green',               // healthy, running
 'sev-critical':'crimson',   // fault
 'sev-high':'orange',
 'sev-medium':'amber',       // warning
 'state-comm':'purple',      // no data
 // planned in docs/DESIGN.md, not on a screen yet
 'battery':'leaf',           // battery lines
 'sev-low':'sky',            // Low alarm priority
 'ai':'steel',               // AI panel frame
 // chart pens: never alarm colours
 'pen-1':'cobalt',
 'pen-2':'brick',
 'pen-3':'forest',
 'pen-4':'teal',
 'pen-5':'plum'};
export const PLANNED=new Set(['battery','sev-low','ai']);

// role -> colour value, for variables.css and for component properties that cannot take a variable
export const TOKENS=Object.fromEntries(Object.entries(ROLES).map(([role,name])=>{
 if(!(name in PALETTE))throw new Error(`role ${role} names a colour that PALETTE does not have: ${name}`);
 return[role,PALETTE[name]]}));
export const PEN_ROLES=['pen-1','pen-2','pen-3','pen-4','pen-5'];
export const PENS=PEN_ROLES.map(k=>TOKENS[k]);

// Perspective's own neutral scale, remapped so built-in components (tables, buttons) follow our greys
export const NEUTRAL={10:'bg-app',20:'bg-panel',30:'bg-raised',40:'border',50:'text-disabled',60:'text-disabled',70:'text-muted',80:'text-secondary',90:'text-secondary',100:'text-primary'};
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
