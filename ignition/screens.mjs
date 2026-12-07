// Operator screens (Perspective views). Read only: no screen writes to the controller.
// Every state is shown as a word as well as a colour.
import {ALARMS} from '../plc/src/demo.mjs';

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
const row=(name,...items)=>flex('row',[label(name,{},{grow:1,shrink:1,basis:'140px'}),...items],{alignItems:'center'},{position:{shrink:0}});
const card=(title,rows,basis='360px')=>flex('column',[label(title,{classes:'card-title'}),...rows],
 {classes:'card'},{position:{basis,grow:1,shrink:0}});
const page=children=>flex('column',children,{classes:'page',overflow:'auto'});
const cards=items=>flex('row',items,{alignItems:'stretch'},{wrap:true,position:{shrink:0}});

/* ---------- equipment rows ---------- */
const breaker=(name,comp)=>{const t=`PLC/${comp}/BKR_${comp}`,p=m=>`${t}/${m}`,has=m=>`${ref(p(m))}`;
 return row(name,badge(['Tripped','FailClose','FailOpen','Discrepancy','IsClosed','IsOpen'].map(p),[
  [has('Tripped'),'TRIPPED','bad'],[`${has('FailClose')} || ${has('FailOpen')} || ${has('Discrepancy')}`,'FAILED','bad'],
  [has('IsClosed'),'CLOSED','ok'],[has('IsOpen'),'OPEN','off']],['MOVING','warn']))};
const motor=(name,id)=>{const p=m=>`PLC/${id}/MTR_${id}/${m}`;
 return row(name,badge(['Faulted','Running','Waiting','RunOut'].map(p),[[ref(p('Faulted')),'FAULT','bad'],[ref(p('Running')),'RUNNING','ok'],[ref(p('RunOut')),'STARTING','warn'],[ref(p('Waiting')),'WAITING','warn']],['STOPPED','off']))};
const utility=u=>{const ok=`PLC/${u}/${u}_Ok`,v=`PLC/${u}/${u}_VoltPct`;
 return row(`Utility ${u[1]}`,number(v,'0','%'),badge([ok],[[ref(ok),'HEALTHY','ok']],['LOST','bad']))};
const BLOCKS=[['I','Data hall'],['M','Cooling plant'],['B','Building services']];
const board=([k,what])=>{const v=`PLC/SWB${k}/I_SWB${k}_VoltOk`,g=`PLC/GEN${k}_SWB${k}/BKR_GEN${k}_SWB${k}/IsClosed`;
 return row(what,badge([v,g],[[`!${ref(v)}`,'DEAD','bad'],[ref(g),'GENERATOR','warn']],['UTILITY','ok']))};
const STATES={0:'Stopped',1:'Start delay',2:'Cranking',3:'Resting',4:'Warming up',5:'Ready',6:'Cooling down'};
const STEPS={0:'On utility',10:'Waiting for generator',20:'Opening incomer',30:'Closing generator breaker',40:'On generator',45:'Dropping generator',50:'Opening generator breaker',60:'Closing incomer',90:'LOCKED OUT'};
const REASONS={0:'-',1:'Automatic transfer off',2:'Waiting for generator',3:'Incomer tripped',4:'Breaker failed',5:'Generator unavailable'};
const stateText=(path,map)=>label('',{classes:'value'},{shrink:0,basis:'200px'},{'props.text':mapped(path,map,'-')});
const generator=([k,what])=>{const p=`PLC/GEN${k}/GEN_GEN${k}`;
 return[row(`${what} generator`,stateText(`${p}/State`,STATES),badge([`${p}/FailStart`,`${p}/FailRun`,`${p}/Ready`],
   [[ref(`${p}/FailStart`),'NO START','bad'],[ref(`${p}/FailRun`),'STOPPED','bad'],[ref(`${p}/Ready`),'READY','ok']],['STANDBY','off'])),
  row('Fuel',number(`PLC/GEN${k}/GEN${k}_FuelPct`,'0','%'))]};
const transfer=([k,what])=>{const p=`PLC/SWB${k}/ATS_SWB${k}`;
 return[row(what,stateText(`${p}/SeqStep`,STEPS)),row('Blocked by',stateText(`${p}/BlockReason`,REASONS))]};
const ups=(name,id)=>{const b=`PLC/${id}/I_${id}_OnBattery`;
 return row(name,number(`PLC/${id}/${id}_SocPct`,'0','%'),badge([b],[[ref(b),'ON BATTERY','warn']],['ON MAINS','ok']))};
