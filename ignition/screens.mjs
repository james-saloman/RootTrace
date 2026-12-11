// Operator screens (Perspective views). The only controller write is a fix the agent proposed and a person approves
// on the Report screen, and only for a command in fixes.mjs.
// Every state is shown as a word as well as a colour.
import {ALARMS} from '../plc/src/demo.mjs';
import {TREE} from './tags.mjs';

import {PENS} from './theme.mjs';
import {FIXES,ALARM_PATH,EXPIRE_MIN} from './fixes.mjs';
// status kind -> [style class, shape before the word]. Normal is grey; shapes and words carry state too (docs/DESIGN.md 4)
const KIND={ok:['pill-normal',''],warn:['pill-warn','■ '],bad:['pill-fault','▲ '],off:['pill-off',''],none:['pill-comm','◇ ']};
export const used=new Set();   // tag paths the screens read, checked by build.mjs
const ref=path=>{used.add(path);return`{[default]${path}}`};

/* ---------- component helpers ---------- */
let n=0;
const node=(type,props={},o={})=>({type,meta:{name:o.name||`c${++n}`},props,...(o.position?{position:o.position}:{}),
 ...(o.propConfig?{propConfig:o.propConfig}:{}),...(o.children?{children:o.children}:{}),...(o.events?{events:o.events}:{})});
const flex=(direction,children,style={},o={})=>node('ia.container.flex',{direction,style:{gap:'8px',...style},...(style.alignItems?{alignItems:style.alignItems}:{}),...(o.wrap?{wrap:'wrap'}:{})},{children,position:o.position});
const label=(text,style={},position={shrink:0},propConfig)=>node('ia.display.label',{text,style:{classes:'text-body',...style}},{position,propConfig});
const expr=expression=>({binding:{type:'expr',config:{expression}}});
const mapped=(path,mappings,fallback)=>({binding:{type:'tag',config:{mode:'direct',tagPath:ref(path).slice(1,-1)},
 transforms:[{type:'map',inputType:'scalar',outputType:'scalar',fallback,mappings:Object.entries(mappings).map(([k,v])=>({input:+k,output:v}))}]}});

// badge(cases, fallback): cases = [[condition expression, text, colour]], first true one wins
function badge(paths,cases,fallback){
 const good=paths.map(p=>`isGood(${ref(p)})`).join(' && ');
 const part=(txt,k,i)=>i===1?`"${KIND[k][1]}${txt}"`:`"pill ${KIND[k][0]}"`;
 const pick=i=>`if(!(${good}), ${part('NO DATA','none',i)}, ${cases.reduceRight((rest,c)=>`if(${c[0]}, ${part(c[1],c[2],i)}, ${rest})`,part(fallback[0],fallback[1],i))})`;
 return label('',{},{shrink:0,basis:'100px'},{'props.text':expr(pick(1)),'props.style.classes':expr(pick(2))});
}
const number=(path,format,unit)=>label('',{classes:'value'},{shrink:0,basis:'64px'},
 {'props.text':expr(`if(isGood(${ref(path)}), numberFormat(${ref(path)}, "${format}") + " ${unit}", "-")`)});
const NAME={grow:1,shrink:1,basis:'100px'};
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
  [has('Tripped'),'Tripped','bad'],[`${has('FailClose')} || ${has('FailOpen')} || ${has('Discrepancy')}`,'Failed','bad'],
  [has('IsClosed'),'Closed','ok'],[has('IsOpen'),'Open','off']],['MOVING','warn'])],name)};
const motor=(name,id)=>{const p=m=>`PLC/${id}/MTR_${id}/${m}`;
 return of(id,name,'State',[badge(['Faulted','Running','Waiting','RunOut'].map(p),[[ref(p('Faulted')),'Fault','bad'],[ref(p('Running')),'Running','ok'],[ref(p('RunOut')),'Starting','warn'],[ref(p('Waiting')),'Waiting','warn']],['Stopped','off'])],name)};
const utility=u=>{const ok=`PLC/${u}/${u}_Ok`,v=`PLC/${u}/${u}_VoltPct`;
 return of(u,`Utility ${u[1]}`,'Supply',[number(v,'0','%'),badge([ok],[[ref(ok),'Healthy','ok']],['Lost','bad'])],`Utility ${u[1]}`)};
const BLOCKS=[['I','Data hall'],['M','Cooling plant'],['B','Building services']];
const board=([k,what])=>{const v=`PLC/SWB${k}/I_SWB${k}_VoltOk`,g=`PLC/GEN${k}_SWB${k}/BKR_GEN${k}_SWB${k}/IsClosed`;
 return of(`SWB${k}`,`${what} switchboard`,'Supplied by',[badge([v,g],[[`!${ref(v)}`,'Dead','bad'],[ref(g),'GENERATOR','warn']],['Utility','ok'])],what)};
const STATES={0:'Stopped',1:'Start delay',2:'Cranking',3:'Resting',4:'Warming up',5:'Ready',6:'Cooling down'};
const STEPS={0:'On utility',10:'Waiting for generator',20:'Opening incomer',30:'Closing generator breaker',40:'On generator',45:'Dropping generator',50:'Opening generator breaker',60:'Closing incomer',90:'LOCKED OUT'};
const REASONS={0:'-',1:'Automatic transfer off',2:'Waiting for generator',3:'Incomer tripped',4:'Breaker failed',5:'Generator unavailable'};
const stateText=(path,map,basis='180px')=>label('',{classes:'value'},{shrink:0,basis},{'props.text':mapped(path,map,'-')});
const generator=([k,what])=>{const p=`PLC/GEN${k}/GEN_GEN${k}`;
 const title=`${what} generator`;
 return[of(`GEN${k}`,title,'Engine',[stateText(`${p}/State`,STATES,'110px'),badge([`${p}/FailStart`,`${p}/FailRun`,`${p}/Ready`],
   [[ref(`${p}/FailStart`),'No start','bad'],[ref(`${p}/FailRun`),'STOPPED','bad'],[ref(`${p}/Ready`),'Ready','ok']],['Standby','off'])],what),
  of(`GEN${k}`,title,'Fuel',[number(`PLC/GEN${k}/GEN${k}_FuelPct`,'0','%')],'Fuel',false)]};
const transfer=([k,what])=>{const p=`PLC/SWB${k}/ATS_SWB${k}`;
 const c=`SWB${k}`,title=`${what} switchboard`;
 return[of(c,title,'Changeover',[stateText(`${p}/SeqStep`,STEPS)],what),of(c,title,'Blocked by',[stateText(`${p}/BlockReason`,REASONS)],'Blocked by',false)]};
const ups=(name,id)=>{const b=`PLC/${id}/I_${id}_OnBattery`;
 return of(id,name,'Battery',[number(`PLC/${id}/${id}_SocPct`,'0','%'),badge([b],[[ref(b),'On battery','warn']],['On mains','ok'])],name)};
const transformer=([k,what])=>{const c=`TX${k}`,title=`${what} transformer`;
 return[of(c,title,'Load',[number(`PLC/${c}/${c}_LoadPct`,'0','%')],`${what} load`),
  of(c,title,'Winding temperature',[number(`PLC/${c}/${c}_WindingC`,'0','°C')],'Winding temperature',false)]};
