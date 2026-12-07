// Operator screens (Perspective views). Read only: no screen writes to the controller.
// Every state is shown as a word as well as a colour.
import {ALARMS} from '../plc/src/demo.mjs';
import {TREE} from './tags.mjs';

import {PENS} from './theme.mjs';
// status kind -> [style class, shape before the word]. Normal is grey; shapes and words carry state too (docs/DESIGN.md 4)
const KIND={ok:['pill-normal',''],warn:['pill-warn','■ '],bad:['pill-fault','▲ '],off:['pill-off',''],none:['pill-comm','◇ ']};
export const used=new Set();   // tag paths the screens read, checked by build.mjs
const ref=path=>{used.add(path);return`{[default]${path}}`};

/* ---------- component helpers ---------- */
let n=0;
const node=(type,props={},o={})=>({type,meta:{name:o.name||`c${++n}`},props,...(o.position?{position:o.position}:{}),
 ...(o.propConfig?{propConfig:o.propConfig}:{}),...(o.children?{children:o.children}:{}),...(o.events?{events:o.events}:{})});
const flex=(direction,children,style={},o={})=>node('ia.container.flex',{direction,style:{gap:'8px',...style},...(o.wrap?{wrap:'wrap'}:{})},{children,position:o.position});
const label=(text,style={},position={shrink:0},propConfig)=>node('ia.display.label',{text,style:{classes:'text-body',...style}},{position,propConfig});
const expr=expression=>({binding:{type:'expr',config:{expression}}});
const mapped=(path,mappings,fallback)=>({binding:{type:'tag',config:{mode:'direct',tagPath:ref(path).slice(1,-1)},
 transforms:[{type:'map',inputType:'scalar',outputType:'scalar',fallback,mappings:Object.entries(mappings).map(([k,v])=>({input:+k,output:v}))}]}});

// badge(cases, fallback): cases = [[condition expression, text, colour]], first true one wins
function badge(paths,cases,fallback){
 const good=paths.map(p=>`isGood(${ref(p)})`).join(' && ');
 const part=(txt,k,i)=>i===1?`"${KIND[k][1]}${txt}"`:`"pill ${KIND[k][0]}"`;
 const pick=i=>`if(!(${good}), ${part('NO DATA','none',i)}, ${cases.reduceRight((rest,c)=>`if(${c[0]}, ${part(c[1],c[2],i)}, ${rest})`,part(fallback[0],fallback[1],i))})`;
 return label('',{},{shrink:0,basis:'130px'},{'props.text':expr(pick(1)),'props.style.classes':expr(pick(2))});
}
const number=(path,format,unit)=>label('',{classes:'value'},{shrink:0,basis:'90px'},
 {'props.text':expr(`if(isGood(${ref(path)}), numberFormat(${ref(path)}, "${format}") + " ${unit}", "-")`)});
const NAME={grow:1,shrink:1,basis:'140px'};
const line=(first,items)=>flex('row',[first,...items],{alignItems:'center'},{position:{shrink:0}});
const row=(name,...items)=>line(label(name,{},NAME),items);
// equipment rows: of(component, popup title, label inside the popup, items). link=false for a second row of the same equipment
const DETAILS=new Map();   // component -> {title, status: label -> items}
const of=(comp,title,as,items,name,link=true)=>{
 const d=DETAILS.get(comp)??{title,status:new Map()};DETAILS.set(comp,d);d.status.set(as,items);
 if(!link)return row(name,...items);
 return line(node('ia.input.button',{text:name,justify:'start',style:{classes:'link'}},{position:NAME,events:{component:{onActionPerformed:{type:'popup',scope:'C',
  config:{type:'open',id:'detail',viewPath:`Detail/${comp}`,viewParams:{},title:d.title,modal:true,overlayDismiss:true,showCloseIcon:true,draggable:true,resizable:true,viewportBound:true}}}}}),items)};
const card=(title,rows,basis='360px')=>flex('column',[label(title,{classes:'card-title'}),...rows],
 {classes:'card'},{position:{basis,grow:1,shrink:0}});
const page=children=>flex('column',children,{classes:'page',overflow:'auto'});
const cards=items=>flex('row',items,{alignItems:'stretch'},{wrap:true,position:{shrink:0}});

