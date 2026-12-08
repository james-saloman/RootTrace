// Theme and style classes for the operator screens. Rules: docs/DESIGN.md. Edit here, not in gateway/.
// Screens name classes only; every colour lives in TOKENS.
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

const v=k=>`var(--${k})`;
// the style editor takes border width, style and colour as separate properties, not the shorthand
const line=(color,style='solid',side='')=>({[`border${side}Width`]:'1px',[`border${side}Style`]:style,[`border${side}Color`]:v(color)});
const PILL={padding:'0 6px',fontWeight:'700',textAlign:'center',fontSize:'12px',borderRadius:'2px',lineHeight:'18px'};
const text=(size,weight='400',color='text-primary')=>({color:v(color),fontSize:`${size}px`,fontWeight:weight});
const box=(fill,edge,radius='3px')=>({backgroundColor:v(fill),...line(edge),borderRadius:radius});
const centred=(size,weight,color)=>({...text(size,weight,color),textAlign:'center'});
const solid=color=>({backgroundColor:v(color)});
const chip=(fill,color='white')=>({color:v(color),backgroundColor:v(fill)});
// named styles. Layout (gap, size, alignment) stays in the views; colour, type and borders live here
export const CLASSES={
 'page':{backgroundColor:v('bg-app'),color:v('text-primary'),padding:'8px',fontVariantNumeric:'tabular-nums'},
 // a group in the bottom panel or a popup
 'card':{...box('bg-panel','border'),padding:'6px 12px',color:v('text-primary')},
 'card-title':centred(13,'700','text-secondary'),
 'banner':{backgroundColor:v('bar'),padding:'0 110px 0 16px'},
 'bar-text':text(13,'400','white'),
 'bar-strong':text(14,'700','white'),
 // equipment name that opens its popup
 'link':{backgroundColor:'transparent',...text(13,'600'),borderStyle:'none',padding:'0',minHeight:'20px',height:'20px',justifyContent:'flex-start',textAlign:'left',whiteSpace:'nowrap',cursor:'pointer'},
 // stored advice, not live data (docs/DESIGN.md 8.2)
  'rca-tag':{...text(13,'700'),...line('frame'),padding:'1px 6px'},
 'rca-headline':{...text(20,'700'),whiteSpace:'normal'},
 'rca-sub':{...text(13,'400','text-muted'),whiteSpace:'normal'},
 'range':{...box('white','frame'),...text(13,'600'),padding:'0'},
 'range-active':{backgroundColor:v('accent'),color:v('white'),borderColor:v('accent')},
 'rca-text':{...text(13),whiteSpace:'pre-wrap',lineHeight:'1.4'},
 'text-body':text(13),
 'text-strong':text(13,'700'),
 'text-heading':text(16,'700'),
 'text-centre':centred(13,'700','text-secondary'),
 'text-supply':text(13,'700','supply'),
 'text-return':text(13,'700','return'),
 'value':{...box('white','frame'),...text(13,'700'),textAlign:'center'},
 'vbox':{...box('value-bg','frame'),...centred(14,'700')},
 'vbox-supply':{...box('value-bg','supply'),...centred(14,'700')},
 'pill':PILL,
 'pill-normal':chip('ok'),
 'pill-off':chip('bar-btn'),
 'pill-warn':chip('sev-medium','bar'),
 'pill-fault':chip('sev-critical'),
 'pill-comm':{color:v('state-comm'),...line('state-comm','dashed')},
 // diagram lines
 'wire':solid('supply'),'wire-gen':solid('return'),'wire-bat':solid('battery'),'wire-dead':solid('dead'),'wire-comm':solid('state-comm'),
 'dot':{...solid('frame'),borderRadius:'50%'},'dot-supply':{...solid('supply'),borderRadius:'50%'},
 'arrow-supply':centred(13,'400','supply'),'arrow-return':centred(13,'400','return'),
 // breaker: closed = filled, open = hollow, tripped = red
 'bkr-closed':{...box('live','live','2px'),borderWidth:'2px'},
 'bkr-open':{...box('white','live','2px'),borderWidth:'2px'},
 'bkr-bad':{...box('sev-critical','sev-critical','2px'),borderWidth:'2px'},
 'bkr-comm':{...box('white','state-comm','2px'),borderStyle:'dashed',borderWidth:'2px'},
 'eq':box('white','frame','4px'),
 // round machine symbol: a coloured ring round its icon
 'ring':{...box('white','live','50%'),borderWidth:'2px',...centred(16,'700')},
 'ring-run':{...box('white','ok','50%'),borderWidth:'3px',...centred(16,'700','ok')},
 'ring-bad':{...box('white','sev-critical','50%'),borderWidth:'3px',...centred(16,'700','sev-critical')},
 'ring-comm':{...box('white','state-comm','50%'),borderStyle:'dashed',borderWidth:'2px',...centred(16,'700','state-comm')},
 'round':{borderRadius:'50%'},
 'winding':{...box('white','supply','50%'),borderWidth:'2px'},
 'nav':{backgroundColor:v('bar'),padding:'8px 16px'},
 'nav-title':{...text(16,'700','white'),marginRight:'40px'},
 'nav-item':{backgroundColor:v('bar-btn'),...text(14,'600','white'),borderRadius:'4px',borderStyle:'none',padding:'0'},
 'nav-item-active':{backgroundColor:v('accent')},
 'btn':{...box('bar-btn','bar-btn'),color:v('white'),padding:'6px 12px'}};

// chart key: a bar in the pen's colour beside the pen's name
PENS.forEach((_,i)=>CLASSES[`key-${i+1}`]={color:v('text-secondary'),fontSize:'13px',...line(`pen-${i+1}`,'solid','Left'),borderLeftWidth:'12px',paddingLeft:'6px'});

// styles for the hover state of a class
export const HOVER={'link':{textDecoration:'underline'},'nav-item':{backgroundColor:v('accent')}};
