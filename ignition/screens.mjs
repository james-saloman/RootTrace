// Operator screens (Perspective views). The only controller write is a fix the agent proposed and a person approves
// on the Report screen, and only for a command in fixes.mjs.
// Every state is shown as a word as well as a colour.
import {readFileSync} from 'node:fs';
import {ALARMS} from '../plc/src/demo.mjs';
import {TREE} from './tags.mjs';

import {PENS} from './styles/theme.mjs';
// status kind -> badge class: colour and word together, no shapes (docs/DESIGN.md 4.3)
const KIND={ok:'pill-normal',warn:'pill-warn',bad:'pill-fault',off:'pill-off',none:'pill-comm'};
import {FIXES,ALARM_PATH,EXPIRE_MIN,APPROVER_ROLE,PROJECT,HANDLER_NAME} from './fixes.mjs';
export const used=new Set();   // tag paths the screens read, checked by build.mjs
const ref=path=>{used.add(path);return`{[default]${path}}`};

/* ---------- component helpers ---------- */
let n=0;
const node=(type,props={},o={},...extra)=>{if(extra.length)throw new Error(`${type}: position, propConfig, children and events all go in one object`);
 return {type,meta:{name:o.name||`c${++n}`},props,...(o.position?{position:o.position}:{}),
 ...(o.propConfig?{propConfig:o.propConfig}:{}),...(o.children?{children:o.children}:{}),...(o.events?{events:o.events}:{})};};
// flex(direction, children, {classes, alignItems, justifyContent}): looks come from classes in styles/styles.css, never inline.
// Every container gets 'stack' (its gap); a class such as 'panel' changes the gap
const flex=(direction,children,{classes='',alignItems,justifyContent,...inline}={},o={})=>{
 if(Object.keys(inline).length)throw new Error('inline style in a view, use a class from styles/styles.css: '+Object.keys(inline));
 return node('ia.container.flex',{direction,...(alignItems?{alignItems}:{}),...(justifyContent?{justify:justifyContent}:{}),...(o.wrap?{wrap:'wrap'}:{}),
  style:{classes:`stack ${classes}`.trim()}},{children,position:o.position,propConfig:o.propConfig})};
const label=(text,style={},position={shrink:0},propConfig)=>node('ia.display.label',{text,style:{classes:'text-body',...style}},{position,propConfig});
const expr=expression=>({binding:{type:'expr',config:{expression}}});
const mapped=(path,mappings,fallback)=>({binding:{type:'tag',config:{mode:'direct',tagPath:ref(path).slice(1,-1)},
 transforms:[{type:'map',inputType:'scalar',outputType:'scalar',fallback,mappings:Object.entries(mappings).map(([k,v])=>({input:+k,output:v}))}]}});

// badge(cases, fallback): cases = [[condition expression, text, colour]], first true one wins.
// The fill fits the word inside a fixed slot: align puts it at the 'start' or 'end' side, '' in the centre.
// In rows the slot is BADGE_W wide and the fill ends at its right, so every row ends at the card's right edge
const BADGE_W='110px';
function badge(paths,cases,fallback,align='end'){
 const good=paths.map(p=>`isGood(${ref(p)})`).join(' && ');
 const part=(txt,k,i)=>i===1?`"${txt}"`:`"${['pill',align&&`pill-${align}`,KIND[k]].filter(Boolean).join(' ')}"`;
 const pick=i=>`if(!(${good}), ${part('NO DATA','none',i)}, ${cases.reduceRight((rest,c)=>`if(${c[0]}, ${part(c[1],c[2],i)}, ${rest})`,part(fallback[0],fallback[1],i))})`;
 return label('',{},{shrink:0,basis:BADGE_W},{'props.text':expr(pick(1)),'props.style.classes':expr(pick(2))});
}
const number=(path,format,unit)=>{const n=label('',{classes:'value'},{shrink:0,basis:'64px'},
 {'props.text':expr(`if(isGood(${ref(path)}), numberFormat(${ref(path)}, "${format}") + " ${unit}", "-")`)});return n};
const NAME={grow:1,shrink:1,basis:'100px'};
const line=(first,items)=>flex('row',[first,...items],{alignItems:'center'},{position:{shrink:0}});
// a row: the name on the left, its values and badges against the right edge (values right-aligned, badges pill-end)
const row=(name,...items)=>line(label(name,{},NAME),items);
// equipment rows: of(component, popup title, label inside the popup, items). link=false for a second row of the same equipment
const DETAILS=new Map();   // component -> {title, status: label -> items}
// equipment name that opens its popup: a label, underlined on hover (class link)
const nameLink=(text,comp,position,classes='link')=>node('ia.display.label',{text,style:{classes}},{position,events:{dom:{onClick:{type:'popup',scope:'C',
 config:{type:'open',id:'detail',viewPath:`Detail/${comp}`,viewParams:{},title:DETAILS.get(comp).title,modal:true,overlayDismiss:true,showCloseIcon:true,draggable:true,resizable:true,viewportBound:true}}}}});
const of=(comp,title,as,items,name,link=true)=>{
 const d=DETAILS.get(comp)??{title,status:new Map()};DETAILS.set(comp,d);d.status.set(as,items);
 if(!link)return row(name,...items);
 return line(nameLink(name,comp,NAME),items)};
const card=(title,rows,basis='360px')=>flex('column',[label(title,{classes:'card-title'}),...rows],
 {classes:'card'},{position:{basis,grow:1,shrink:0}});
// a main page (not a popup): class screen scales it to the window size, styles/styles.css
const page=(children,title)=>flex('column',[
 ...(title?[node('ia.display.label',{text:title,style:{classes:'text-title'}},{name:'page-title',position:{shrink:0}})]:[]),
 ...children],{classes:'page screen'});
const cards=items=>flex('row',items,{alignItems:'stretch'},{wrap:true,position:{shrink:0}});

/* ---------- equipment rows ---------- */
const breaker=(name,comp)=>{const t=`PLC/${comp}/BKR_${comp}`,p=m=>`${t}/${m}`,has=m=>`${ref(p(m))}`;
 const title=ALARMS.find(a=>a.id===`${comp}_Trip`).desc.replace(' tripped','');
 return of(comp,title,'Position',[badge(['Tripped','FailClose','FailOpen','Discrepancy','IsClosed','IsOpen'].map(p),[
  [has('Tripped'),'Tripped','bad'],[`${has('FailClose')} || ${has('FailOpen')} || ${has('Discrepancy')}`,'Failed','bad'],
  [has('IsClosed'),'Closed','ok'],[has('IsOpen'),'Open','off']],['MOVING','warn'])],name)};
// comp: the unit a motor is one part of (a compressor, one of two fans); the unit's own row comes first and names the popup
const mtr=(id,m,comp=id)=>`PLC/${comp}/MTR_${id}/${m}`;
const motorCases=(id,comp=id)=>[['Faulted','Running','Waiting','RunOut'].map(m=>mtr(id,m,comp)),[[ref(mtr(id,'Faulted',comp)),'Fault','bad'],[ref(mtr(id,'Running',comp)),'Running','ok'],[ref(mtr(id,'RunOut',comp)),'Starting','warn'],[ref(mtr(id,'Waiting',comp)),'Waiting','warn']],['Stopped','off']];
const motor=(name,id,comp)=>of(comp??id,name,comp?name:'State',[badge(...motorCases(id,comp))],name,!comp);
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
const loopDp=()=>of('SECP','Secondary pumps','Loop pressure',[number('PLC/SECP/SECP_DpPct','0','%')],'Loop pressure',false);
// position (field feedback), the PLC command and its mode; a technician sets Op_HALL_ValveManual / Op_HALL_ValveSet on the gateway (no screen write)
const valve=()=>{const man='PLC/HALL/Op_HALL_ValveManual';return[of('HALL','Data hall','Coil valve',[number('PLC/HALL/HALL_ValvePct','0','%')],'Coil valve',false),
 of('HALL','Data hall','Valve command',[number('PLC/HALL/LOOP_HALL/OutPct','0','%')],'Valve command',false),
 of('HALL','Data hall','Valve mode',[badge([man],[[ref(man),'Manual','warn']],['Automatic','ok'])],'Valve mode',false)]};