/* ---------- equipment rows ---------- */
const breaker=(name,comp)=>{const t=`PLC/${comp}/BKR_${comp}`,p=m=>`${t}/${m}`,has=m=>`${ref(p(m))}`;
 const title=ALARMS.find(a=>a.id===`${comp}_Trip`).desc.replace(' tripped','');
 return of(comp,title,'Position',[badge(['Tripped','FailClose','FailOpen','Discrepancy','IsClosed','IsOpen'].map(p),[
  [has('Tripped'),'TRIPPED','bad'],[`${has('FailClose')} || ${has('FailOpen')} || ${has('Discrepancy')}`,'FAILED','bad'],
  [has('IsClosed'),'CLOSED','ok'],[has('IsOpen'),'OPEN','off']],['MOVING','warn'])],name)};
const motor=(name,id)=>{const p=m=>`PLC/${id}/MTR_${id}/${m}`;
 return of(id,name,'State',[badge(['Faulted','Running','Waiting','RunOut'].map(p),[[ref(p('Faulted')),'FAULT','bad'],[ref(p('Running')),'RUNNING','ok'],[ref(p('RunOut')),'STARTING','warn'],[ref(p('Waiting')),'WAITING','warn']],['STOPPED','off'])],name)};
const utility=u=>{const ok=`PLC/${u}/${u}_Ok`,v=`PLC/${u}/${u}_VoltPct`;
 return of(u,`Utility ${u[1]}`,'Supply',[number(v,'0','%'),badge([ok],[[ref(ok),'HEALTHY','ok']],['LOST','bad'])],`Utility ${u[1]}`)};
const BLOCKS=[['I','Data hall'],['M','Cooling plant'],['B','Building services']];
const board=([k,what])=>{const v=`PLC/SWB${k}/I_SWB${k}_VoltOk`,g=`PLC/GEN${k}_SWB${k}/BKR_GEN${k}_SWB${k}/IsClosed`;
 return of(`SWB${k}`,`${what} switchboard`,'Supplied by',[badge([v,g],[[`!${ref(v)}`,'DEAD','bad'],[ref(g),'GENERATOR','warn']],['UTILITY','ok'])],what)};
const STATES={0:'Stopped',1:'Start delay',2:'Cranking',3:'Resting',4:'Warming up',5:'Ready',6:'Cooling down'};
const STEPS={0:'On utility',10:'Waiting for generator',20:'Opening incomer',30:'Closing generator breaker',40:'On generator',45:'Dropping generator',50:'Opening generator breaker',60:'Closing incomer',90:'LOCKED OUT'};
const REASONS={0:'-',1:'Automatic transfer off',2:'Waiting for generator',3:'Incomer tripped',4:'Breaker failed',5:'Generator unavailable'};
const stateText=(path,map,basis='200px')=>label('',{classes:'value'},{shrink:0,basis},{'props.text':mapped(path,map,'-')});
const generator=([k,what])=>{const p=`PLC/GEN${k}/GEN_GEN${k}`;
 const title=`${what} generator`;
 return[of(`GEN${k}`,title,'Engine',[stateText(`${p}/State`,STATES,'110px'),badge([`${p}/FailStart`,`${p}/FailRun`,`${p}/Ready`],
   [[ref(`${p}/FailStart`),'NO START','bad'],[ref(`${p}/FailRun`),'STOPPED','bad'],[ref(`${p}/Ready`),'READY','ok']],['STANDBY','off'])],what),
  of(`GEN${k}`,title,'Fuel',[number(`PLC/GEN${k}/GEN${k}_FuelPct`,'0','%')],'Fuel',false)]};
const transfer=([k,what])=>{const p=`PLC/SWB${k}/ATS_SWB${k}`;
 const c=`SWB${k}`,title=`${what} switchboard`;
 return[of(c,title,'Changeover',[stateText(`${p}/SeqStep`,STEPS)],what),of(c,title,'Blocked by',[stateText(`${p}/BlockReason`,REASONS)],'Blocked by',false)]};