const storage=()=>of('TES','Thermal storage','Level',[number('PLC/TES/TES_LevelPct','0','%')],'Thermal storage');
const speed=()=>of('SECP','Secondary pumps','Speed',[number('PLC/SECP/SECP_SpeedPct','0','%')],'Pump speed',false);
const pressure=()=>of('ET','Expansion tank','Loop pressure',[number('PLC/ET/CHW_PressPct','0','%')],'Loop pressure');
const quality=()=>of('CHEM','Water treatment','Conductivity',[number('PLC/CHEM/CHW_CondPct','0','%')],'Conductivity');
const waterCircuit=()=>[pressure(),motor('Make-up water pump','MUW'),quality()];
const hall=(name,as,tag,format,unit)=>of('HALL','Data hall',as,[number(`PLC/HALL/${tag}`,format,unit)],name);
const ROOM=[['Coolant distribution unit','CDU'],['Room air handler','CAHU'],['Fan wall','FWU'],['Electrical room air handler','AHU']];
const roomUnits=()=>ROOM.map(([name,id])=>motor(name,id));

/* ---------- pages ---------- */
const col=(order,width,sort='none')=>({enabled:true,order,width,sort,strictWidth:width!==''});
const hidden={enabled:false};
// row colour by priority while active; a cleared alarm is quiet
const rows=(back,color='var(--text-primary)')=>({base:{backgroundColor:back,color},priorities:Object.fromEntries(['diagnostic','low','medium','high','critical'].map(p=>[p,{backgroundColor:back}]))});
const active={base:{color:'var(--text-primary)',fontWeight:'700'},priorities:{diagnostic:{},low:{backgroundColor:'var(--bg-panel)'},medium:{backgroundColor:'var(--sev-medium)'},high:{backgroundColor:'var(--sev-high)'},
 critical:{backgroundColor:'var(--sev-critical)',color:'var(--open)'}}};
const PAGER={options:[10,20,50],activeOption:20};
const alarmTable=basis=>node('ia.display.alarmstatustable',{refreshRate:1000,pager:PAGER,
 toolbar:{enablePreFilters:false,enableShelvedTab:false,enableConfiguration:false,enableFilter:false},
 columns:{active:{activeTime:col(0,170,'descending'),label:col(1,''),priority:col(2,110),state:col(3,220),displayPath:hidden,source:hidden,name:hidden}},
 filters:{active:{states:{activeUnacked:true,activeAcked:true,clearUnacked:true,clearAcked:false}}},
 rowStyles:{activeUnacked:active,activeAcked:active,clearUnacked:rows('var(--bg-panel)','var(--text-muted)'),clearAcked:rows('var(--bg-panel)','var(--text-muted)')}},
 {position:{basis,grow:1,shrink:0}});
// the bar docked under every page
const banner=()=>{const fo='PLC/Site/FO_Code';
 return flex('row',[
  badge([fo],[],['PLC data OK','ok']),
  label('First cause:',{classes:'bar-text'}),
  label('',{classes:'bar-strong'},{grow:1,shrink:1},{'props.text':mapped(fo,{0:'None recorded',...Object.fromEntries(ALARMS.map(a=>[a.code,a.desc]))},'No data from the PLC')}),
  label('',{classes:'bar-strong'},{shrink:0},{'props.text':expr('dateFormat(now(1000), "HH:mm:ss")')})
 ],{classes:'banner',alignItems:'center',gap:'12px'})};

/* ---------- diagrams: fixed coordinates on a coordinate container (docs/DESIGN.md 3.3) ---------- */
const at=(x,y,width,height)=>({x,y,width,height});
const text=(x,y,str,classes='text-body',w=200,h=20)=>label(str,{classes},at(x,y,w,h));
const live=(x,y,w,h,expression,classes)=>label('',{classes},at(x,y,w,h),{'props.text':expr(expression)});
const shown=(path,format,unit)=>`if(isGood(${ref(path)}), numberFormat(${ref(path)}, "${format}") + " ${unit}", "---")`;
// boxed value with its name above
const vbox=(x,y,title,path,format,unit,classes='vbox')=>[...(title?[text(x-20,y-20,title,'text-centre',120)]:[]),live(x,y,80,28,shown(path,format,unit),classes)];
// paths are the tags an expression reads, for the bad-quality case; cases = [[condition, class]]
const choose=(paths,cases,fallback,comm)=>expr(`if(!(${paths.map(p=>`isGood(${ref(p)})`).join(' && ')}), "${comm}", ${cases.reduceRight((rest,[c,k])=>`if(${c}, "${k}", ${rest})`,`"${fallback}"`)})`);
// wire(points, on, colour): straight runs between points; on = {paths, when, gen?} (gen: condition for the generator colour)
const wire=(pts,on,cls='wire',t=2)=>pts.slice(1).map(([x2,y2],i)=>{const [x1,y1]=pts[i];
 return label('',{classes:cls},at(Math.min(x1,x2)-t/2,Math.min(y1,y2)-t/2,Math.abs(x2-x1)+t,Math.abs(y2-y1)+t),
  on?{'props.style.classes':choose(on.paths,[[`!(${on.when})`,'wire-dead'],...(on.gen?[[on.gen,'wire-gen']]:[])],cls,'wire-comm')}:undefined)});
const when=(paths,expression,gen)=>({paths,when:expression,gen});
const dot=(x,y,classes='dot-supply')=>label('',{classes},at(x-4,y-4,8,8));
const arrow=(x,y,glyph,classes='arrow-return')=>text(x-8,y-9,glyph,classes,16,18);
const popup=(x,y,w,comp,title)=>node('ia.input.button',{text:title,style:{classes:'link'}},{position:at(x,y,w,20),events:{component:{onActionPerformed:{type:'popup',scope:'C',
 config:{type:'open',id:'detail',viewPath:`Detail/${comp}`,viewParams:{},title:DETAILS.get(comp).title,modal:true,overlayDismiss:true,showCloseIcon:true,draggable:true,resizable:true,viewportBound:true}}}}});
const tag=(x,y,w,paths,cases,fallback)=>{const b=badge(paths,cases,fallback);b.position=at(x,y,w,18);return b};
// equipment box: its name above (opens the popup)
const eq=(cx,y,w,h,comp,title)=>[label('',{classes:'eq'},at(cx-w/2,y,w,h)),popup(cx-90,y-22,180,comp,title)];
// round symbol: green ring when running, red on a fault; icon or letter inside
const ring=(cx,cy,paths,bad,run,icon,letter)=>[label(letter??'',{classes:'ring'},at(cx-22,cy-22,44,44),{'props.style.classes':choose(paths,[[bad,'ring-bad'],[run,'ring-run']],'ring','ring-comm')}),
 ...(icon?[node('ia.display.icon',{path:icon,color:'var(--live)',style:{}},{position:at(cx-15,cy-15,30,30),propConfig:{'props.color':choose(paths,[[bad,'var(--sev-critical)'],[run,'var(--ok)']],'var(--live)','var(--state-comm)')}})]:[])];
// drawn in pixels, stored as fractions, so a shorter window squeezes the drawing instead of scrolling. It never grows past its drawn size
const diagram=(width,height,children)=>node('ia.container.coord',{mode:'percent',style:{minHeight:'0'}},{position:{basis:`${height}px`,grow:0,shrink:1},
 children:children.map(c=>{const p=c.position;return{...c,position:{x:p.x/width,y:p.y/height,width:p.width/width,height:p.height/height}}})});