const pressure=()=>of('ET','Expansion tank','Loop pressure',[number('PLC/ET/CHW_PressPct','0','%')],'Loop pressure');
const quality=()=>of('CHEM','Water treatment','Conductivity',[number('PLC/CHEM/CHW_CondPct','0','%')],'Conductivity');
const waterCircuit=()=>[pressure(),motor('Make-up water pump','MUW'),quality()];
const hall=(name,as,tag,format,unit)=>of('HALL','Data hall',as,[number(`PLC/HALL/${tag}`,format,unit)],name);
const ROOM=[['Coolant distribution unit','CDU'],['Room air handler','CAHU'],['Fan wall','FWU'],['Electrical room air handler','AHU']];
const roomUnits=()=>ROOM.map(([name,id])=>motor(name,id));

/* ---------- pages ---------- */
const col=(order,width,sort='none')=>({enabled:true,order,width,sort,strictWidth:width!==''});
const hidden={enabled:false};
// row colour by priority while active; a cleared alarm is quiet. Classes alarm-* in styles/styles.css
const PRIORITIES=['diagnostic','low','medium','high','critical'];
// Perspective fills a missing row colour with its own (blue for a cleared alarm), so each style blanks them for the class to apply
const BLANK={backgroundColor:'',color:'',fontWeight:''};
const rows=cls=>({base:{...BLANK,classes:cls},priorities:Object.fromEntries(PRIORITIES.map(p=>[p,{...BLANK,classes:cls}]))});
const active={base:{...BLANK,classes:'alarm-active'},priorities:Object.fromEntries(PRIORITIES.map(p=>[p,{...BLANK,classes:p==='diagnostic'?'':`alarm-${p}`}]))};
const PAGER={options:[10,20,50],activeOption:20};
const alarmTable=basis=>node('ia.display.alarmstatustable',{style:{classes:'table'},refreshRate:1000,pager:PAGER,
 toolbar:{enablePreFilters:false,enableShelvedTab:false,enableConfiguration:false,enableFilter:false},
 columns:{active:{activeTime:col(0,170,'descending'),label:col(1,''),priority:col(2,110),state:col(3,220),displayPath:hidden,source:hidden,name:hidden}},
 filters:{active:{states:{activeUnacked:true,activeAcked:true,clearUnacked:true,clearAcked:false}}},
 rowStyles:{activeUnacked:active,activeAcked:active,clearUnacked:rows('alarm-cleared'),clearAcked:rows('alarm-cleared')}},
 {position:{basis,grow:1,shrink:0}});
// the bar docked under every page
const banner=()=>{const fo='PLC/Site/FO_Code';
 return flex('row',[
  badge([fo],[],['PLC data OK','ok'],'start'),
  label('First cause:',{classes:'bar-text'}),
  label('',{classes:'bar-strong'},{grow:1,shrink:1},{'props.text':mapped(fo,{0:'None recorded',...Object.fromEntries(ALARMS.map(a=>[a.code,a.desc]))},'No data from the PLC')}),
  label('',{classes:'bar-strong'},{shrink:0},{'props.text':expr('dateFormat(now(1000), "HH:mm:ss")')})
 ],{classes:'banner',alignItems:'center'})};

/* ---------- diagrams: fixed coordinates on a coordinate container (docs/DESIGN.md 3.3) ---------- */
const at=(x,y,width,height)=>({x,y,width,height});
const text=(x,y,str,classes='text-body',w=200,h=20)=>label(str,{classes},at(x,y,w,h));
const live=(x,y,w,h,expression,classes)=>label('',{classes},at(x,y,w,h),{'props.text':expr(expression)});
const shown=(path,format,unit)=>`if(isGood(${ref(path)}), numberFormat(${ref(path)}, "${format}") + " ${unit}", "---")`;
// a value on a diagram (plain bold text), with its name above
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
const popup=(x,y,w,comp,title)=>nameLink(title,comp,at(x,y,w,20),'link link-centre');
// at least 84 px wide, so "NO DATA" fits on one line; a narrower one widens about its centre
const TAG_W=84;
// align: 'start' keeps x as the left edge, 'end' keeps x+w as the right edge, '' keeps the centre
const tag=(x,y,w,paths,cases,fallback,align='')=>{const b=badge(paths,cases,fallback,align),grow=Math.max(0,TAG_W-w);
 b.position=at(x-(align==='start'?0:align==='end'?grow:grow/2),y,w+grow,18);return b};
// equipment box: its name above (opens the popup)
const eq=(cx,y,w,h,comp,title)=>[label('',{classes:'eq'},at(cx-w/2,y,w,h)),popup(cx-90,y-22,180,comp,title)];
// round symbol: green ring when running, red on a fault; icon or letter inside
const ring=(cx,cy,paths,bad,run,icon,letter)=>[label(letter??'',{classes:'ring'},at(cx-22,cy-22,44,44),{'props.style.classes':choose(paths,[[bad,'ring-bad'],[run,'ring-run']],'ring','ring-comm')}),
 ...(icon?[node('ia.display.icon',{path:icon,color:'var(--live)',style:{}},{position:at(cx-15,cy-15,30,30),propConfig:{'props.color':choose(paths,[[bad,'var(--sev-critical)'],[run,'var(--ok)']],'var(--live)','var(--state-comm)')}})]:[])];
// drawn in pixels, stored as fractions. It is as tall as its shape allows at the page width (class diagram), shrinks when
// the window is short, and keeps its shape (aspectRatio) so it scales evenly instead of stretching. It takes the spare
// height below the cards, which fit their rows, and the drawing sits centred in it.
// The page scale (class screen) keeps text and boxes in step
const diagram=(width,height,children)=>{
 if(width/height!==1904/580)throw new Error('styles/styles.css .psc-diagram assumes drawings of 1904 x 580');
 return node('ia.container.coord',{mode:'percent',aspectRatio:`${width}:${height}`,style:{classes:'fill diagram'}},{position:{basis:'auto',grow:1,shrink:1},
  children:children.map(c=>{const p=c.position;return{...c,position:{x:p.x/width,y:p.y/height,width:p.width/width,height:p.height/height}}})})};

// breaker square centred on x,y, with its state beside it
const bkr=(x,y,comp,left)=>{const p=m=>`PLC/${comp}/BKR_${comp}/${m}`,has=m=>ref(p(m)),paths=['Tripped','FailClose','FailOpen','Discrepancy','IsClosed','IsOpen'].map(p);
 const bad=`${has('Tripped')} || ${has('FailClose')} || ${has('FailOpen')} || ${has('Discrepancy')}`;
 return[label('',{classes:'bkr-open'},at(x-9,y-9,18,18),{'props.style.classes':choose(paths,[[bad,'bkr-bad'],[has('IsClosed'),'bkr-closed']],'bkr-open','bkr-comm')}),
  tag(left?x-16-TAG_W:x+16,y-9,TAG_W,paths,[[has('Tripped'),'Tripped','bad'],[bad,'Failed','bad'],[has('IsClosed'),'Closed','ok'],[has('IsOpen'),'Open','off']],['Moving','warn'],left?'end':'start')]};
const closed=c=>ref(`PLC/${c}/BKR_${c}/IsClosed`);