const ups=(name,id)=>{const b=`PLC/${id}/I_${id}_OnBattery`;
 return of(id,name,'Battery',[number(`PLC/${id}/${id}_SocPct`,'0','%'),badge([b],[[ref(b),'ON BATTERY','warn']],['ON MAINS','ok'])],name)};
const transformer=([k,what])=>{const c=`TX${k}`,title=`${what} transformer`;
 return[of(c,title,'Load',[number(`PLC/${c}/${c}_LoadPct`,'0','%')],`${what} load`),
  of(c,title,'Winding temperature',[number(`PLC/${c}/${c}_WindingC`,'0','°C')],'Winding temperature',false)]};
const storage=()=>of('TES','Thermal storage','Level',[number('PLC/TES/TES_LevelPct','0','%')],'Thermal storage');
const hall=(name,as,tag,format,unit)=>of('HALL','Data hall',as,[number(`PLC/HALL/${tag}`,format,unit)],name);
const ROOM=[['Coolant distribution unit','CDU'],['Room air handler','CAHU'],['Fan wall','FWU'],['Electrical room air handler','AHU']];
const roomUnits=()=>ROOM.map(([name,id])=>motor(name,id));

/* ---------- pages ---------- */
const alarmTable=basis=>node('ia.display.alarmstatustable',{refreshRate:1000,style:{}},{position:{basis,grow:1,shrink:0}});
const banner=()=>{const fo='PLC/Site/FO_Code';
 return flex('row',[
  badge([fo],[],['PLC DATA OK','ok']),
  label('First cause:',{classes:'text-strong'}),
  label('',{classes:'text-heading'},{grow:1,shrink:1},{'props.text':mapped(fo,{0:'None recorded',...Object.fromEntries(ALARMS.map(a=>[a.code,a.desc]))},'No data from the PLC')})
 ],{classes:'banner',alignItems:'center'},{position:{shrink:0}})};

const overview=()=>page([banner(),cards([
 card('Utility and battery',[utility('UA'),utility('UB'),ups('Main battery','BATT')]),
 card('Switchboards',BLOCKS.map(board)),
 card('Generators',BLOCKS.flatMap(generator),'400px'),
 card('Cooling',[motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),storage(),...roomUnits()]),
 card('Data hall',[hall('Temperature','Temperature','HALL_TempC','0.0','°C'),hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%'),
  (()=>{const l='PLC/LDS/I_LDS_Leak';return of('LDS','Leak sensor','State',[badge([l],[[ref(l),'LEAK','bad']],['DRY','ok'])],'Leak sensor')})()])]),
 label('Active alarms',{classes:'text-heading'}),alarmTable('320px')]);

const power=()=>page([banner(),cards([
 card('Utility',[utility('UA'),utility('UB')]),
 card('Battery UPS',[breaker('Output breaker','UPSTXU_UPSOUT'),breaker('Bypass breaker','UPSIN_UPSOUT'),ups('Main battery','BATT'),ups('Cooling UPS','UPSM'),ups('Services UPS','UPSS')]),
 card('Feeders to transformers',BLOCKS.map(([k,what])=>breaker(what,`RMU${k}_TX${k}`))),
 card('Transformers',BLOCKS.flatMap(transformer)),
 card('Incomers',BLOCKS.map(([k,what])=>breaker(what,`TX${k}_SWB${k}`))),
 card('Generator breakers',BLOCKS.map(([k,what])=>breaker(what,`GEN${k}_SWB${k}`))),
 card('Switchboards',BLOCKS.map(board)),
 card('Changeover',BLOCKS.flatMap(transfer)),
 card('Generators',BLOCKS.flatMap(generator))])]);