// breaker square centred on x,y, with its state beside it
const bkr=(x,y,comp,left)=>{const p=m=>`PLC/${comp}/BKR_${comp}/${m}`,has=m=>ref(p(m)),paths=['Tripped','FailClose','FailOpen','Discrepancy','IsClosed','IsOpen'].map(p);
 const bad=`${has('Tripped')} || ${has('FailClose')} || ${has('FailOpen')} || ${has('Discrepancy')}`;
 return[label('',{classes:'bkr-open'},at(x-9,y-9,18,18),{'props.style.classes':choose(paths,[[bad,'bkr-bad'],[has('IsClosed'),'bkr-closed']],'bkr-open','bkr-comm')}),
  tag(left?x-84:x+16,y-9,68,paths,[[has('Tripped'),'Tripped','bad'],[bad,'Failed','bad'],[has('IsClosed'),'Closed','ok'],[has('IsOpen'),'Open','off']],['Moving','warn'])]};
const closed=c=>ref(`PLC/${c}/BKR_${c}/IsClosed`);

const X={I:380,M:950,B:1520};   // one column per power block
const power=()=>{
 const ua='PLC/UA/UA_Ok',ub='PLC/UB/UB_Ok',out='UPSTXU_UPSOUT',byp='UPSIN_UPSOUT',bat='PLC/BATT/I_BATT_OnBattery';
 const grid=`(${ref(ua)} || ${ref(ub)})`,g=[ua,ub],o=`PLC/${out}/BKR_${out}/IsClosed`,b=`PLC/${byp}/BKR_${byp}/IsClosed`;
 const viaUps=when([...g,o,bat],`(${grid} || ${ref(bat)}) && ${closed(out)}`);
 const outBus=when([...g,o,b,bat],`((${grid} || ${ref(bat)}) && ${closed(out)}) || (${grid} && ${closed(byp)})`);
 const parts=[
  ...[['UA',700,ua],['UB',1100,ub]].flatMap(([u,x,p])=>[popup(x-90,6,80,u,`Utility ${u[1]}`),
   ...vbox(x-92,28,'',`PLC/${u}/${u}_VoltPct`,'0','%','vbox-supply'),tag(x+12,33,76,[p],[[ref(p),'Healthy','ok']],['Lost','bad']),
   ...wire([[x,12],[x,86]],when([p],ref(p))),arrow(x,16,'▼','arrow-supply'),dot(x,86)]),
  ...wire([[560,86],[1300,86]],when(g,grid),'wire',4),text(466,76,'UPS input','text-supply',90),
  ...wire([[950,86],[950,112]],when(g,grid)),dot(950,86),
  ...eq(950,112,130,56,'BATT','Main battery'),
  node('ia.display.icon',{path:'material/battery_charging_full',color:'var(--live)',style:{}},{position:at(895,124,32,32)}),
  live(928,118,70,22,shown('PLC/BATT/BATT_SocPct','0','%'),'text-centre'),
  tag(924,142,84,[bat],[[ref(bat),'On battery','warn']],['On mains','ok']),
  ...wire([[950,168],[950,226]],{...viaUps}),...bkr(950,196,out),text(880,186,'Output','text-body',60),
  ...wire([[1300,86],[1300,226]],when([...g,b],`${grid} && ${closed(byp)}`)),...bkr(1300,156,byp),text(1245,146,'Bypass','text-body',50),
  ...wire([[X.I,226],[X.B,226]],outBus,'wire',4),text(X.I-100,216,'UPS output','text-supply',90),dot(950,226),dot(1300,226)];
 for(const [k,what] of BLOCKS){const x=X[k],feed=`RMU${k}_TX${k}`,main=`TX${k}_SWB${k}`,own=`GEN${k}_SWB${k}`,c=`TX${k}`,gx=x+220;
  const v=`PLC/SWB${k}/I_SWB${k}_VoltOk`,o2=`PLC/${own}/BKR_${own}/IsClosed`,gr=`PLC/GEN${k}/I_GEN${k}_Running`,gen=`PLC/GEN${k}/GEN_GEN${k}`;
  const fed=when([...outBus.paths,`PLC/${feed}/BKR_${feed}/IsClosed`],`(${outBus.when}) && ${closed(feed)}`);
  const bus=when([v,o2],ref(v),closed(own)),fail=`${ref(`${gen}/FailStart`)} || ${ref(`${gen}/FailRun`)}`;
  parts.push(dot(x,226),
   ...wire([[x,226],[x,306]],fed),...bkr(x,256,feed),
   ...eq(x,306,64,72,c,`${what} transformer`).slice(0,1),popup(x-210,292,170,c,`${what} TX`),
   label('',{classes:'winding'},at(x-17,310,34,34)),label('',{classes:'winding'},at(x-17,338,34,34)),
   ...vbox(x-200,320,'',`PLC/${c}/${c}_LoadPct`,'0','%'),...vbox(x-114,320,'',`PLC/${c}/${c}_WindingC`,'0','°C'),
   text(x-200,350,'load','text-centre',80),text(x-114,350,'winding','text-centre',80),
   ...wire([[x,378],[x,470]],fed),...bkr(x,418,main,true),
   ...wire([[x-210,470],[x+130,470]],bus,'wire',5),dot(x,470),dot(x+110,470),
   popup(x-210,444,140,`SWB${k}`,what),
   tag(x-210,478,92,[v,o2],[[`!${ref(v)}`,'Dead','bad'],[closed(own),'On generator','warn']],['On utility','ok']),
   // generator in its own box, behind its own breaker
   ...wire([[x+110,470],[x+110,360],[gx-50,360]],when([gr,o2],`${ref(gr)} && ${closed(own)}`),'wire-gen'),...bkr(x+110,420,own,true),
   ...eq(gx,312,100,112,`GEN${k}`,'Generator'),
   ...ring(gx,340,[gr,`${gen}/FailStart`,`${gen}/FailRun`],fail,ref(gr),null,'G'),
   live(gx-48,364,96,20,`if(isGood(${ref(`${gen}/State`)}), switch(${ref(`${gen}/State`)}, ${Object.keys(STATES).join(', ')}, ${Object.values(STATES).map(n=>`"${n}"`).join(', ')}, "---"), "---")`,'text-centre'),
   tag(gx-38,386,76,[`${gen}/FailStart`,`${gen}/FailRun`,`${gen}/Ready`],[[ref(`${gen}/FailStart`),'No start','bad'],[ref(`${gen}/FailRun`),'Stopped','bad'],[ref(`${gen}/Ready`),'Ready','ok']],['Standby','off']),
   live(gx-48,404,96,18,`if(isGood(${ref(`PLC/GEN${k}/GEN${k}_FuelPct`)}), "Fuel " + numberFormat(${ref(`PLC/GEN${k}/GEN${k}_FuelPct`)}, "0") + " %", "---")`,'text-centre'));
 }
 // loads
 const load=(x,v,gb,extra)=>[...wire([[x,470],[x,526]],extra??when([v,gb],ref(v),ref(gb))),arrow(x,526,'▼','arrow-supply'),dot(x,470)];
 const gb=k=>`PLC/GEN${k}_SWB${k}/BKR_GEN${k}_SWB${k}/IsClosed`;
 const hallV='PLC/SWBI/I_SWBI_VoltOk',mV='PLC/SWBM/I_SWBM_VoltOk',sV='PLC/SWBB/I_SWBB_VoltOk',ch='PLC/SWBM_CH/BKR_SWBM_CH/IsClosed';
 const ups=(x,id,title,v,k)=>{const p=`PLC/${id}/I_${id}_OnBattery`;return[...load(x,v,gb(k)),popup(x-60,534,120,id,title),
  live(x-62,556,50,18,shown(`PLC/${id}/${id}_SocPct`,'0','%'),'text-centre'),tag(x-6,556,80,[p],[[ref(p),'On battery','warn']],['On mains','ok'])]};
 parts.push(...load(X.I-60,hallV,gb('I')),popup(X.I-110,534,120,'HALL','Data hall racks'),
  ...load(X.M-90,mV,gb('M'),when([mV,ch,gb('M')],`${ref(mV)} && ${closed('SWBM_CH')}`,closed('GENM_SWBM'))),...bkr(X.M-90,500,'SWBM_CH'),popup(X.M-125,534,70,'CH','Chillers'),
  ...ups(X.M+50,'UPSM','Cooling UPS',mV,'M'),...ups(X.B,'UPSS','Services UPS',sV,'B'));
 return diagram(1904,580,parts)};