const X={I:380,M:950,B:1520};   // one column per power block
const power=()=>{
 const ua='PLC/UA/UA_Ok',ub='PLC/UB/UB_Ok',out='UPSTXU_UPSOUT',byp='UPSIN_UPSOUT',bat='PLC/BATT/I_BATT_OnBattery';
 const grid=`(${ref(ua)} || ${ref(ub)})`,g=[ua,ub],o=`PLC/${out}/BKR_${out}/IsClosed`,b=`PLC/${byp}/BKR_${byp}/IsClosed`;
 const viaUps=when([...g,o,bat],`(${grid} || ${ref(bat)}) && ${closed(out)}`);
 const outBus=when([...g,o,b,bat],`((${grid} || ${ref(bat)}) && ${closed(out)}) || (${grid} && ${closed(byp)})`);
 const parts=[
  ...[['UA',700,ua],['UB',1100,ub]].flatMap(([u,x,p])=>[popup(x-90,6,80,u,`Utility ${u[1]}`),
   ...vbox(x-92,28,'',`PLC/${u}/${u}_VoltPct`,'0','%'),tag(x+12,33,76,[p],[[ref(p),'Healthy','ok']],['Lost','bad'],'start'),
   ...wire([[x,12],[x,86]],when([p],ref(p))),arrow(x,16,'▼','arrow-supply'),dot(x,86)]),
  ...wire([[560,86],[1300,86]],when(g,grid),'wire',4),text(466,76,'UPS input','text-supply',90),
  ...wire([[950,86],[950,112]],when(g,grid)),dot(950,86),
  // its name left of the box, so the line from the UPS input does not cross it
  ...eq(950,112,130,56,'BATT','Main battery').slice(0,1),nameLink('Main battery','BATT',at(755,130,120,20),'link link-right'),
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
   tag(x-210,478,92,[v,o2],[[`!${ref(v)}`,'Dead','bad'],[closed(own),'On generator','warn']],['On utility','ok'],'start'),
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
  live(x-62,556,50,18,shown(`PLC/${id}/${id}_SocPct`,'0','%'),'text-centre'),tag(x-6,556,80,[p],[[ref(p),'On battery','warn']],['On mains','ok'],'start')]};
 parts.push(...load(X.I-60,hallV,gb('I')),popup(X.I-110,534,120,'HALL','Data hall racks'),
  ...load(X.M-90,mV,gb('M'),when([mV,ch,gb('M')],`${ref(mV)} && ${closed('SWBM_CH')}`,closed('GENM_SWBM'))),...bkr(X.M-90,500,'SWBM_CH'),popup(X.M-125,534,70,'CH','Chillers'),
  ...ups(X.M+50,'UPSM','Cooling UPS',mV,'M'),...ups(X.B,'UPSS','Services UPS',sV,'B'));
 return diagram(1904,580,parts)};

// chilled water, left to right: pumps -> chillers -> pumps -> storage -> room units -> data hall, and warm water back
// a valve or damper symbol: a disc across the pipe or duct (closed) turning to lie along it (open), turning with its position tag.
// Beside it: position, the PLC command and the mode. The disc's turn is the only inline style (a number has no class);
// its colour: amber in manual, red when it does not follow its command, grey with no data. dir: 'v' vertical pipe, 'h' horizontal duct
const valveSymbol=(cx,cy,{comp,title,pos,cmd,man,bad,dir='v'})=>{const paths=[pos,cmd,man,bad],closed=dir==='v'?at(cx-19,cy-3,38,6):at(cx-3,cy-19,6,38);
 return[label('',{classes:'ring'},at(cx-24,cy-24,48,48),{'props.style.classes':choose(paths,[[ref(bad),'ring-bad']],'ring','ring-comm')}),
  label('',{classes:'valve-disc'},closed,{'props.style.classes':choose(paths,[[ref(bad),'valve-disc-bad'],[ref(man),'valve-disc-manual']],'valve-disc','valve-disc-comm'),
   'props.style.transform':expr(`"rotate(" + toStr(if(isGood(${ref(pos)}), ${ref(pos)} * 0.9, 0)) + "deg)"`)}),
  popup(cx+36,cy-50,120,comp,title),
  ...vbox(cx+36,cy-26,'',pos,'0','%'),text(cx+36,cy+4,'command','text-body',64),...vbox(cx+96,cy-2,'',cmd,'0','%'),
  tag(cx+36,cy+28,100,[man],[[ref(man),'Manual','warn']],['Automatic','ok'],'start')]};
const coilValve=(cx,cy)=>valveSymbol(cx,cy,{comp:'HALL',title:'Coil valve',pos:'PLC/HALL/HALL_ValvePct',cmd:'PLC/HALL/LOOP_HALL/OutPct',man:'PLC/HALL/Op_HALL_ValveManual',bad:'PLC/HALL/AL_HALL_ValveFail/Active'});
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
  // pressure control: the speed, and the loop pressure it holds (percent of its setpoint)
  ...vbox(620,332,'','PLC/SECP/SECP_SpeedPct','0','%'),text(610,362,'speed','text-centre',100),
  live(560,382,220,20,`if(isGood(${ref('PLC/SECP/SECP_DpPct')}), "loop pressure " + numberFormat(${ref('PLC/SECP/SECP_DpPct')}, "0") + " %", "---")`,'text-centre'),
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
  // the coil valve holds the hall temperature: its opening is the cooling margin left
  ...[['Temperature','HALL_Temp','0.0','°C'],['Sensor A','HALL_TempA_C','0.0','°C'],['Sensor B','HALL_TempB_C','0.0','°C'],['Sensor C','HALL_TempC_C','0.0','°C'],['Cooling demand','HALL_LoadPct','0','%'],['Humidity','HALL_RhPct','0','%'],['Coil valve','HALL_ValvePct','0','%']]
   .flatMap(([name,t,f,u],i)=>[text(1590,84+i*40,name,'text-body',120),...vbox(1730,80+i*40,'',`PLC/HALL/${t}`,f,u)]),
  popup(1590,368,100,'LDS','Leak sensor'),tag(1730,369,80,[leak],[[ref(leak),'Leak','bad']],['Dry','ok']),...coilValve(1700,480));
 return diagram(1904,580,parts)};

// the equipment rows below also fill DETAILS, so pages call this before drawing popups
const group=(title,rows)=>flex('column',[label(title,{classes:'card-title'}),...rows],{classes:'card card-dense'},{position:{basis:'0px',grow:1,shrink:1}});
// bottom panel: read only status, one box per subject
const panel=groups=>flex('row',groups.map(([title,rows])=>group(title,rows)),{classes:'panel',alignItems:'stretch'},{position:{basis:'auto',grow:0,shrink:0}});
const equipment=()=>[utility('UA'),utility('UB'),ups('Main battery','BATT'),ups('Cooling UPS','UPSM'),ups('Services UPS','UPSS'),
 breaker('Output breaker','UPSTXU_UPSOUT'),breaker('Bypass breaker','UPSIN_UPSOUT'),breaker('Chiller feeder','SWBM_CH'),
 ...BLOCKS.flatMap(([k,what])=>[breaker(what,`RMU${k}_TX${k}`),breaker(what,`TX${k}_SWB${k}`),breaker(what,`GEN${k}_SWB${k}`),board([k,what])]),
 ...BLOCKS.flatMap(transformer),...BLOCKS.flatMap(transfer),...BLOCKS.flatMap(generator),
 motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),speed(),loopDp(),storage(),...roomUnits(),...valve(),...waterCircuit(),
 hall('Temperature','Temperature','HALL_Temp','0.0','°C'),hall('Sensor A','Sensor A','HALL_TempA_C','0.0','°C'),hall('Sensor B','Sensor B','HALL_TempB_C','0.0','°C'),hall('Sensor C','Sensor C','HALL_TempC_C','0.0','°C'),
 hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%'),
 (()=>{const l='PLC/LDS/I_LDS_Leak';return of('LDS','Leak sensor','State',[badge([l],[[ref(l),'Leak','bad']],['Dry','ok'])],'Leak sensor')})(),
 (()=>{const s='PLC/CH/CHW_Short';return of('CH','Chillers','Capacity',[badge([s],[[ref(s),'Short','bad']],['Enough','ok'])],'Capacity')})()];

