// Theme and style classes for the operator screens. Rules: docs/DESIGN.md. Edit here, not in gateway/.
// Screens name classes only; every colour lives in TOKENS.
export const TOKENS={
 'bg-app':'#1B1E23','bg-panel':'#242830','bg-raised':'#2E333C','border':'#434B57',
 'text-primary':'#E8EAED','text-secondary':'#B6BCC7','text-muted':'#9AA2AF','text-disabled':'#7C8594','accent':'#5AB0F0',
 'sev-critical':'#FF5C5C','sev-high':'#FF9A3D','sev-medium':'#F2CC30','sev-low':'#5AA9FF','state-ok':'#4CC38A','state-comm':'#C58BFF','ai':'#B79CFF',
 // chart pens: not alarm colours (docs/DESIGN.md 2.1)
 'pen-1':'#5AB0F0','pen-2':'#E8EAED','pen-3':'#9AA2AF','pen-4':'#4CC38A','pen-5':'#C58BFF'};
export const PENS=['pen-1','pen-2','pen-3','pen-4','pen-5'].map(k=>TOKENS[k]);

// Perspective's own neutral scale, remapped so built-in components (tables, buttons) follow our greys
const NEUTRAL={10:'bg-app',20:'bg-panel',30:'bg-raised',40:'border',50:'text-disabled',60:'text-disabled',70:'text-muted',80:'text-secondary',90:'text-secondary',100:'text-primary'};
// copy of the built-in dark-cool theme, then our variables
export const THEME_NAME='roottrace';
export const THEME_FILES={
 'config.json':{entrypoint:'index.css',isPrivate:false},
 'index.css':`@import "./variables.css";
@import "../light/fonts.css";
@import "../dark/globals.css";
@import "../light/app/index.css";
@import "../light/common/index.css";
@import "../light/designer/index.css";
@import "../light/palette/index.css";
@import "../dark/palette/index.css";
`,
 'variables.css':`@import "../dark/variables.css";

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
const PILL={padding:'2px 8px',borderRadius:'4px',fontWeight:'600',textAlign:'center',fontSize:'13px'};
// named styles. Layout (gap, size, alignment) stays in the views; colour, type and borders live here.
export const CLASSES={
 'page':{backgroundColor:v('bg-app'),color:v('text-primary'),padding:'12px'},
 'card':{backgroundColor:v('bg-panel'),...line('border'),borderRadius:'8px',padding:'12px',color:v('text-primary')},
 'card-title':{color:v('text-primary'),fontWeight:'600',fontSize:'16px',...line('border','solid','Bottom'),paddingBottom:'4px'},
 'banner':{backgroundColor:v('bg-panel'),...line('border'),borderRadius:'8px',padding:'8px 12px',color:v('text-primary')},
 // equipment name that opens its popup: underlined, so it reads as a link without colour
 'link':{backgroundColor:'transparent',color:v('text-primary'),fontSize:'14px',fontWeight:'400',borderStyle:'none',padding:'0',minHeight:'24px',height:'24px',justifyContent:'flex-start',textAlign:'left',textDecoration:'underline',textDecorationColor:v('accent'),textUnderlineOffset:'4px',cursor:'pointer',marginLeft:'-4px'},
 // stored advice, not live data (docs/DESIGN.md 8.2): dashed frame in the AI colour, no mono live values
 'rca-frame':{backgroundColor:v('bg-app'),color:v('text-primary'),...line('ai','dashed'),borderRadius:'8px',padding:'12px'},
 'rca-tag':{color:v('ai'),...line('ai'),borderRadius:'4px',padding:'2px 8px',fontSize:'13px',fontWeight:'600'},
 'rca-headline':{color:v('text-primary'),fontSize:'18px',fontWeight:'600',whiteSpace:'normal'},
 'rca-text':{color:v('text-primary'),fontSize:'14px',whiteSpace:'pre-wrap',lineHeight:'1.5'},
 'text-body':{color:v('text-primary'),fontSize:'14px'},
 'text-strong':{color:v('text-primary'),fontSize:'14px',fontWeight:'600'},
 'text-heading':{color:v('text-primary'),fontSize:'16px',fontWeight:'600'},
 'value':{color:v('text-primary'),fontSize:'14px',fontFamily:"'JetBrains Mono', ui-monospace, monospace",textAlign:'right'},
 'pill':PILL,
 'pill-normal':{color:v('text-secondary'),...line('border')},
 'pill-off':{color:v('text-muted'),...line('border')},
 'pill-warn':{color:v('bg-app'),backgroundColor:v('sev-medium'),...line('sev-medium')},
 'pill-fault':{color:v('bg-app'),backgroundColor:v('sev-high'),...line('sev-high')},
 'pill-comm':{color:v('state-comm'),...line('state-comm','dashed')},
 'nav':{backgroundColor:v('bg-raised'),...line('border','solid','Bottom'),padding:'0 16px'},
 'nav-title':{color:v('text-primary'),fontSize:'18px',fontWeight:'600',letterSpacing:'0.5px',marginRight:'24px'},
 // tabs: flat, with a 2 px bar under the current page (bar + brighter text, not colour alone)
 'nav-item':{backgroundColor:'transparent',color:v('text-secondary'),fontSize:'14px',fontWeight:'500',padding:'0 16px',borderRadius:'0',
  borderTopWidth:'0',borderLeftWidth:'0',borderRightWidth:'0',borderBottomWidth:'3px',borderBottomStyle:'solid',borderBottomColor:'transparent'},
 'nav-item-active':{backgroundColor:v('bg-panel'),color:v('text-primary'),fontWeight:'600',borderBottomColor:v('accent')},
 'btn':{backgroundColor:v('bg-panel'),color:v('text-primary'),...line('border'),borderRadius:'4px',padding:'6px 12px'}};

// chart key: a bar in the pen's colour beside the pen's name
PENS.forEach((_,i)=>CLASSES[`key-${i+1}`]={color:v('text-secondary'),fontSize:'13px',...line(`pen-${i+1}`,'solid','Left'),borderLeftWidth:'12px',paddingLeft:'6px'});

// styles for the hover state of a class
export const HOVER={'link':{color:v('accent')},'nav-item':{backgroundColor:v('bg-panel'),color:v('text-primary')}};