// chilled water, left to right: pumps -> chillers -> pumps -> storage -> room units -> data hall, and warm water back
const water=()=>{
 const mtr=(id,m)=>`PLC/${id}/MTR_${id}/${m}`;
 const state=(cx,y,id)=>tag(cx-40,y,80,['Faulted','Running','Waiting','RunOut'].map(m=>mtr(id,m)),[[ref(mtr(id,'Faulted')),'Fault','bad'],[ref(mtr(id,'Running')),'Running','ok'],[ref(mtr(id,'RunOut')),'Starting','warn'],[ref(mtr(id,'Waiting')),'Waiting','warn']],['Stopped','off']);
 const machine=(cx,cy,w,id,title,icon)=>[...eq(cx,cy-40,w,86,id,title),...ring(cx,cy-12,[mtr(id,'Faulted'),mtr(id,'Running')],ref(mtr(id,'Faulted')),ref(mtr(id,'Running')),icon),state(cx,cy+18,id)];
 const flow=id=>when([mtr(id,'Running')],ref(mtr(id,'Running')));
 const short='PLC/CH/CHW_Short',leak='PLC/LDS/I_LDS_Leak';
 const parts=[
  // warm water back from the hall
  ...wire([[1700,420],[1700,540],[90,540],[90,260],[170,260]]),arrow(900,540,'◀','arrow-supply'),arrow(122,260,'▶','arrow-supply'),text(110,516,'return','text-supply',80),
  ...wire([[220,260],[360,260]],flow('CHWP'),'wire-gen'),...machine(220,260,100,'CHWP','Primary pumps','material/toys'),arrow(344,260,'▶'),
  ...wire([[460,260],[610,260]],flow('CH'),'wire-gen'),...machine(430,260,140,'CH','Chillers','material/ac_unit'),
  tag(380,316,100,[short],[[ref(short),'Short','bad']],['Capacity OK','ok']),
  ...wire([[660,260],[1080,260]],flow('SECP'),'wire-gen'),...machine(660,260,100,'SECP','Secondary pumps','material/toys'),arrow(1040,260,'▶'),
  text(750,236,'supply','text-return',80),
  // speed control: the speed, and the hall temperature it is holding
  ...vbox(620,332,'','PLC/SECP/SECP_SpeedPct','0','%'),text(610,362,'speed','text-centre',100),
  live(580,382,180,20,`if(isGood(${ref('PLC/SECP/LOOP_SECP/ActiveSP')}), "holds hall at " + numberFormat(${ref('PLC/SECP/LOOP_SECP/ActiveSP')}, "0.#") + " °C", "---")`,'text-centre'),
  ...eq(880,220,110,86,'TES','Thermal storage'),...vbox(840,236,'','PLC/TES/TES_LevelPct','0','%'),text(830,272,'charge','text-centre',100),
  ...wire([[1080,70],[1080,430]],flow('SECP'),'wire-gen'),dot(1080,260,'dot')];
 [['CDU','Coolant distribution',70],['CAHU','Room air handler',190],['FWU','Fan wall',310],['AHU','Electrical room AHU',430]].forEach(([id,title,y])=>{
  parts.push(...wire([[1080,y],[1190,y]],flow('SECP'),'wire-gen'),arrow(1174,y,'▶'),dot(1080,y,'dot'),
   ...machine(1250,y,120,id,title,'material/toys'),...(id==='AHU'?[]:[...wire([[1310,y],[1560,y]],flow(id),'wire-gen'),arrow(1544,y,'▶')]))});
 // water circuit equipment, connected to the return pipe
 const topUp=mtr('MUW','Running');
 parts.push(
  ...[360,620,880].flatMap(x=>[...wire([[x,500],[x,540]]),dot(x,540,'dot')]),
  ...eq(360,430,110,70,'ET','Expansion tank'),...vbox(320,442,'','PLC/ET/CHW_PressPct','0','%'),text(310,476,'pressure','text-centre',100),
  ...eq(620,430,120,70,'MUW','Make-up water'),...ring(620,455,[mtr('MUW','Faulted'),topUp],ref(mtr('MUW','Faulted')),ref(topUp),'material/toys'),state(620,480,'MUW'),
  ...eq(880,430,110,70,'CHEM','Water treatment'),...vbox(840,442,'','PLC/CHEM/CHW_CondPct','0','%'),text(830,476,'conductivity','text-centre',100));
 parts.push(
  label('',{classes:'eq'},at(1560,40,280,380)),popup(1665,18,90,'HALL','Data hall'),
  ...[['Temperature','HALL_Temp','0.0','°C'],['Sensor A','HALL_TempA_C','0.0','°C'],['Sensor B','HALL_TempB_C','0.0','°C'],['Sensor C','HALL_TempC_C','0.0','°C'],['Cooling demand','HALL_LoadPct','0','%'],['Humidity','HALL_RhPct','0','%']]
   .flatMap(([name,t,f,u],i)=>[text(1590,84+i*44,name,'text-body',120),...vbox(1730,80+i*44,'',`PLC/HALL/${t}`,f,u)]),
  popup(1590,344,100,'LDS','Leak sensor'),tag(1730,345,80,[leak],[[ref(leak),'Leak','bad']],['Dry','ok']));
 return diagram(1904,580,parts)};

// the equipment rows below also fill DETAILS, so pages call this before drawing popups
const group=(title,rows)=>flex('column',[label(title,{classes:'card-title'}),...rows],{classes:'card',gap:'2px'},{position:{basis:'0px',grow:1,shrink:1}});
// bottom panel: read only status, one box per subject
const panel=groups=>flex('row',groups.map(([title,rows])=>group(title,rows)),{gap:'12px',alignItems:'stretch'},{position:{basis:'264px',shrink:0}});
const equipment=()=>[utility('UA'),utility('UB'),ups('Main battery','BATT'),ups('Cooling UPS','UPSM'),ups('Services UPS','UPSS'),
 breaker('Output breaker','UPSTXU_UPSOUT'),breaker('Bypass breaker','UPSIN_UPSOUT'),breaker('Chiller feeder','SWBM_CH'),
 ...BLOCKS.flatMap(([k,what])=>[breaker(what,`RMU${k}_TX${k}`),breaker(what,`TX${k}_SWB${k}`),breaker(what,`GEN${k}_SWB${k}`),board([k,what])]),
 ...BLOCKS.flatMap(transformer),...BLOCKS.flatMap(transfer),...BLOCKS.flatMap(generator),
 motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),speed(),storage(),...roomUnits(),...waterCircuit(),
 hall('Temperature','Temperature','HALL_Temp','0.0','°C'),hall('Sensor A','Sensor A','HALL_TempA_C','0.0','°C'),hall('Sensor B','Sensor B','HALL_TempB_C','0.0','°C'),hall('Sensor C','Sensor C','HALL_TempC_C','0.0','°C'),
 hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%'),
 (()=>{const l='PLC/LDS/I_LDS_Leak';return of('LDS','Leak sensor','State',[badge([l],[[ref(l),'Leak','bad']],['Dry','ok'])],'Leak sensor')})(),
 (()=>{const s='PLC/CH/CHW_Short';return of('CH','Chillers','Capacity',[badge([s],[[ref(s),'Short','bad']],['Enough','ok'])],'Capacity')})()];