const transformer=([k,what])=>[row(`${what} load`,number(`PLC/TX${k}/TX${k}_LoadPct`,'0','%')),row('Winding temperature',number(`PLC/TX${k}/TX${k}_WindingC`,'0','°C'))];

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
 card('Generators',BLOCKS.flatMap(generator)),
 card('Cooling',[motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),row('Thermal storage',number('PLC/TES/TES_LevelPct','0','%'))]),
 card('Data hall',[row('Temperature',number('PLC/HALL/HALL_TempC','0.0','°C')),row('Cooling demand',number('PLC/HALL/HALL_LoadPct','0','%')),
  (()=>{const l='PLC/LDS/I_LDS_Leak';return row('Leak sensor',badge([l],[[ref(l),'LEAK','bad']],['DRY','ok']))})()])]),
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
 card('Supplies',[board(BLOCKS[1]),ups('Cooling UPS','UPSM')]),
 card('Chilled water',[row('Thermal storage',number('PLC/TES/TES_LevelPct','0','%')),
  (()=>{const s='PLC/CH/CHW_Short';return row('Capacity',badge([s],[[ref(s),'SHORT','bad']],['ENOUGH','ok']))})()]),
 card('Data hall',[row('Temperature used',number('PLC/HALL/HALL_TempC','0.0','°C')),row('Sensor A',number('PLC/HALL/HALL_TempA_C','0.0','°C')),
  row('Sensor B',number('PLC/HALL/HALL_TempB_C','0.0','°C')),row('Cooling demand',number('PLC/HALL/HALL_LoadPct','0','%'))])])]);

const alarms=()=>page([banner(),label('Active alarms',{classes:'text-heading'}),alarmTable('600px')]);
const journal=()=>page([label('Alarm history (stored in the database)',{classes:'text-heading'}),
 node('ia.display.alarmjournaltable',{name:'journal',refreshRate:5000},{position:{basis:'600px',grow:1,shrink:0}})]);

// pens: [alias, tag path]
const chart=(title,pens)=>{pens.forEach(p=>used.add(p[1]));
 return flex('column',[label(title,{classes:'text-heading'}),node('ia.chart.timeseries',
  {series:[{name:'data',data:[]}],
   plots:[{relativeWeight:1,trends:[{visible:true,type:'line',series:'data',interpolation:'curveStepAfter',breakLine:false,
    columns:pens.map(([key],i)=>({key,color:PENS[i%PENS.length]}))}]}]},
  {position:{basis:'280px',grow:1},propConfig:{'props.series[0].data':{binding:{type:'tag-history',config:{
   dateRange:{mostRecent:'30',mostRecentUnits:'MIN'},polling:{enabled:true,rate:'5'},returnFormat:'Wide',valueFormat:'DATASET',aggregate:'LastValue',
   returnSize:{type:'FIXED',numRows:'360'},tags:pens.map(([alias,path])=>({alias,path:`[default]${path}`}))}}}}})],
  {classes:'card'},{position:{basis:'520px',grow:1,shrink:0}})};
const trends=()=>page([cards([
 chart('Data hall temperature, °C',[['Used','PLC/HALL/HALL_TempC'],['Sensor A','PLC/HALL/HALL_TempA_C'],['Sensor B','PLC/HALL/HALL_TempB_C']]),
 chart('Transformer load, %',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_LoadPct`])),
 chart('Transformer winding, °C',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_WindingC`])),
 chart('Battery charge, %',[['Main battery','PLC/BATT/BATT_SocPct'],['Cooling UPS','PLC/UPSM/UPSM_SocPct'],['Services UPS','PLC/UPSS/UPSS_SocPct']]),
 chart('Storage and fuel, %',[['Thermal storage','PLC/TES/TES_LevelPct'],...BLOCKS.map(([k,what])=>[`${what} fuel`,`PLC/GEN${k}/GEN${k}_FuelPct`])])])]);

export const PAGES=[['/','Overview',overview],['/power','Power',power],['/cooling','Cooling',cooling],['/alarms','Alarms',alarms],['/history','History',journal],['/trends','Trends',trends]];
const nav=()=>flex('row',[label('RootTrace',{classes:'nav-title'},{shrink:0}),
 ...PAGES.map(([url,title])=>node('ia.input.button',{text:title,style:{classes:'nav-item'}},{position:{shrink:0},
  propConfig:{'props.style.classes':expr(`if({page.props.path} = "${url}", "nav-item nav-item-active", "nav-item")`)},
  events:{component:{onActionPerformed:{type:'nav',scope:'C',config:{page:url}}}}}))],
 {classes:'nav',alignItems:'stretch',overflow:'hidden',gap:'0px'});

export const VIEWS=()=>[['Nav',nav(),[1200,56]],...PAGES.map(([,title,build])=>[title,build(),[1200,800]])];
export const PAGE_CONFIG={pages:Object.fromEntries(PAGES.map(([url,title])=>[url,{title,viewPath:title}])),
 sharedDocks:{cornerPriority:'top-bottom',top:[{anchor:'fixed',content:'push',handle:'hide',id:'nav',modal:false,resizable:false,show:'visible',size:56,viewPath:'Nav',viewParams:{}}]}};