const supplies=()=>['Utility and battery',[utility('UA'),utility('UB'),ups('Main battery','BATT'),ups('Cooling UPS','UPSM'),ups('Services UPS','UPSS')]];
const overview=()=>{equipment();return page([power(),panel([supplies(),
 ['Changeover',BLOCKS.flatMap(transfer)],['Generators',BLOCKS.flatMap(generator)],
 ['Cooling',[motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),storage(),...roomUnits().slice(0,4)]],
 ['Data hall',[hall('Temperature','Temperature','HALL_Temp','0.0','°C'),hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%')]]])],'Overview')};
const powerPage=()=>{equipment();return page([power(),panel([supplies(),
 ['Changeover',BLOCKS.flatMap(transfer)],['Generators',BLOCKS.flatMap(generator)],['Transformers',BLOCKS.flatMap(transformer)],
 ['UPS breakers',[breaker('Output','UPSTXU_UPSOUT'),breaker('Bypass','UPSIN_UPSOUT'),breaker('Chiller feeder','SWBM_CH')]]])],'Power')};
const cooling=()=>{equipment();return page([water(),panel([
 ['Chilled water',[motor('Primary pumps','CHWP'),motor('Chillers','CH'),motor('Secondary pumps','SECP'),speed(),loopDp(),storage()]],
 ['Room cooling',[...roomUnits(),...valve()]],
 ['Water circuit',waterCircuit()],
 ['Supplies',[board(BLOCKS[1]),ups('Cooling UPS','UPSM'),breaker('Chiller feeder','SWBM_CH')]],
 ['Data hall',[hall('Temperature','Temperature','HALL_Temp','0.0','°C'),hall('Sensor A','Sensor A','HALL_TempA_C','0.0','°C'),hall('Sensor B','Sensor B','HALL_TempB_C','0.0','°C'),hall('Sensor C','Sensor C','HALL_TempC_C','0.0','°C'),hall('Cooling demand','Cooling demand','HALL_LoadPct','0','%'),hall('Humidity','Humidity','HALL_RhPct','0','%')]]])],'Cooling')};

const alarms=()=>page([label('Active alarms',{classes:'text-title'}),alarmTable('300px')]);
const journal=()=>page([label('Alarm history (stored in the database)',{classes:'text-title'}),
 node('ia.display.alarmjournaltable',{style:{classes:'table'},name:'journal',refreshRate:5000,pager:PAGER,
  toolbar:{enablePreFilters:false,enableConfiguration:false},
  columns:{eventTime:col(0,170,'descending'),displayPath:col(1,''),label:hidden,eventState:col(2,140),priority:col(3,110),eventId:hidden,source:hidden,name:hidden},
  rowStyles:Object.fromEntries(['active','acked','cleared','enabled','disabled','system'].map(k=>[k,rows(k==='active'?'alarm-open':'alarm-past')]))},{position:{basis:'600px',grow:1,shrink:0}})]);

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
  {classes:'card fill'},{position})};
const RANGES=[['30','30 minutes'],['120','2 hours'],['480','8 hours']];
const trends=()=>{
 const pick=flex('row',[label('Show the last',{classes:'text-strong'}),...RANGES.map(([m,name])=>node('ia.input.button',{text:name,style:{classes:'range'}},{position:{shrink:0,basis:'110px'},
  propConfig:{'props.style.classes':expr(`if({view.custom.minutes} = "${m}", "range range-active", "range")`)},
  events:{component:{onActionPerformed:{type:'script',scope:'G',config:{script:`\tself.view.custom.minutes = "${m}"`}}}}}))],{alignItems:'center'},{position:{shrink:0,basis:'30px'}});
 const half={basis:'0px',grow:1,shrink:1};
 const c=(title,pens,unit)=>chart(title,pens,half,'{view.custom.minutes}',unit);
 const line3=items=>flex('row',items,{classes:'fill',alignItems:'stretch'},{position:half});
 return page([pick,
  line3([c('Data hall temperature, °C',[['Used','PLC/HALL/HALL_Temp'],['Sensor A','PLC/HALL/HALL_TempA_C'],['Sensor B','PLC/HALL/HALL_TempB_C'],['Sensor C','PLC/HALL/HALL_TempC_C']],'°C'),
   c('Transformer load, %',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_LoadPct`]),'%'),
   c('Transformer winding, °C',BLOCKS.map(([k,what])=>[what,`PLC/TX${k}/TX${k}_WindingC`]),'°C')]),
  line3([c('Battery charge, %',[['Main','PLC/BATT/BATT_SocPct'],['Cooling','PLC/UPSM/UPSM_SocPct'],['Services','PLC/UPSS/UPSS_SocPct']],'%'),
   c('Storage and loop pressure, %',[['Storage','PLC/TES/TES_LevelPct'],['Pressure','PLC/ET/CHW_PressPct']],'%'),
   c('Generator fuel, %',BLOCKS.map(([k,what])=>[what,`PLC/GEN${k}/GEN${k}_FuelPct`]),'%')])],'Trends')};

/* ---------- building air side (plc/src/air.mjs), one of each unit ---------- */
const UNIT={AHU:'Electrical room air handler',FCU:'Fan coil unit',CRAC:'Computer room air conditioner',RTU:'Rooftop unit',VAV:'VAV box',DOAS:'Outdoor air unit'};
const reading=(u,name,tag,unit)=>of(u,UNIT[u]??'Weather station',name,[number(`PLC/${u}/${tag}`,unit==='%'?'0':'0.0',unit)],name,false);
const contact=(u,name,tag,yes,no)=>of(u,UNIT[u],name,[badge([`PLC/${u}/${tag}`],[[ref(`PLC/${u}/${tag}`),...yes]],no)],name,false);
// what the drawing has no room for; also fills each unit's popup
const airRows=()=>({
 AHU:[motor(UNIT.AHU,'AHU'),reading('AHU','Return air','AHU_RetC','°C'),reading('AHU','Water supply','AHU_CwsC','°C'),reading('AHU','Water return','AHU_CwrC','°C'),reading('AHU','Water flow','AHU_FlowPct','%'),reading('AHU','Supply pressure','AHU_DpPct','%')],
 FCU:[motor(UNIT.FCU,'FCU')],
 CRAC:[of('CRAC',UNIT.CRAC,'Fans',[badge(['PLC/CRAC/CRAC_FanOn'],[[ref('PLC/CRAC/CRAC_FanOn'),'Running','ok']],['Stopped','bad'])],UNIT.CRAC),reading('CRAC','Suction pressure','CRAC_C1_SuctPct','%'),contact('CRAC','Filter','I_CRAC_Filter',['Change','warn'],['Clean','ok']),contact('CRAC','Flood detector','I_CRAC_Flood',['Flood','bad'],['Dry','ok'])],
 RTU:[motor(UNIT.RTU,'RTU'),reading('RTU','Return air damper','RTU_RaDamperPct','%'),reading('RTU','Exhaust air damper','RTU_EaDamperPct','%'),reading('RTU','Suction, circuit 1','RTU_C1_SuctPct','%'),reading('RTU','Suction, circuit 2','RTU_C2_SuctPct','%'),contact('RTU','Filter','I_RTU_Filter',['Change','warn'],['Clean','ok'])],
 VAV:[of('VAV',UNIT.VAV,'Zone temperature',[number('PLC/VAV/VAV_ZoneC','0.0','°C')],UNIT.VAV),reading('VAV','Airflow setpoint','LOOP_VAV_Flow/OutPct','%'),contact('VAV','Zone','Op_VAV_Occupied',['Occupied','ok'],['Empty','off'])],
 DOAS:[motor(UNIT.DOAS,'DOAS'),reading('WSS','Outside air','OA_TempC','°C'),reading('WSS','Outside humidity','OA_RhPct','%'),reading('DOAS','Filter','DOAS_FilterDpPct','%')]});
const airPage=()=>{
 equipment();const rows=airRows();
 const state=(cx,y,id,u)=>tag(cx-42,y,84,...motorCases(id,u));
 // a running part: its ring, name above and state below
 const machine=(cx,cy,id,u,title,icon)=>[...(title?[text(cx-60,cy-44,title,'text-centre',120)]:[]),...ring(cx,cy,[mtr(id,'Faulted',u),mtr(id,'Running',u)],ref(mtr(id,'Faulted',u)),ref(mtr(id,'Running',u)),icon),state(cx,cy+28,id,u)];
 const FAN='material/toys',COMP='material/ac_unit';
 const duct=(pts,paths,on=ref(paths[0]))=>wire(pts,when(paths,on),'wire-gen');
 const val=(u,x,y,title,tag,unit)=>vbox(x,y,title,`PLC/${u}/${tag}`,unit==='%'?'0':'0.0',unit);
 const pos=(u,x,y,name,title,bad,dir)=>valveSymbol(x,y,{comp:u,title,pos:`PLC/${u}/${u}_${name}Pct`,cmd:`PLC/${u}/LOOP_${u}_${name}/OutPct`,man:`PLC/${u}/Op_${u}_${name}Manual`,bad:`PLC/${u}/AL_${u}_${bad}Fail/Active`,dir});
 const flag=(u,x,y,tagName,yes,no)=>tag(x,y,104,[`PLC/${u}/${tagName}`],[[ref(`PLC/${u}/${tagName}`),...yes]],no);
 const W=600,H=232,L=[12,652,1292],T=[34,324],run=(id,u)=>mtr(id,'Running',u);
 const box=(u,c,r,draw)=>[...eq(L[c]+W/2,T[r],W,H,u,UNIT[u]),...draw(L[c],T[r],T[r]+140)];   // x, y of the box and the height of its duct
 // units on chilled water: the coil valve, then the fan that blows over the coil
 const onWater=(u,extra)=>(x,y,d)=>[...duct([[x+16,d],[x+584,d]],[run(u)]),arrow(x+584,d,'▶','arrow-supply'),
  ...pos(u,x+60,d,'Valve','Chilled water valve','Valve'),...machine(x+330,d,u,u,'',FAN),...val(u,x+390,d-32,'',u+'_FanPct','%'),text(x+380,d+6,'fan speed','text-centre',100),
  ...val(u,x+40,y+30,'Room',u+'_RoomC','°C'),...val(u,x+150,y+30,'Supply air',u+'_SatC','°C'),...extra(x,y),
  flag(u,x+470,y+30,`I_${u}_Pan`,['Pan full','bad'],['Pan dry','ok']),flag(u,x+470,y+56,`I_${u}_Leak`,['Leak','bad'],['No leak','ok'])];
 const parts=[
  ...box('AHU',0,0,onWater('AHU',(x,y)=>[...val('AHU',x+370,y+30,'Filter','AHU_FilterDpPct','%'),flag('AHU',x+470,y+196,'I_AHU_FanFail',['Fan failed','bad'],['All fans OK','ok'])])),
  ...box('FCU',1,0,onWater('FCU',()=>[])),
  // computer room air conditioner: two fans, its own compressor, condenser water
  ...box('CRAC',2,0,(x,y,d)=>[...duct([[x+16,d],[x+584,d]],['PLC/CRAC/CRAC_FanOn']),arrow(x+584,d,'▶','arrow-supply'),
   ...machine(x+90,d,'CRAC_C1','CRAC','Compressor',COMP),...machine(x+250,d,'CRAC_F1','CRAC','Fan 1',FAN),...machine(x+380,d,'CRAC_F2','CRAC','Fan 2 (standby)',FAN),
   ...val('CRAC',x+40,y+30,'Return air','CRAC_RetC','°C'),...val('CRAC',x+150,y+30,'Supply air','CRAC_SatC','°C'),
   flag('CRAC',x+470,y+30,'I_CRAC_WaterFlow',['Water flow','ok'],['No water','bad']),flag('CRAC',x+470,y+56,'I_CRAC_Smoke',['Smoke','bad'],['No smoke','ok']),flag('CRAC',x+470,y+82,'I_CRAC_Gas',['Gas leak','bad'],['No gas','ok'])]),
  // rooftop unit: outside air mixes with return air, two refrigerant circuits cool it, the fan holds the duct pressure
  ...box('RTU',0,1,(x,y,d)=>[...duct([[x+16,d],[x+W,d]],[run('RTU')]),
   ...pos('RTU',x+60,d,'OaDamper','Outside air damper','Damper','h'),...machine(x+290,d,'RTU_C1','RTU','Circuit 1',COMP),...machine(x+400,d,'RTU_C2','RTU','Circuit 2',COMP),...machine(x+520,d,'RTU','RTU','Fan',FAN),
   ...val('RTU',x+40,y+30,'Mixed air','RTU_MatC','°C'),...val('RTU',x+150,y+30,'Return air','RTU_RatC','°C'),...val('RTU',x+260,y+30,'Supply air','RTU_SatC','°C'),...val('RTU',x+370,y+30,'Duct pressure','RTU_StaticPct','%'),...val('RTU',x+480,y+30,'Fan speed','RTU_FanPct','%'),
   flag('RTU',x+238,y+200,'RTU_Econ',['Free cooling','ok'],['Fresh air min','off']),flag('RTU',x+348,y+200,'O_RTU_Heat_Run',['Heating','warn'],['Heat off','off'])]),
  // the box on the rooftop unit's duct: zone temperature -> airflow setpoint -> damper
  ...duct([[L[0]+W,T[1]+140],[L[1],T[1]+140]],[run('RTU')]),
  ...box('VAV',1,1,(x,y,d)=>[...duct([[x,d],[x+584,d]],[run('RTU')]),arrow(x+584,d,'▶','arrow-supply'),
   ...pos('VAV',x+60,d,'Damper','Damper','Damper','h'),...val('VAV',x+40,y+30,'Zone','VAV_ZoneC','°C'),...val('VAV',x+150,y+30,'Supply air','VAV_SatC','°C'),
   ...val('VAV',x+300,d-32,'','VAV_FlowPct','%'),text(x+290,d+6,'airflow','text-centre',100),
   text(x+410,d-30,'heating coil','text-centre',104),flag('VAV',x+410,d+6,'O_VAV_Heat_Run',['Heating','warn'],['Off','off'])]),
  // outdoor air unit: isolation damper, drying coil, fan
  ...box('DOAS',2,1,(x,y,d)=>[...duct([[x+16,d],[x+584,d]],[run('DOAS')]),arrow(x+584,d,'▶','arrow-supply'),
   text(x+30,d-30,'isolation damper','text-centre',120),flag('DOAS',x+38,d+6,'I_DOAS_Iso_Open',['Open','ok'],['Closed','bad']),
   ...machine(x+250,d,'DOAS_C1','DOAS','Compressor',COMP),...machine(x+400,d,'DOAS','DOAS','Fan',FAN),...val('DOAS',x+470,d-32,'','DOAS_FanPct','%'),text(x+460,d+6,'fan speed','text-centre',100),
   ...val('DOAS',x+40,y+30,'After coil','DOAS_CoilC','°C'),...val('DOAS',x+150,y+30,'Supply air','DOAS_SatC','°C'),...val('DOAS',x+260,y+30,'Room pressure','DOAS_RoomDpPct','%')])];
 return page([diagram(1904,580,parts),panel(Object.entries(rows).map(([u,r])=>[UNIT[u],r]))],'Air handling')};

/* ---------- equipment popup (read only) ---------- */
const signal=(comp,t)=>{const path=`PLC/${comp}/${t.name}`;
 const text=t.dataType==='Boolean'?`if(${ref(path)}, "YES", "NO")`:`numberFormat(${ref(path)}, "0.#")`;
 return row(t.documentation,label('',{classes:'value'},{shrink:0,basis:'80px'},{'props.text':expr(`if(isGood(${ref(path)}), ${text}, "-")`)}))};
const alarmRow=a=>{const p=`PLC/${a.comp}/${a.tag}/Active`;return row(a.desc,badge([p],[[ref(p),'ACTIVE','bad']],['Normal','ok']))};
// popup sizes in px, measured in a browser: a card is its title plus a row each; cards and page edges are 8 apart
const POP={card:32,row:28,gap:8,pad:8},MAX_POP=1010;
// returns [view, height]: the popup is as tall as its content, so it leaves no empty space at the bottom
const detail=(comp,{status})=>{
 const tags=(TREE.PLC[comp]._tags??[]).filter(t=>!t.name.endsWith('_Raw'));
 // trend the analog values; equipment without any trends its on/off signals
 const analog=tags.filter(t=>t.dataType==='Float4'&&!t.name.startsWith('Op_')),pens=(analog.length?analog:tags.filter(t=>t.historyEnabled)).slice(0,PENS.length);
 const alarms=ALARMS.filter(a=>a.comp===comp);
 // two columns, so the popup fits a 1920x1080 browser window without scrolling
 const column=(children,basis,grow)=>flex('column',children,{},{position:{basis,grow,shrink:0}});
 const stack=(title,rows,grow=0)=>flex('column',[label(title,{classes:'card-title'}),...rows],{classes:'card'},{position:{shrink:0,grow}});
 const cards=[[...status].map(([as,items])=>row(as,...items)),tags.map(t=>signal(comp,t)),alarms.length?alarms.map(alarmRow):[label('No alarms for this equipment')]];
 const tall=some=>some.reduce((h,rows)=>h+POP.card+POP.row*rows.length,0)+POP.gap*(some.length-1),chartH=280+26*pens.length;
 // equipment with many signals: the alarms go to a third column, so the popup still fits the height of the window
 const wide=tall(cards)>MAX_POP,left=wide?Math.max(tall(cards.slice(0,2)),tall(cards.slice(2))):tall(cards),width=wide?1760:1100;
 const top=[stack('Status',cards[0]),stack('Signals',cards[1],wide?1:0)],alarmCard=stack('Alarms',cards[2],1);
 // the chart and the last card fill their columns, so both end at the bottom of the popup
 const view=flex('row',[
  ...(wide?[column(top,'640px',0),column([alarmCard],'600px',0)]:[column([...top,alarmCard],'600px',0)]),
  column([chart('Last 30 minutes',pens.map(t=>[t.documentation.replace(/[^\w ]+/g,' '),`PLC/${comp}/${t.name}`]),{basis:`${chartH}px`,grow:1,shrink:0})],'440px',1)],
  {classes:'page'});
 return[view,[width,Math.max(left,chartH)+2*POP.pad]]};

/* ---------- incident report (docs/DESIGN.md 8): stored advice, not live data. It writes the engineer's verdict to the database,
   and to the controller only a fix the agent proposed, when a person approves it (fixes.mjs) ---------- */
// a Python literal (the scripts are Jython): only paths and booleans, so JSON needs just its booleans renamed
const py=v=>JSON.stringify(v).replace(/\btrue\b/g,'True').replace(/\bfalse\b/g,'False');
const FIX_USER='\tauth = self.session.props.auth\n\tuser = auth.user.userName if auth.authenticated else "anonymous"\n';
// approve: a gateway message handler, not a session script. The tag provider refuses every tag write from a session
// (build.mjs), so a session, even an approver's, cannot write a tag; only this handler can. It checks the approver's
// password and role itself, then everything the agent was checked for, then writes once. A second click finds the status changed.
// It returns "ok" when written, else the text to show in the popup.
export const HANDLER=[
 'user = payload.get("user")',
 'password = payload.get("password")',
 'fid = payload.get("fix")',
 // seen live: the box showed a user name the gateway never received (browser autofill), reported as a wrong password
 'if not user or not password:',
 '\treturn "No user name or password was received (user name: " + str(len(user or "")) + " characters, password: " + str(len(password or "")) + "). Type both again. Nothing written."',
 'roles = system.security.getUserRoles(user, password, "default")',
 `if not roles or "${APPROVER_ROLE}" not in list(roles):`,
 `\treturn "Wrong user name or password, or no ${APPROVER_ROLE} role. Nothing written."`,
 'if not fid:','\treturn "No fix was passed to this popup. Nothing written."',
 `allowed = ${py(Object.fromEntries(Object.entries(FIXES).map(([k,f])=>[k,{path:'[default]'+f.path,values:f.values}])))}`,
 `alarms = ${py(Object.fromEntries(Object.entries(ALARM_PATH).map(([k,p])=>[k,'[default]'+p])))}`,
 'def close(status, result):',
 '\tsystem.db.runPrepUpdate("update rca_fixes set status=?, decided_by=?, decided_at=coalesce(decided_at, now()), done_at=now(), result=? where id=?", [status, user, result, fid], "db")',
 '\treturn result',
 'def cleared(name):',
 '\tif name not in alarms:',
 '\t\treturn False',
 '\tq = system.tag.readBlocking([alarms[name]])[0]',
 '\treturn q.quality.isGood() and not q.value',
 // an alarm that cannot be read is neither active nor cleared: both checks then refuse
 'def active(name):',
 '\tif name not in alarms:',
 '\t\treturn False',
 '\tq = system.tag.readBlocking([alarms[name]])[0]',
 '\treturn q.quality.isGood() and bool(q.value)',
 'try:',
 `\trows = system.db.runPrepQuery("select tag, value, cause_alarm, status, proposed_at > now() - interval '${EXPIRE_MIN} minutes', clears from rca_fixes where id=?", [fid], "db")`,
 '\tif not rows or rows[0][3] != "proposed":',
 '\t\treturn "This fix no longer waits for approval."',
 '\ttag, value, cause = rows[0][0], bool(rows[0][1]), rows[0][2]',
 '\tfix = allowed.get(tag)',
 '\tif not rows[0][4]:',
 `\t\treturn close("expired", "Expired: not approved within ${EXPIRE_MIN} minutes. Nothing written.")`,
 '\tif not fix or value not in fix["values"]:',
 '\t\treturn close("refused", "Refused: the command is not in the allowed list. Nothing written.")',
 '\tif not active(rows[0][5]):',
 '\t\treturn close("refused", "Refused: the alarm this should clear, " + rows[0][5] + ", is not active or cannot be read. Nothing written.")',
 '\tif cause and cause != rows[0][5] and not cleared(cause):',
 '\t\treturn close("refused", "Refused: the cause alarm " + cause + " is still active or cannot be read, so a reset would not hold. Nothing written.")',
 `\tif system.db.runPrepUpdate("update rca_fixes set status='approved', decided_by=?, decided_at=now() where id=? and status='proposed'", [user, fid], "db") != 1:`,
 '\t\treturn "This fix no longer waits for approval."',
 '\tres = system.tag.writeBlocking([fix["path"]], [value])[0]',
 '\tif not res.isGood():',
 '\t\treturn close("failed", "Approved, but the write failed: " + str(res) + ". Not retried.")',
 `\tsystem.db.runPrepUpdate("update rca_fixes set status='applied', result=? where id=?", ["Approved and written by " + user + ".", fid], "db")`,
 '\treturn "ok"',
 'except Exception as e:',
 '\treturn "Failed: " + str(e)'].map(l=>'\t'+l).join('\n');
// the popup only passes what was typed to the handler; the password is cleared from the view at once
const APPROVE=[
 'user = self.view.custom.user',
 'password = self.view.custom.password',
 'self.view.custom.password = ""',
 'try:',
 `\tres = system.util.sendRequest(project="${PROJECT}", messageHandler="${HANDLER_NAME}", payload={"fix": self.view.params.fix, "user": user, "password": password}, scope="G")`,
 'except Exception as e:',
 '\tres = "Failed: " + str(e)',
 'if res == "ok":',
 '\tsystem.perspective.closePopup("confirm")',
 'else:',
 '\tself.view.custom.msg = res'].map(l=>'\t'+l).join('\n');
// the first step only opens the confirm popup: one click never writes to the controller
const CONFIRM='\tself.view.custom.fixMsg = ""\n\tsystem.perspective.openPopup("confirm", "FixConfirm", params={"fix": self.view.custom.fix, "action": self.custom.action, "expected": self.custom.expected, "undo": self.custom.undo}, title="Confirm the write", modal=True, showCloseIcon=True, overlayDismiss=False, draggable=False, resizable=False, viewportBound=True)';
const REJECT=['try:',
 `\tn = system.db.runPrepUpdate("update rca_fixes set status='rejected', decided_by=?, decided_at=now(), done_at=now(), result=? where id=? and status='proposed'", [user, "Rejected by " + user + ". Nothing written.", self.view.custom.fix], "db")`,
 '\tself.view.custom.fixMsg = "Rejected. Nothing written." if n == 1 else "This fix no longer waits for approval."',
 'except Exception as e:',
 '\tself.view.custom.fixMsg = "Failed: " + str(e)'].map(l=>'\t'+l).join('\n');
// status -> [word with its shape, style class]
const FIX_STATE={proposed:['Waiting for approval','pill-warn'],approved:['Writing','pill-warn'],applied:['Written, checking','pill-warn'],
 cleared:['Alarm cleared','pill-normal'],'not cleared':['Alarm not cleared','pill-fault'],failed:['Write failed','pill-fault'],
 refused:['Refused','pill-fault'],unknown:['Outcome unknown','pill-fault'],rejected:['Rejected','pill-off'],expired:['Expired','pill-off']};
const reportPage=()=>{
 const list=ref('PLC/Report/List'),good=`isGood(${list})`;
 // the report picked in the list, else the newest
 const field=name=>`if(${good}, coalesce(lookup(${list}, {view.custom.id}, try(${list}[0,"${name}"], ""), "id", "${name}"), ""), "")`;
 const text=(expression,classes='rca-text',position={shrink:0})=>label('',{classes},position,{'props.text':expr(expression)});
 const scripted=(expression,code)=>({binding:{type:'expr',config:{expression},transforms:[{type:'script',code}]}});
 const box=(title,children,position,extra='')=>flex('column',[...(title?[label(title,{classes:'card-title'})]:[]),...children],{classes:`card card-report ${extra}`.trim()},{position});
 const column=([field,title,width])=>({field,visible:true,sortable:false,header:{title},...(width?{width,strictWidth:true}:{})});
 const table=(name,columns,hidden,rows,position,propConfig,events)=>node('ia.display.table',{columns:[...columns.map(column),{field:hidden,visible:false}],pager:{top:false,bottom:rows>0,initialOption:rows,activeOption:rows,options:[rows]},style:{classes:'table'}},
  {name,position,propConfig,events:{component:events}});
 const bare=n=>{n.props.enableHeader=false;return n};
 const script=code=>({type:'script',scope:'G',config:{script:code}});
 // headlines name every cause with its alarm text; the list and title show the first one, without it
 const SHORT='\timport re\n\tdef short(h):\n\t\treturn re.sub(r" \\([^()]*\\)", "", h or "")\n';

 const incidents=table('list',[['when','Started (UTC)',112],['first','First cause',0],['state','State',72]],'id',20,{basis:'0px',grow:1},
  {'props.data':{binding:{type:'tag',config:{mode:'direct',tagPath:'[default]PLC/Report/List'},transforms:[{type:'script',code:
   SHORT+'\tif value is None:\n\t\treturn []\n\trows = []\n\tfor i in range(value.getRowCount()):\n\t\tif not value.getValueAt(i, "id"):\n\t\t\tcontinue\n\t\thead = short(value.getValueAt(i, "headline"))\n\t\trows.append({"id": value.getValueAt(i, "id"), "when": (value.getValueAt(i, "started") or "")[5:16], "first": head.split(" | ")[0].split(" and ")[0], "state": value.getValueAt(i, "state")})\n\treturn rows'}]}}},
  {onRowClick:script('\tself.view.custom.id = event.value["id"]\n\tself.view.custom.cause = 0\n\tself.view.custom.note = ""\n\tself.view.custom.choice = ""\n\tself.view.custom.saved = ""')});

 const chip=(expression,classes,basis)=>label('',{classes:'pill pill-off'},{shrink:0,basis},{'props.text':expr(expression),'props.style.classes':expr(classes)});
 const header=box(null,[
  flex('row',[
   chip(`if(${field('state')} = "Active", "Still active", "Ended")`,`if(${field('state')} = "Active", "pill pill-fault", "pill pill-off")`,'auto'),
   chip(`"Confidence " + if(indexOf(${field('confidence')}, "HIGH") = 0, "high", if(indexOf(${field('confidence')}, "MEDIUM") = 0, "medium", "unknown"))`,
    `if(indexOf(${field('confidence')}, "HIGH") = 0, "pill pill-normal", if(indexOf(${field('confidence')}, "MEDIUM") = 0, "pill pill-warn", "pill pill-off"))`,'auto'),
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
  box('What to do',[advice('Cause','Cause'),advice('Inspect','Inspect'),advice('Fix','Fix'),advice('Prevent','Prevent')],{basis:'0px',grow:1},'scroll')],
  {alignItems:'stretch'},{position:{basis:'170px',shrink:0}});

 // each event opens its equipment popup, where there is one
 const titles=JSON.stringify(Object.fromEntries([...DETAILS].map(([comp,d])=>[comp,d.title])));
 const events=table('events',[['t','Time (UTC)',90],['text','Event',0],['open','Equipment',90]],'comp',8,{basis:'0px',grow:1},
  {'props.data':scripted(field('timeline'),`\tif not value:\n\t\treturn []\n\tnames = ${titles}\n\trows = system.util.jsonDecode(value)\n\tfor r in rows:\n\t\tr["open"] = "Open" if r["comp"] in names else ""\n\treturn rows`)},
  {onRowClick:script(`\tnames = ${titles}\n\tcomp = event.value.get("comp")\n\tif comp in names:\n\t\tsystem.perspective.openPopup("detail", "Detail/" + comp, title=names[comp], modal=True, overlayDismiss=True, showCloseIcon=True, draggable=True, resizable=True, viewportBound=True)`)});
 // the summary and any unexplained events: one column, one bullet per sentence, so a wrapped line is not read as a new item
 const plain=label('',{classes:'rca-text'},{shrink:0},{'props.text':{binding:{type:'expr-struct',config:{struct:{summary:field('summary'),followed:field('followed')},waitOnAll:true},
  transforms:[{type:'script',code:`\tout = [u"\\u2022 " + l.strip() for l in (value.summary or "").split("\\n") if l.strip()]\n\tmark = "Cause not identified for:"\n\tf = value.followed or ""\n\tif mark in f:\n\t\trest = [l.strip() for l in f[f.index(mark):].split("\\n") if l.strip()]\n\t\tout += ["", rest[0]] + [u"\\u2022 " + l for l in rest[1:]]\n\treturn "\\n".join(out)`}]}}});
 const story=flex('row',[
  box('In plain words',[plain],{basis:'0px',grow:1},'scroll'),
  box('Timeline (select an event to see its equipment)',[events],{basis:'0px',grow:1})],{classes:'fill',alignItems:'stretch'},{position:{basis:'0px',grow:1,shrink:1}});

 // feedback (docs/DESIGN.md 8.6): pick a verdict in a joined three-way choice, add a note, then Save writes one row
 const SAVE=`\tif not self.custom.report or not self.view.custom.choice:\n\t\treturn\n\tauth = self.session.props.auth\n\tuser = auth.user.userName if auth.authenticated else "anonymous"\n\ttry:\n\t\tsystem.db.runPrepUpdate("insert into rca_feedback(report_id,username,verdict,note,headline) values(?,?,?,?,?)", [self.custom.report, user, self.view.custom.choice, self.view.custom.note, self.custom.headline], "db")\n\t\tself.view.custom.saved = "Saved: " + self.view.custom.choice + ". Thank you."\n\t\tself.view.custom.choice = ""\n\t\tself.view.custom.note = ""\n\texcept:\n\t\tself.view.custom.saved = "Failed to save. Try again."`;
 const option=word=>node('ia.input.button',{text:word,style:{classes:'seg-item'}},{position:{shrink:0,basis:'124px'},
  propConfig:{'props.text':expr(`if({view.custom.choice} = "${word}", "✓ ${word}", "${word}")`),
   'props.style.classes':expr(`if({view.custom.choice} = "${word}", "seg-item seg-item-on", "seg-item")`)},
  events:{component:{onActionPerformed:script(`\tself.view.custom.choice = "${word}"\n\tself.view.custom.saved = ""`)}}});
 const feedback=flex('row',[
  flex('column',[label('Was this report right?',{classes:'text-strong'}),
   text(`if({view.custom.saved} != "", {view.custom.saved}, if(${field('verdict')} = "", "No verdict yet.", "Last verdict: " + ${field('verdict')}))`,'feedback-status',{shrink:0})],
   {classes:'tight',justifyContent:'center'},{position:{basis:'280px',shrink:1}}),
  flex('row',[option('Right'),option('Partly right'),option('Wrong')],{classes:'seg',alignItems:'stretch'},{position:{shrink:0,basis:'374px'}}),
  node('ia.input.text-field',{placeholder:'Optional note: what was missed or wrong',text:'',style:{classes:'field'}},{position:{basis:'200px',grow:1},
   propConfig:{'props.text':{binding:{type:'property',config:{path:'view.custom.note',bidirectional:true}}}}}),
  node('ia.input.button',{text:'Save verdict',style:{classes:'btn-primary'}},{position:{shrink:0,basis:'136px'},
   propConfig:{'custom.report':expr(field('id')),'custom.headline':expr(field('headline')),'props.enabled':expr(`{view.custom.choice} != ""`)},
   events:{component:{onActionPerformed:script(SAVE)}}})],
  {classes:'card feedback',alignItems:'center'},{position:{shrink:0,basis:'56px'}});

 // fixes the agent proposed: a person reads why, the evidence and the undo, then approves or rejects one
 const fixes=ref('PLC/Report/Fixes'),fx=name=>`coalesce(lookup(${fixes}, {view.custom.fix}, "", "id", "${name}"), "")`;
 const fixList=table('fixes',[['proposed','Proposed (UTC)',112],['action','Command',0]],'id',0,{basis:'0px',grow:1},
  {'props.data':{binding:{type:'tag',config:{mode:'direct',tagPath:'[default]PLC/Report/Fixes'},transforms:[{type:'script',code:
   '\tif value is None:\n\t\treturn []\n\treturn [{"id": value.getValueAt(i, "id"), "proposed": value.getValueAt(i, "proposed"), "action": value.getValueAt(i, "action")} for i in range(value.getRowCount())]'}]}}},
  {onRowClick:script('\tself.view.custom.fix = event.value["id"]\n\tself.view.custom.fixMsg = ""')});
 const fixRow=(title,expression)=>flex('row',[label(title,{classes:'text-strong'},{shrink:0,basis:'80px'}),
  text(expression,'rca-text',{grow:1,shrink:1,basis:'0px'})],{alignItems:'flex-start'},{position:{shrink:0}});
 const stateWord=scripted(fx('status'),`\tstates = ${JSON.stringify(FIX_STATE)}\n\treturn states.get(value, ["Select a fix", ""])[0]`);
 const fixButton=(word,code,enabled,custom={})=>node('ia.input.button',{text:word,style:{classes:'btn-primary'}},{position:{shrink:0,basis:'150px'},
  propConfig:{'props.enabled':expr(enabled),...custom},events:{component:{onActionPerformed:script(FIX_USER+code)}}});
 const waiting=`${fx('status')} = "proposed"`;
 const anyWaiting=`toStr(lookup(${fixes}, "proposed", "", "status", "id")) != ""`,fixShown=`coalesce({view.custom.fixOpen}, false) || ${anyWaiting}`;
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
   fixRow('Result',`if({view.custom.fixMsg} != "", {view.custom.fixMsg}, ${fx('result')})`)],{basis:'0px',grow:1},'scroll')],
  {alignItems:'stretch'},{position:{basis:'190px',shrink:0},
   propConfig:{'position.display':expr(fixShown)}});
 // the section shrinks to this one line unless a fix waits for approval (then it opens by itself) or the user opens it
 const fixBar=node('ia.input.button',{text:'',style:{classes:'fold'}},{position:{shrink:0,basis:'36px'},
  propConfig:{'props.text':expr(`if(${fixShown}, "▾  ", "▸  ") + "Fixes proposed by the agent  ·  " + if(${anyWaiting}, "A fix waits for approval", if(try(${fixes}[0,"id"], 0) = 0, "None in the last 24 hours", "Proposed in the last 24 hours"))`),'props.enabled':expr(`!(${anyWaiting})`)},
  events:{component:{onActionPerformed:script('\tself.view.custom.fixOpen = not self.view.custom.fixOpen')}}});

 const stale=label('The report service is not running, or its data cannot be read. This page may be out of date.',{classes:'pill pill-warn'},{shrink:0},
  {'position.display':expr(`!${good} || try(${list}[0,"age"], 999) > 30`)});
 return page([stale,flex('row',[
  box('Latest incidents, last 7 days',[incidents],{basis:'440px',shrink:0}),
  flex('column',[header,todo,story,fixBar,fixPanel,feedback],{classes:'fill'},{position:{basis:'0px',grow:1}})],
  {classes:'fill',alignItems:'stretch'},{position:{basis:'0px',grow:1,shrink:1}})],'Incident reports')};

export const PAGES=[['/','Overview',overview],['/power','Power',powerPage],['/cooling','Cooling',cooling],['/air','Air',airPage],['/alarms','Alarms',alarms],['/report','Report',reportPage],['/history','History',journal],['/trends','Trends',trends]];
// the logo is embedded in the view, so the gateway needs no image upload
const LOGO='data:image/png;base64,'+readFileSync(new URL('styles/logo.png',import.meta.url)).toString('base64');
const nav=()=>flex('row',[node('ia.display.image',{source:LOGO,alt:'RootTrace logo',fit:{mode:'contain'},style:{classes:'nav-logo'}},{position:{shrink:0,basis:'88px'}}),
 label('RootTrace',{classes:'nav-title'},{shrink:0}),
 ...PAGES.map(([url,title])=>node('ia.input.button',{text:title,style:{classes:'nav-item'}},{position:{shrink:0,basis:'96px'},
  propConfig:{'props.style.classes':expr(`if({page.props.path} = "${url}", "nav-item nav-item-active", "nav-item")`)},
  events:{component:{onActionPerformed:{type:'nav',scope:'C',config:{page:url}}}}})),
 // the project needs a signed-in user (build.mjs): who that is, and the way out
 label('',{},{grow:1,shrink:1,basis:'0px'}),
 node('ia.input.button',{text:'Log out',style:{classes:'nav-item'}},{position:{shrink:0,basis:'220px'},
   propConfig:{'props.text':expr('"Log out " + coalesce({session.props.auth.user.userName}, "")')},
   events:{component:{onActionPerformed:{type:'script',scope:'G',config:{script:'\tsystem.perspective.logout()'}}}}})],
 {classes:'nav',alignItems:'stretch'});

// pages are built first: building them fills DETAILS
// second step of approving a fix: names the command, the expected result and the undo, then writes
const confirmView=()=>{
 const button=(word,code)=>node('ia.input.button',{text:word,style:{classes:'btn-primary'}},{position:{shrink:0,basis:'170px'},
  events:{component:{onActionPerformed:{type:'script',scope:'G',config:{script:code}}}}});
 const pair=(title,param)=>row(title,label('',{classes:'rca-text'},{grow:1,shrink:1,basis:'0px'},{'props.text':expr(`{view.params.${param}}`)}));
 // a text field sends its text only on blur or Enter unless deferUpdates is off (the password field always sends each key), so Confirm
 // right after typing the user name saw an empty one; seen live 2026-12-14
 const signIn=(title,type,key)=>row(title,node(type,{text:'',...type==='ia.input.text-field'&&{deferUpdates:false},style:{classes:'field'}},{position:{grow:1,shrink:1,basis:'0px'},
  propConfig:{'props.text':{binding:{type:'property',config:{path:`view.custom.${key}`,bidirectional:true}}}}}));
 return flex('column',[label('Write this command to the controller?',{classes:'card-title'}),
  label('',{classes:'text-strong'},{shrink:0},{'props.text':expr('{view.params.action}')}),
  pair('Expected','expected'),pair('Undo','undo'),
  label('The gateway writes it as soon as you confirm. Cancel writes nothing.',{classes:'rca-text'}),
  signIn('User','ia.input.text-field','user'),signIn('Password','ia.input.password-field','password'),
  label('',{classes:'rca-text'},{shrink:0},{'props.text':expr('{view.custom.msg}')}),
  flex('row',[button('Confirm and write',APPROVE),button('Cancel','\tsystem.perspective.closePopup("confirm")')],{},{position:{shrink:0}})],
  {classes:'page'})};

export const VIEWS=()=>{const pages=PAGES.map(([,title,build])=>[title,build(),[1200,800]]);
 return[['Nav',nav(),[1200,56]],['Status',banner(),[1200,36]],...pages,['FixConfirm',confirmView(),[560,340]],...[...DETAILS].map(([comp,d])=>{const [view,size]=detail(comp,d);return[`Detail/${comp}`,view,size]})]};
export const PAGE_CONFIG={pages:Object.fromEntries(PAGES.map(([url,title])=>[url,{title,viewPath:title}])),
 sharedDocks:{cornerPriority:'top-bottom',top:[{anchor:'fixed',content:'push',handle:'hide',id:'nav',modal:false,resizable:false,show:'visible',size:56,viewPath:'Nav',viewParams:{}}],
  bottom:[{anchor:'fixed',content:'push',handle:'hide',id:'status',modal:false,resizable:false,show:'visible',size:36,viewPath:'Status',viewParams:{}}]}};