const cooling=()=>page([banner(),cards([
 card('Machines',[motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),breaker('Chiller feeder','SWBM_CH')]),
 card('Room cooling',roomUnits()),
 card('Supplies',[board(BLOCKS[1]),ups('Cooling UPS','UPSM')]),
 card('Chilled water',[storage(),
  (()=>{const s='PLC/CH/CHW_Short';return of('CH','Chillers','Capacity',[badge([s],[[ref(s),'SHORT','bad']],['ENOUGH','ok'])],'Capacity')})()]),
 card('Data hall',[hall('Temperature used','Temperature','HALL_TempC','0.0','°C'),hall('Sensor A','Sensor A','HALL_TempA_C','0.0','°C'),
  hall('Sensor B','Sensor B','HALL_TempB_C','0.0','°C'),hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%')])])]);

const alarms=()=>page([banner(),label('Active alarms',{classes:'text-heading'}),alarmTable('600px')]);
const journal=()=>page([label('Alarm history (stored in the database)',{classes:'text-heading'}),
 node('ia.display.alarmjournaltable',{name:'journal',refreshRate:5000},{position:{basis:'600px',grow:1,shrink:0}})]);

// pens: [alias, tag path]
const chart=(title,pens,position={basis:'520px',grow:1,shrink:0})=>{pens.forEach(p=>used.add(p[1]));
 const key=flex('row',pens.map(([alias],i)=>label(alias,{classes:`key-${i+1}`})),{},{wrap:true,position:{shrink:0}});
 return flex('column',[label(title,{classes:'text-heading'}),key,node('ia.chart.timeseries',
  {series:[{name:'data',data:[]}],
   plots:[{relativeWeight:1,trends:[{visible:true,type:'line',series:'data',interpolation:'curveStepAfter',breakLine:false,
    columns:pens.map(([key],i)=>({key,color:PENS[i%PENS.length]}))}]}]},
  {position:{basis:'280px',grow:1},propConfig:{'props.series[0].data':{binding:{type:'tag-history',config:{
   dateRange:{mostRecent:'30',mostRecentUnits:'MIN'},polling:{enabled:true,rate:'5'},returnFormat:'Wide',valueFormat:'DATASET',aggregate:'LastValue',
   returnSize:{type:'FIXED',numRows:'360'},tags:pens.map(([alias,path])=>({alias,path:`[default]${path}`}))}}}}})],
  {classes:'card'},{position})};
const trends=()=>page([cards([
 chart('Data hall temperature, °C',[['Used','PLC/HALL/HALL_TempC'],['Sensor A','PLC/HALL/HALL_TempA_C'],['Sensor B','PLC/HALL/HALL_TempB_C']]),
 chart('Transformer load, %',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_LoadPct`])),
 chart('Transformer winding, °C',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_WindingC`])),
 chart('Battery charge, %',[['Main battery','PLC/BATT/BATT_SocPct'],['Cooling UPS','PLC/UPSM/UPSM_SocPct'],['Services UPS','PLC/UPSS/UPSS_SocPct']]),
 chart('Storage and fuel, %',[['Thermal storage','PLC/TES/TES_LevelPct'],...BLOCKS.map(([k,what])=>[`${what} fuel`,`PLC/GEN${k}/GEN${k}_FuelPct`])])])]);

/* ---------- equipment popup (read only) ---------- */
const signal=(comp,t)=>{const path=`PLC/${comp}/${t.name}`;
 const text=t.dataType==='Boolean'?`if(${ref(path)}, "YES", "NO")`:`numberFormat(${ref(path)}, "0.#")`;
 return row(t.documentation,label('',{classes:'value'},{shrink:0,basis:'80px'},{'props.text':expr(`if(isGood(${ref(path)}), ${text}, "-")`)}))};
const alarmRow=a=>{const p=`PLC/${a.comp}/${a.tag}/Active`;return row(a.desc,badge([p],[[ref(p),'ACTIVE','bad']],['NORMAL','ok']))};
const detail=(comp,{status})=>{
 const tags=(TREE.PLC[comp]._tags??[]).filter(t=>!t.name.endsWith('_Raw'));
 // trend the analog values; equipment without any trends its on/off signals
 const analog=tags.filter(t=>t.dataType==='Float4'),pens=(analog.length?analog:tags.filter(t=>t.historyEnabled)).slice(0,PENS.length);
 const alarms=ALARMS.filter(a=>a.comp===comp);
 // two columns, so the popup fits a 1920x1080 browser window without scrolling
 const column=(children,basis,grow)=>flex('column',children,{},{position:{basis,grow,shrink:0}});
 const stack=(title,rows)=>flex('column',[label(title,{classes:'card-title'}),...rows],{classes:'card'},{position:{shrink:0}});
 return flex('row',[
  column([stack('Status',[...status].map(([as,items])=>row(as,...items))),
   stack('Signals',tags.map(t=>signal(comp,t))),
   stack('Alarms',alarms.length?alarms.map(alarmRow):[label('No alarms for this equipment')])],'600px',0),
  column([chart('Last 30 minutes',pens.map(t=>[t.documentation.replace(/[^\w ]+/g,' '),`PLC/${comp}/${t.name}`]),{basis:`${280+26*pens.length}px`,shrink:0})],'440px',1)],
  {classes:'page',overflow:'auto'})};

/* ---------- incident report (docs/DESIGN.md 8): stored advice, not live data. Its only write is the engineer's verdict, to the database ---------- */
const reportPage=()=>{
 const list=ref('PLC/Report/List'),good=`isGood(${list})`;
 // the report picked in the table, else the newest
 const field=name=>`if(${good}, coalesce(lookup(${list}, {view.custom.id}, ${list}[0,"${name}"], "id", "${name}"), ""), "")`;
 const text=(expression,classes='rca-text')=>label('',{classes},{shrink:0},{'props.text':expr(expression)});
 const part=(title,name)=>flex('column',[label(title,{classes:'card-title'}),text(field(name))],{classes:'card'},{position:{shrink:0}});
 // each event opens its equipment popup, where there is one
 const titles=JSON.stringify(Object.fromEntries([...DETAILS].map(([comp,d])=>[comp,d.title])));
 const column=([field,title,width])=>({field,visible:true,sortable:false,header:{title},...(width?{width,strictWidth:true}:{})});
 const script=body=>({component:body});
 const events=node('ia.display.table',{columns:[['t','Time (UTC)',100],['text','Event',0],['open','Equipment',110]].map(column).concat({field:'comp',visible:false}),pager:{bottom:false,top:false}},
  {name:'events',position:{basis:'320px',shrink:0},propConfig:{'props.data':{binding:{type:'expr',config:{expression:field('timeline')},
    transforms:[{type:'script',code:`\tif not value:\n\t\treturn []\n\tnames = ${titles}\n\trows = system.util.jsonDecode(value)\n\tfor r in rows:\n\t\tr["open"] = "Open >" if r["comp"] in names else ""\n\treturn rows`}]}}},
   events:script({onRowClick:{type:'script',scope:'G',config:{script:`\tnames = ${titles}\n\tcomp = event.value["comp"]\n\tif comp in names:\n\t\tsystem.perspective.openPopup("detail", "Detail/" + comp, title=names[comp], modal=True, overlayDismiss=True, showCloseIcon=True, draggable=True, resizable=True, viewportBound=True)`}}})});
 const verdict=word=>node('ia.input.button',{text:word},{position:{shrink:0},
  propConfig:{'custom.report':expr(field('id')),'custom.headline':expr(field('headline'))},
  events:script({onActionPerformed:{type:'script',scope:'G',config:{script:`\tif not self.custom.report:\n\t\treturn\n\tauth = self.session.props.auth\n\tuser = auth.user.userName if auth.authenticated else "anonymous"\n\ttry:\n\t\tsystem.db.runPrepUpdate("insert into rca_feedback(report_id,username,verdict,note,headline) values(?,?,?,?,?)", [self.custom.report, user, "${word}", self.view.custom.note, self.custom.headline], "db")\n\t\tself.view.custom.note = ""\n\t\tself.view.custom.saved = "Saved. Thank you."\n\texcept:\n\t\tself.view.custom.saved = "Failed to save. Try again."`}}})});
 const feedback=flex('column',[label('Was this right?',{classes:'card-title'}),
  flex('row',[verdict('Right'),verdict('Partly right'),verdict('Wrong'),
   node('ia.input.text-field',{placeholder:'Optional note',text:''},{position:{basis:'200px',grow:1},propConfig:{'props.text':{binding:{type:'property',config:{path:'view.custom.note',bidirectional:true}}}}})],{},{position:{shrink:0}}),
  text('{view.custom.saved}','text-strong'),text(`if(${field('verdict')} = "", "No verdict yet.", "Last verdict: " + ${field('verdict')})`,'text-body')],{classes:'card'},{position:{shrink:0}});
 const table=node('ia.display.table',{columns:[['started','Started (UTC)',170],['headline','Likely cause',0],['state','State',80]]
   .map(([field,title,width])=>({field,visible:true,sortable:false,header:{title},...(width?{width,strictWidth:true}:{})}))
   .concat({field:'id',visible:false})},   // hidden, but the selection script needs it
  {name:'list',position:{basis:'560px',shrink:0},propConfig:{'props.data':{binding:{type:'tag',config:{mode:'direct',tagPath:'[default]PLC/Report/List'}}}},
   events:{component:{onSelectionChange:{type:'script',scope:'G',config:{script:'\trows = self.props.selection.data\n\tif rows:\n\t\tself.view.custom.id = rows[0]["id"]\n\t\tself.view.custom.note = ""\n\t\tself.view.custom.saved = ""'}}}}});
 const frame=flex('column',[
  flex('row',[label('RULES',{classes:'rca-tag'}),label('Advice from fixed rules. Not live data.',{classes:'text-strong'}),
   text(`${field('data_window')} + if(${field('state')} = "Active", "  ·  Still active", "")`,'text-body')],{alignItems:'center'},{position:{shrink:0}}),
  text(field('headline'),'rca-headline'),
  text(`if(${field('confidence')} = "", "", "Confidence " + ${field('confidence')})`,'text-strong'),
  // the verdict sits beside the summary, so it is in view without scrolling
  flex('row',[flex('column',[part('In plain words','summary')],{},{position:{basis:'0px',grow:1}}),flex('column',[feedback],{},{position:{basis:'0px',grow:1}})],{},{position:{shrink:0}}),
  flex('row',[flex('column',[part('Cause, what to inspect and how to fix','advice')],{},{position:{basis:'0px',grow:1}}),
   flex('column',[part('What followed','followed'),flex('column',[label('Timeline (UTC): select an event to see its equipment',{classes:'card-title'}),events],{classes:'card'},{position:{shrink:0}})],{},{position:{basis:'0px',grow:1}})],{},{position:{shrink:0}})],
  {classes:'rca-frame',overflow:'auto'},{position:{basis:'600px',grow:1,shrink:1}});
 const stale=label('▲ The report service is not running, or its data cannot be read. This page may be out of date.',{classes:'pill pill-warn'},{shrink:0},
  {'position.display':expr(`!${good} || coalesce(${list}[0,"age"], 999) > 30`)});
 return page([stale,node('ia.container.flex',{direction:'row',style:{gap:'8px'}},{name:'body',children:[table,frame],position:{basis:'0px',grow:1}})])};

export const PAGES=[['/','Overview',overview],['/power','Power',power],['/cooling','Cooling',cooling],['/alarms','Alarms',alarms],['/report','Report',reportPage],['/history','History',journal],['/trends','Trends',trends]];
const nav=()=>flex('row',[label('RootTrace',{classes:'nav-title'},{shrink:0}),
 ...PAGES.map(([url,title])=>node('ia.input.button',{text:title,style:{classes:'nav-item'}},{position:{shrink:0},
  propConfig:{'props.style.classes':expr(`if({page.props.path} = "${url}", "nav-item nav-item-active", "nav-item")`)},
  events:{component:{onActionPerformed:{type:'nav',scope:'C',config:{page:url}}}}}))],
 {classes:'nav',alignItems:'stretch',overflow:'hidden',gap:'0px'});

// pages are built first: building them fills DETAILS
export const VIEWS=()=>{const pages=PAGES.map(([,title,build])=>[title,build(),[1200,800]]);
 return[['Nav',nav(),[1200,56]],...pages,...[...DETAILS].map(([comp,d])=>[`Detail/${comp}`,detail(comp,d),[1100,820]])]};
export const PAGE_CONFIG={pages:Object.fromEntries(PAGES.map(([url,title])=>[url,{title,viewPath:title}])),
 sharedDocks:{cornerPriority:'top-bottom',top:[{anchor:'fixed',content:'push',handle:'hide',id:'nav',modal:false,resizable:false,show:'visible',size:56,viewPath:'Nav',viewParams:{}}]}};
