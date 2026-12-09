// Colours and theme of the operator screens. Rules: docs/DESIGN.md 2.1. Edit here, not in gateway/.
// This file is the only place a colour value is written. styles.css and the screens use var(--token) only.

// 1. PALETTE: every colour, once. Black, white and neutral greys from light to dark, then the hues round the colour wheel.
//    No blue: controls and lines that were blue are black or grey. Change a colour here and every role that uses it follows.
export const PALETTE={
 // black, white and greys
 'white':'#FFFFFF',
 'grey-50':'#F7F7F7',
 'grey-100':'#F1F1F1',
 'grey-150':'#E1E1E1',
 'grey-200':'#D2D2D2',
 'grey-250':'#C9C9C9',
 'grey-400':'#959595',
 'grey-500':'#787878',
 'grey-600':'#666666',
 'grey-700':'#4A4A4A',
 'grey-800':'#444444',
 'black':'#000000',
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
 'plum':'#7A4E8C',
 'purple':'#8A2A8F',
 // badge tints and their text: a pale fill with a dark word of the same hue
 'green-tint':'#E2F3E4',
 'green-dark':'#1E7B34',
 'amber-tint':'#FFEFC6',
 'amber-dark':'#94570A',
 'crimson-tint':'#FBE0E6',
 'crimson-dark':'#B4183F',
 'purple-tint':'#F3E5F4'};

// 2. ROLES: what each colour is for, as palette names. Each role becomes a variable, --bg-app and so on.
export const ROLES={
 // surfaces
 'bg-app':'grey-100',        // page behind everything
 'bg-panel':'grey-50',       // cards, quiet table rows
 'bg-raised':'grey-150',     // hover fill
 'value-bg':'grey-150',      // boxed value on a diagram
 'border':'grey-200',        // card edge
 'white':'white',            // equipment boxes, value boxes, text on dark or coloured fills
 // text
 'text-primary':'black',
 'text-secondary':'grey-700',
 'text-muted':'grey-600',
 'text-disabled':'grey-400',
 // bars and controls
 'bar':'grey-50',            // top and bottom bars, and buttons: light, the card colour
 'bar-text':'grey-600',      // a tab at rest: grey text on the light bar
 'bar-hover':'black',        // a tab under the pointer: black text
 'bar-active':'grey-700',    // current tab: a dark grey tab, white text
 'accent':'grey-700',        // chosen button: dark grey, as the current tab
 // diagram: process-diagram style, boxed equipment and lines
 'frame':'grey-500',         // box and value edges
 'live':'grey-800',          // breaker and ring outlines
 'dead':'grey-250',          // a line with no power or no flow
 'supply':'rose',            // utility power, warm water
 'return':'grey-500',        // generator power, chilled water
 // states and alarm priorities: always with a word and a shape (docs/DESIGN.md 4)
 'ok':'green',               // healthy, running
 'sev-critical':'crimson',   // fault
 'sev-high':'orange',
 'sev-medium':'amber',       // warning
 'state-comm':'purple',      // no data
 // status badges: tinted fill, dark word (docs/DESIGN.md 4.3)
 'badge-ok-bg':'green-tint',     'badge-ok-text':'green-dark',      // healthy, running, closed
 'badge-off-bg':'grey-150',      'badge-off-text':'grey-700',       // stopped, open, standby
 'badge-warn-bg':'amber-tint',   'badge-warn-text':'amber-dark',    // warning, on battery or generator
 'badge-fault-bg':'crimson-tint','badge-fault-text':'crimson-dark', // fault, lost, tripped
 'badge-comm-bg':'purple-tint',                                     // no data, with --state-comm text
 // planned in docs/DESIGN.md, not on a screen yet
 'battery':'leaf',           // battery lines
 'sev-low':'grey-600',       // Low alarm priority: choose a colour when it is built, grey means normal
 'ai':'grey-500',            // AI panel frame
 // chart pens: never alarm colours
 'pen-1':'black',
 'pen-2':'brick',
 'pen-3':'forest',
 'pen-4':'teal',
 'pen-5':'plum'};
// 3. RADII: corner sizes. 10 to 16 px; 6 px for short boxes. Only status badges are fully round.
export const RADII={
 'radius-lg':'16px',         // popups, cards, tables
 'radius-md':'12px',         // equipment boxes, nav tabs
 'radius-sm':'10px',         // buttons, diagram value boxes, text fields
 'radius-xs':'6px',          // boxes under about 24 px tall
 'radius-badge':'999px'};    // status badges only: fully round, so a badge never reads as a button

export const PLANNED=new Set(['battery','sev-low','ai']);

// role -> colour value, for variables.css and for component properties that cannot take a variable
export const TOKENS=Object.fromEntries(Object.entries(ROLES).map(([role,name])=>{
 if(!(name in PALETTE))throw new Error(`role ${role} names a colour that PALETTE does not have: ${name}`);
 return[role,PALETTE[name]]}));
export const PEN_ROLES=['pen-1','pen-2','pen-3','pen-4','pen-5'];
export const PENS=PEN_ROLES.map(k=>TOKENS[k]);

// Perspective's own neutral scale, remapped so built-in components (tables, buttons) follow our greys
export const NEUTRAL={10:'bg-app',20:'bg-panel',30:'bg-raised',40:'border',50:'text-disabled',60:'text-disabled',70:'text-muted',80:'text-secondary',90:'text-secondary',100:'text-primary'};
// Perspective's built-in blues (checkboxes, toggles, focus, pager, selected rows, info), as palette names
export const BUILT_IN={'callToAction':'grey-700','callToAction--hover':'grey-600','callToAction--active':'grey-800','callToAction--activeAltInvis':'grey-700',
 'callToActionHighlight':'grey-150','callToAction--activeAlt':'grey-200','info':'grey-700','infoSecondary':'grey-250'};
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
${Object.entries(BUILT_IN).map(([k,name])=>`    --${k}: ${PALETTE[name]};`).join('\n')}
${Object.entries(TOKENS).map(([k,v])=>`    --${k}: ${v};`).join('\n')}
${Object.entries(RADII).map(([k,v])=>`    --${k}: ${v};`).join('\n')}
}
`};
// --neutral-* must be real values (the built-in scale is used before ours loads), so repeat them as hex
THEME_FILES['variables.css']=THEME_FILES['variables.css'].replace(/--neutral-(\d+): var\(--([a-z-]+)\);/g,(_,n,k)=>`--neutral-${n}: ${TOKENS[k]};`);