const supplies=()=>['Utility and battery',[utility('UA'),utility('UB'),ups('Main battery','BATT'),ups('Cooling UPS','UPSM'),ups('Services UPS','UPSS')]];
const overview=()=>{equipment();return page([power(),panel([supplies(),
 ['Changeover',BLOCKS.flatMap(transfer)],['Generators',BLOCKS.flatMap(generator)],
 ['Cooling',[motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),storage(),...roomUnits().slice(0,4)]],
 ['Data hall',[hall('Temperature','Temperature','HALL_Temp','0.0','°C'),hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%')]]])])};
const powerPage=()=>{equipment();return page([power(),panel([supplies(),
 ['Changeover',BLOCKS.flatMap(transfer)],['Generators',BLOCKS.flatMap(generator)],['Transformers',BLOCKS.flatMap(transformer)],
 ['UPS breakers',[breaker('Output','UPSTXU_UPSOUT'),breaker('Bypass','UPSIN_UPSOUT'),breaker('Chiller feeder','SWBM_CH')]]])])};
const cooling=()=>{equipment();return page([water(),panel([
 ['Chilled water',[motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),speed(),storage()]],
 ['Room cooling',roomUnits()],
 ['Water circuit',waterCircuit()],
 ['Supplies',[board(BLOCKS[1]),ups('Cooling UPS','UPSM'),breaker('Chiller feeder','SWBM_CH')]],
 ['Data hall',[hall('Temperature','Temperature','HALL_Temp','0.0','°C'),hall('Sensor A','Sensor A','HALL_TempA_C','0.0','°C'),hall('Sensor B','Sensor B','HALL_TempB_C','0.0','°C'),hall('Sensor C','Sensor C','HALL_TempC_C','0.0','°C'),hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%')]]])])};

const alarms=()=>page([label('Active alarms',{classes:'text-heading'}),alarmTable('300px')]);
const journal=()=>page([label('Alarm history (stored in the database)',{classes:'text-heading'}),
 node('ia.display.alarmjournaltable',{name:'journal',refreshRate:5000,pager:PAGER,
  toolbar:{enablePreFilters:false,enableConfiguration:false},
  columns:{eventTime:col(0,170,'descending'),displayPath:col(1,''),label:hidden,eventState:col(2,140),priority:col(3,110),eventId:hidden,source:hidden,name:hidden},
  rowStyles:Object.fromEntries(['active','acked','cleared','enabled','disabled','system'].map(k=>[k,rows(k==='active'?'var(--open)':'var(--bg-panel)')]))},{position:{basis:'600px',grow:1,shrink:0}})]);

// pens: [alias, tag path]. range = minutes, or a property reference. unit adds the live value beside each name
const chart=(title,pens,position={basis:'520px',grow:1,shrink:0},range='30',unit)=>{pens.forEach(p=>used.add(p[1]));
 const key=flex('row',pens.flatMap(([alias,path],i)=>[label(alias,{classes:`key-${i+1}`}),...(unit===undefined?[]:[number(path,unit==='%'?'0':'0.0',unit)])]),
  {alignItems:'center',justifyContent:'center'},{wrap:true,position:{shrink:0}});
 return flex('column',[label(title,{classes:'card-title'}),key,node('ia.chart.timeseries',
  {series:[{name:'data',data:[]}],
   plots:[{relativeWeight:1,trends:[{visible:true,type:'line',series:'data',interpolation:'curveStepAfter',breakLine:false,
    columns:pens.map(([key],i)=>({key,color:PENS[i%PENS.length]}))}]}]},
  {position:{basis:'0px',grow:1},propConfig:{'props.series[0].data':{binding:{type:'tag-history',config:{
   dateRange:{mostRecent:range,mostRecentUnits:'MIN'},polling:{enabled:true,rate:'5'},returnFormat:'Wide',valueFormat:'DATASET',aggregate:'LastValue',
   returnSize:{type:'FIXED',numRows:'360'},tags:pens.map(([alias,path])=>({alias,path:`[default]${path}`}))}}}}})],
  {classes:'card',minHeight:'0'},{position})};
const RANGES=[['30','30 minutes'],['120','2 hours'],['480','8 hours']];
const trends=()=>{
 const pick=flex('row',[label('Show the last',{classes:'text-strong'}),...RANGES.map(([m,name])=>node('ia.input.button',{text:name,style:{classes:'range'}},{position:{shrink:0,basis:'110px'},
  propConfig:{'props.style.classes':expr(`if({view.custom.minutes} = "${m}", "range range-active", "range")`)},
  events:{component:{onActionPerformed:{type:'script',scope:'G',config:{script:`\tself.view.custom.minutes = "${m}"`}}}}}))],{alignItems:'center'},{position:{shrink:0,basis:'30px'}});
 const half={basis:'0px',grow:1,shrink:1};
 const c=(title,pens,unit)=>chart(title,pens,half,'{view.custom.minutes}',unit);
 const line3=items=>flex('row',items,{alignItems:'stretch',minHeight:'0'},{position:half});
 return page([pick,
  line3([c('Data hall temperature, °C',[['Used','PLC/HALL/HALL_Temp'],['Sensor A','PLC/HALL/HALL_TempA_C'],['Sensor B','PLC/HALL/HALL_TempB_C'],['Sensor C','PLC/HALL/HALL_TempC_C']],'°C'),
   c('Transformer load, %',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_LoadPct`]),'%'),
   c('Transformer winding, °C',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_WindingC`]),'°C')]),
  line3([c('Battery charge, %',[['Main','PLC/BATT/BATT_SocPct'],['Cooling','PLC/UPSM/UPSM_SocPct'],['Services','PLC/UPSS/UPSS_SocPct']],'%'),
   c('Storage and loop pressure, %',[['Storage','PLC/TES/TES_LevelPct'],['Pressure','PLC/ET/CHW_PressPct']],'%'),
   c('Generator fuel, %',BLOCKS.map(([k,what])=>[what,`PLC/GEN${k}/GEN${k}_FuelPct`]),'%')])])};

/* ---------- equipment popup (read only) ---------- */
const signal=(comp,t)=>{const path=`PLC/${comp}/${t.name}`;
 const text=t.dataType==='Boolean'?`if(${ref(path)}, "YES", "NO")`:`numberFormat(${ref(path)}, "0.#")`;
 return row(t.documentation,label('',{classes:'value'},{shrink:0,basis:'80px'},{'props.text':expr(`if(isGood(${ref(path)}), ${text}, "-")`)}))};
const alarmRow=a=>{const p=`PLC/${a.comp}/${a.tag}/Active`;return row(a.desc,badge([p],[[ref(p),'ACTIVE','bad']],['Normal','ok']))};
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

/* ---------- incident report (docs/DESIGN.md 8): stored advice, not live data. It writes the engineer's verdict to the database,
   and to the controller only a fix the agent proposed, when a person approves it (fixes.mjs) ---------- */
// a Python literal (the scripts are Jython): only paths and booleans, so JSON needs just its booleans renamed
const py=v=>JSON.stringify(v).replace(/\btrue\b/g,'True').replace(/\bfalse\b/g,'False');
const FIX_USER='\tauth = self.session.props.auth\n\tuser = auth.user.userName if auth.authenticated else "anonymous"\n';
// approve, in the confirm popup: check again everything the agent was checked for, then write. A second click finds the status changed
const APPROVE=['fid = self.view.params.fix','if not fid:','\tself.view.custom.msg = "No fix was passed to this popup. Nothing written."','\treturn',
 `allowed = ${py(Object.fromEntries(Object.entries(FIXES).map(([k,f])=>[k,{path:'[default]'+f.path,values:f.values}])))}`,
 `alarms = ${py(Object.fromEntries(Object.entries(ALARM_PATH).map(([k,p])=>[k,'[default]'+p])))}`,
 'def close(status, result):',
 '\tsystem.db.runPrepUpdate("update rca_fixes set status=?, decided_by=?, decided_at=coalesce(decided_at, now()), done_at=now(), result=? where id=?", [status, user, result, fid], "db")',
 '\tself.view.custom.msg = result',
 'def cleared(name):',
 '\tif name not in alarms:',
 '\t\treturn False',
 '\tq = system.tag.readBlocking([alarms[name]])[0]',
 '\treturn q.quality.isGood() and not q.value',
 'try:',
 `\trows = system.db.runPrepQuery("select tag, value, cause_alarm, status, proposed_at > now() - interval '${EXPIRE_MIN} minutes', clears from rca_fixes where id=?", [fid], "db")`,
 '\tif not rows or rows[0][3] != "proposed":',
 '\t\tself.view.custom.msg = "This fix no longer waits for approval."',
 '\t\treturn',
 '\ttag, value, cause = rows[0][0], bool(rows[0][1]), rows[0][2]',
 '\tfix = allowed.get(tag)',
 '\tif not rows[0][4]:',
 `\t\tclose("expired", "Expired: not approved within ${EXPIRE_MIN} minutes. Nothing written.")`,
 '\telif not fix or value not in fix["values"]:',
 '\t\tclose("refused", "Refused: the command is not in the allowed list. Nothing written.")',
 '\telif rows[0][5] in alarms and cleared(rows[0][5]):',
 '\t\tclose("refused", "Refused: the alarm this should clear, " + rows[0][5] + ", is no longer active. Nothing written.")',
 '\telif cause and cause != rows[0][5] and not cleared(cause):',
 '\t\tclose("refused", "Refused: the cause alarm " + cause + " is still active or cannot be read, so a reset would not hold. Nothing written.")',
 `\telif system.db.runPrepUpdate("update rca_fixes set status='approved', decided_by=?, decided_at=now() where id=? and status='proposed'", [user, fid], "db") == 1:`,
 '\t\tres = system.tag.writeBlocking([fix["path"]], [value])[0]',
 '\t\tif res.isGood():',
 `\t\t\tsystem.db.runPrepUpdate("update rca_fixes set status='applied', result=? where id=?", ["Approved and written by " + user + ".", fid], "db")`,
 '\t\t\tsystem.perspective.closePopup("confirm")',
 '\t\telse:',
 '\t\t\tclose("failed", "Approved, but the write failed: " + str(res) + ". Not retried.")',
 'except Exception as e:',
 '\tself.view.custom.msg = "Failed: " + str(e)'].map(l=>'\t'+l).join('\n');
// the first step only opens the confirm popup: one click never writes to the controller
const CONFIRM='\tself.view.custom.fixMsg = ""\n\tsystem.perspective.openPopup("confirm", "FixConfirm", params={"fix": self.view.custom.fix, "action": self.custom.action, "expected": self.custom.expected, "undo": self.custom.undo}, title="Confirm the write", modal=True, showCloseIcon=True, overlayDismiss=False, draggable=False, resizable=False, viewportBound=True)';
const REJECT=['try:',
 `\tn = system.db.runPrepUpdate("update rca_fixes set status='rejected', decided_by=?, decided_at=now(), done_at=now(), result=? where id=? and status='proposed'", [user, "Rejected by " + user + ". Nothing written.", self.view.custom.fix], "db")`,
 '\tself.view.custom.fixMsg = "Rejected. Nothing written." if n == 1 else "This fix no longer waits for approval."',
 'except Exception as e:',
 '\tself.view.custom.fixMsg = "Failed: " + str(e)'].map(l=>'\t'+l).join('\n');
// status -> [word with its shape, style class]
const FIX_STATE={proposed:['■ Waiting for approval','pill-warn'],approved:['■ Writing','pill-warn'],applied:['■ Written, checking','pill-warn'],
 cleared:['Alarm cleared','pill-normal'],'not cleared':['▲ Alarm not cleared','pill-fault'],failed:['▲ Write failed','pill-fault'],
 refused:['▲ Refused','pill-fault'],rejected:['Rejected','pill-off'],expired:['Expired','pill-off']};
const reportPage=()=>{
 const list=ref('PLC/Report/List'),good=`isGood(${list})`;
 // the report picked in the list, else the newest
 const field=name=>`if(${good}, coalesce(lookup(${list}, {view.custom.id}, ${list}[0,"${name}"], "id", "${name}"), ""), "")`;
 const text=(expression,classes='rca-text',position={shrink:0})=>label('',{classes},position,{'props.text':expr(expression)});
 const scripted=(expression,code)=>({binding:{type:'expr',config:{expression},transforms:[{type:'script',code}]}});
 const box=(title,children,position,style={})=>flex('column',[...(title?[label(title,{classes:'card-title'})]:[]),...children],{classes:'card',gap:'6px',minHeight:'0',...style},{position});
 const column=([field,title,width])=>({field,visible:true,sortable:false,header:{title},...(width?{width,strictWidth:true}:{})});
 const table=(name,columns,hidden,rows,position,propConfig,events)=>node('ia.display.table',{columns:[...columns.map(column),{field:hidden,visible:false}],pager:{top:false,bottom:rows>0,initialOption:rows,activeOption:rows,options:[rows]},style:{}},
  {name,position,propConfig,events:{component:events}});
 const bare=n=>{n.props.enableHeader=false;return n};
 const script=code=>({type:'script',scope:'G',config:{script:code}});
 // headlines name every cause with its alarm text; the list and title show the first one, without it
 const SHORT='\timport re\n\tdef short(h):\n\t\treturn re.sub(r" \\([^()]*\\)", "", h or "")\n';

 const incidents=table('list',[['when','Started (UTC)',112],['first','First cause',0],['state','State',72]],'id',20,{basis:'0px',grow:1},
  {'props.data':{binding:{type:'tag',config:{mode:'direct',tagPath:'[default]PLC/Report/List'},transforms:[{type:'script',code:
   SHORT+'\tif value is None:\n\t\treturn []\n\trows = []\n\tfor i in range(value.getRowCount()):\n\t\tif not value.getValueAt(i, "id"):\n\t\t\tcontinue\n\t\thead = short(value.getValueAt(i, "headline"))\n\t\trows.append({"id": value.getValueAt(i, "id"), "when": (value.getValueAt(i, "started") or "")[5:16], "first": head.split(" | ")[0].split(" and ")[0], "state": value.getValueAt(i, "state")})\n\treturn rows'}]}}},
  {onRowClick:script('\tself.view.custom.id = event.value["id"]\n\tself.view.custom.cause = 0\n\tself.view.custom.note = ""\n\tself.view.custom.saved = ""')});

 const chip=(expression,classes,basis)=>label('',{classes:'pill pill-off'},{shrink:0,basis},{'props.text':expr(expression),'props.style.classes':expr(classes)});
 const header=box(null,[
  flex('row',[
   chip(`if(${field('state')} = "Active", "Still active", "Ended")`,`if(${field('state')} = "Active", "pill pill-fault", "pill pill-off")`,'100px'),
   chip(`"Confidence " + if(indexOf(${field('confidence')}, "HIGH") = 0, "high", if(indexOf(${field('confidence')}, "MEDIUM") = 0, "medium", "unknown"))`,
    `if(indexOf(${field('confidence')}, "HIGH") = 0, "pill pill-normal", if(indexOf(${field('confidence')}, "MEDIUM") = 0, "pill pill-warn", "pill pill-off"))`,'150px'),
   text(`if(indexOf(${field('confidence')}, ": ") < 0, "", substring(${field('confidence')}, indexOf(${field('confidence')}, ": ") + 2))`,'text-body',{grow:1,shrink:1}),
   label('Advice from fixed rules. Not live data.',{classes:'rca-tag'},{shrink:0})],{alignItems:'center'},{position:{shrink:0}}),
  label('',{classes:'rca-headline'},{shrink:0},{'props.text':scripted(field('headline'),SHORT+'\treturn short(value).split(" | ")[0].split(" and ")[0] or "No incident to explain."')}),
  label('',{classes:'rca-sub'},{shrink:0},{'props.text':scripted(field('headline'),SHORT+'\tparts = [p for g in short(value).split(" | ") for p in g.split(" and ")]\n\tif len(parts) < 2:\n\t\treturn ""\n\treturn "Then: " + ", ".join(parts[1:])')}),
  text(field('data_window'),'rca-sub')],{shrink:0});

 const causes=table('causes',[['title','Cause',0]],'n',0,{basis:'0px',grow:1},
  {'props.data':scripted(field('advice'),SHORT+'\tif not value:\n\t\treturn []\n\treturn [{"n": i, "title": short(block.split("\\n")[0])} for i, block in enumerate(value.split("\\n\\n"))]')},
  {onRowClick:script('\tself.view.custom.cause = event.value["n"]')});
 const advice=(title,key)=>flex('row',[label(title,{classes:'text-strong'},{shrink:0,basis:'70px'}),
  label('',{classes:'rca-text'},{grow:1,shrink:1,basis:'0px'},{'props.text':{binding:{type:'expr-struct',config:{struct:{advice:field('advice'),n:'{view.custom.cause}'},waitOnAll:true},
   transforms:[{type:'script',code:`\tblocks = (value.advice or "").split("\\n\\n")\n\tlines = blocks[min(value.n or 0, len(blocks) - 1)].split("\\n")\n\tfor line in lines:\n\t\tif line.startswith("${key}: "):\n\t\t\treturn line[${key.length+2}:]\n\treturn "${key==='Cause'?'The cause is not identified.':'-'}"`}]}}})],
  {alignItems:'flex-start'},{position:{shrink:0}});
 const todo=flex('row',[
  box('Causes (select one)',[bare(causes)],{basis:'330px',shrink:0}),
  box('What to do',[advice('Cause','Cause'),advice('Inspect','Inspect'),advice('Fix','Fix'),advice('Prevent','Prevent')],{basis:'0px',grow:1},{overflow:'auto'})],
  {alignItems:'stretch'},{position:{basis:'170px',shrink:0}});

 // each event opens its equipment popup, where there is one
 const titles=JSON.stringify(Object.fromEntries([...DETAILS].map(([comp,d])=>[comp,d.title])));
 const events=table('events',[['t','Time (UTC)',90],['text','Event',0],['open','Equipment',90]],'comp',8,{basis:'0px',grow:1},
  {'props.data':scripted(field('timeline'),`\tif not value:\n\t\treturn []\n\tnames = ${titles}\n\trows = system.util.jsonDecode(value)\n\tfor r in rows:\n\t\tr["open"] = "Open" if r["comp"] in names else ""\n\treturn rows`)},
  {onRowClick:script(`\tnames = ${titles}\n\tcomp = event.value.get("comp")\n\tif comp in names:\n\t\tsystem.perspective.openPopup("detail", "Detail/" + comp, title=names[comp], modal=True, overlayDismiss=True, showCloseIcon=True, draggable=True, resizable=True, viewportBound=True)`)});
 // the summary and any unexplained events, in two columns so a long incident fits without scrolling
 const half=n=>label('',{classes:'rca-text'},{basis:'0px',grow:1,shrink:1},{'props.text':{binding:{type:'expr-struct',config:{struct:{summary:field('summary'),followed:field('followed')},waitOnAll:true},
  transforms:[{type:'script',code:`\tlines = (value.summary or "").split("\\n")\n\tmark = "Cause not identified for:"\n\tif mark in (value.followed or ""):\n\t\tlines += [""] + value.followed[value.followed.index(mark):].split("\\n")\n\tcut = (len(lines) + 1) // 2\n\treturn "\\n".join(lines[${n?'cut:':':cut'}])`}]}}});
 const story=flex('row',[
  box('In plain words',[flex('row',[half(0),half(1)],{gap:'16px',alignItems:'flex-start'},{position:{shrink:0}})],{basis:'0px',grow:1},{overflow:'auto'}),
  box('Timeline (select an event to see its equipment)',[events],{basis:'0px',grow:1})],{alignItems:'stretch',minHeight:'0'},{position:{basis:'0px',grow:1,shrink:1}});

 const verdict=word=>node('ia.input.button',{text:word,style:{classes:'btn'}},{position:{shrink:0,basis:'130px'},
  propConfig:{'custom.report':expr(field('id')),'custom.headline':expr(field('headline'))},
  events:{component:{onActionPerformed:script(`\tif not self.custom.report:\n\t\treturn\n\tauth = self.session.props.auth\n\tuser = auth.user.userName if auth.authenticated else "anonymous"\n\ttry:\n\t\tsystem.db.runPrepUpdate("insert into rca_feedback(report_id,username,verdict,note,headline) values(?,?,?,?,?)", [self.custom.report, user, "${word}", self.view.custom.note, self.custom.headline], "db")\n\t\tself.view.custom.note = ""\n\t\tself.view.custom.saved = "Saved. Thank you."\n\texcept:\n\t\tself.view.custom.saved = "Failed to save. Try again."`)}}});
 const feedback=flex('row',[label('Was this right?',{classes:'text-strong'}),verdict('Right'),verdict('Partly right'),verdict('Wrong'),
  node('ia.input.text-field',{placeholder:'Optional note',text:''},{position:{basis:'200px',grow:1},propConfig:{'props.text':{binding:{type:'property',config:{path:'view.custom.note',bidirectional:true}}}}}),
  text(`if({view.custom.saved} != "", {view.custom.saved}, if(${field('verdict')} = "", "No verdict yet.", "Last verdict: " + ${field('verdict')}))`,'text-body',{shrink:1,basis:'260px'})],
  {classes:'card',alignItems:'center'},{position:{shrink:0,basis:'58px'}});

 // fixes the agent proposed: a person reads why, the evidence and the undo, then approves or rejects one
 const fixes=ref('PLC/Report/Fixes'),fx=name=>`coalesce(lookup(${fixes}, {view.custom.fix}, "", "id", "${name}"), "")`;
 const fixList=table('fixes',[['proposed','Proposed (UTC)',112],['action','Command',0]],'id',0,{basis:'0px',grow:1},
  {'props.data':{binding:{type:'tag',config:{mode:'direct',tagPath:'[default]PLC/Report/Fixes'},transforms:[{type:'script',code:
   '\tif value is None:\n\t\treturn []\n\treturn [{"id": value.getValueAt(i, "id"), "proposed": value.getValueAt(i, "proposed"), "action": value.getValueAt(i, "action")} for i in range(value.getRowCount())]'}]}}},
  {onRowClick:script('\tself.view.custom.fix = event.value["id"]\n\tself.view.custom.fixMsg = ""')});
 const fixRow=(title,expression)=>flex('row',[label(title,{classes:'text-strong'},{shrink:0,basis:'80px'}),
  text(expression,'rca-text',{grow:1,shrink:1,basis:'0px'})],{alignItems:'flex-start'},{position:{shrink:0}});
 const stateWord=scripted(fx('status'),`\tstates = ${JSON.stringify(FIX_STATE)}\n\treturn states.get(value, ["Select a fix", ""])[0]`);
 const fixButton=(word,code,enabled,custom={})=>node('ia.input.button',{text:word,style:{classes:'btn'}},{position:{shrink:0,basis:'150px'},
  propConfig:{'props.enabled':expr(enabled),...custom},events:{component:{onActionPerformed:script(FIX_USER+code)}}});
 const waiting=`${fx('status')} = "proposed"`;
 const fixPanel=flex('row',[
  box('Fixes proposed by the agent',[bare(fixList)],{basis:'330px',shrink:0}),
  box(null,[
   flex('row',[label('',{classes:'pill pill-off'},{shrink:0,basis:'190px'},{'props.text':stateWord,'props.style.classes':{binding:{type:'expr',config:{expression:fx('status')},
     transforms:[{type:'script',code:`\tstates = ${JSON.stringify(FIX_STATE)}\n\treturn "pill " + states.get(value, ["", "pill-off"])[1]`}]}}}),
    text(`if(${fx('action')} = "", "Select a fix to see why the agent proposes it.", ${fx('action')})`,'text-strong',{grow:1,shrink:1,basis:'0px'}),
    fixButton('Approve…',CONFIRM,waiting,{'custom.action':expr(fx('action')),'custom.expected':expr(fx('expected')),'custom.undo':expr(fx('undo'))}),fixButton('Reject',REJECT,waiting)],{alignItems:'center'},{position:{shrink:0}}),
   fixRow('Why',`${fx('cause')} + if(${fx('confidence')} = "", "", " (confidence " + ${fx('confidence')} + ")")`),
   fixRow('Evidence',fx('evidence')),
   fixRow('Expected',fx('expected')),
   fixRow('Undo',fx('undo')),
   fixRow('Result',`if({view.custom.fixMsg} != "", {view.custom.fixMsg}, ${fx('result')})`)],{basis:'0px',grow:1},{overflow:'auto'})],
  {alignItems:'stretch'},{position:{basis:'190px',shrink:0}});

 const stale=label('▲ The report service is not running, or its data cannot be read. This page may be out of date.',{classes:'pill pill-warn'},{shrink:0},
  {'position.display':expr(`!${good} || coalesce(${list}[0,"age"], 999) > 30`)});
 return page([stale,flex('row',[
  box('Incidents, last 7 days',[incidents],{basis:'440px',shrink:0}),
  flex('column',[header,todo,story,fixPanel,feedback],{minHeight:'0'},{position:{basis:'0px',grow:1}})],
  {alignItems:'stretch',minHeight:'0'},{position:{basis:'0px',grow:1,shrink:1}})])};

export const PAGES=[['/','Overview',overview],['/power','Power',powerPage],['/cooling','Cooling',cooling],['/alarms','Alarms',alarms],['/report','Report',reportPage],['/history','History',journal],['/trends','Trends',trends]];
const nav=()=>flex('row',[label('RootTrace',{classes:'nav-title'},{shrink:0}),
 ...PAGES.map(([url,title])=>node('ia.input.button',{text:title,style:{classes:'nav-item'}},{position:{shrink:0,basis:'120px'},
  propConfig:{'props.style.classes':expr(`if({page.props.path} = "${url}", "nav-item nav-item-active", "nav-item")`)},
  events:{component:{onActionPerformed:{type:'nav',scope:'C',config:{page:url}}}}}))],
 {classes:'nav',alignItems:'stretch',overflow:'hidden',gap:'16px'});

// pages are built first: building them fills DETAILS
// second step of approving a fix: names the command, the expected result and the undo, then writes
const confirmView=()=>{
 const button=(word,code)=>node('ia.input.button',{text:word,style:{classes:'btn'}},{position:{shrink:0,basis:'170px'},
  events:{component:{onActionPerformed:{type:'script',scope:'G',config:{script:code}}}}});
 const pair=(title,param)=>row(title,label('',{classes:'rca-text'},{grow:1,shrink:1,basis:'0px'},{'props.text':expr(`{view.params.${param}}`)}));
 return flex('column',[label('Write this command to the controller?',{classes:'card-title'}),
  label('',{classes:'text-strong'},{shrink:0},{'props.text':expr('{view.params.action}')}),
  pair('Expected','expected'),pair('Undo','undo'),
  label('The gateway writes it as soon as you confirm. Cancel writes nothing.',{classes:'rca-text'}),
  label('',{classes:'rca-text'},{shrink:0},{'props.text':expr('{view.custom.msg}')}),
  flex('row',[button('Confirm and write',FIX_USER+APPROVE),button('Cancel','\tsystem.perspective.closePopup("confirm")')],{},{position:{shrink:0}})],
  {classes:'page',gap:'10px'})};

export const VIEWS=()=>{const pages=PAGES.map(([,title,build])=>[title,build(),[1200,800]]);
 return[['Nav',nav(),[1200,56]],['Status',banner(),[1200,36]],...pages,['FixConfirm',confirmView(),[560,260]],...[...DETAILS].map(([comp,d])=>[`Detail/${comp}`,detail(comp,d),[1100,820]])]};
export const PAGE_CONFIG={pages:Object.fromEntries(PAGES.map(([url,title])=>[url,{title,viewPath:title}])),
 sharedDocks:{cornerPriority:'top-bottom',top:[{anchor:'fixed',content:'push',handle:'hide',id:'nav',modal:false,resizable:false,show:'visible',size:56,viewPath:'Nav',viewParams:{}}],
  bottom:[{anchor:'fixed',content:'push',handle:'hide',id:'status',modal:false,resizable:false,show:'visible',size:36,viewPath:'Status',viewParams:{}}]}};
