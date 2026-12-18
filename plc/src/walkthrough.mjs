// Builds plc/out/walkthrough.html: pick a fault and step through what each routine did.  node plc/src/walkthrough.mjs
// Every step is recorded by running the real program in the stand-in interpreter, so the page cannot drift from the logic.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {DEMO,ALARMS,SIMS,AOIS} from './demo.mjs';
import {load,parse} from './interp.mjs';

const BLOCKS=[['I','Data hall'],['M','Cooling plant'],['B','Building services']],MOTORS=[['CHWP','Primary pumps'],['CH','Chillers'],['SECP','Secondary pumps'],['CDU','Coolant distribution unit'],['CAHU','Room air handler'],['FWU','Fan wall'],['AHU','Electrical room air handler'],['MUW','Make-up water pump']];
const STEPS={0:'on utility',10:'waiting for the generator',20:'opening the incomer',30:'closing the generator breaker',40:'on generator',45:'dropping the generator',50:'opening the generator breaker',60:'closing the incomer',90:'locked out'};
const STATES={0:'stopped',1:'start delay',2:'cranking',3:'resting between cranks',4:'warming up',5:'ready',6:'cooling down'};
// the routines in the order the controller runs them, with the question each one answers
const ROUTINES=[['Equipment','What does the simulated plant report? (P_Sim, stands in for the wiring)'],['Init','Has the controller just started?'],['Signals','What do the sensors say, and are they believable?'],
 ['Breakers','May each breaker close, and did it move?'],['Generators','Is utility power gone? Start engines and change over'],['Protection','Is a transformer too hot?'],
 ['Cooling','Run pumps and chillers in a safe order'],['AirWater','Cool the electrical room and the small rooms with chilled water'],['AirRooftop','Run the rooftop unit and the VAV box it feeds'],['AirOutdoor','Bring in dried outside air'],['AirComputerRoom','Run the computer room air conditioner'],['Alarms','What is wrong?'],['Events','What went wrong first?'],['Housekeeping','Clear the operator buttons']];
const HOME={A_Breaker:'Breakers',A_Transfer:'Generators',A_Generator:'Generators',A_Motor:'Cooling',A_Loop:'Cooling',A_Alarm:'Alarms'};

/* ---------- a rung in words ---------- */
const name=x=>x.endsWith('.DN')?`timer ${x.slice(0,-3)} finished`:x;
const COMPARE={EQU:'=',NEQ:'≠',GEQ:'≥',LEQ:'≤',GRT:'>',LES:'<'};
const phrase=({op,a})=>{const[x,y,z]=a;
 if(op==='XIC')return x.endsWith('.DN')?name(x):`${x} is on`;
 if(op==='XIO')return x.endsWith('.DN')?`timer ${x.slice(0,-3)} not finished`:`${x} is off`;
 if(COMPARE[op])return`${x} ${COMPARE[op]} ${y}`;
 if(op==='ONS')return'only on the first scan this becomes true';
 const does={OTE:()=>`turn ${x} on (off otherwise)`,OTL:()=>`latch ${x} on`,OTU:()=>`latch ${x} off`,TON:()=>`run timer ${x}`,MOV:()=>`set ${y} to ${x}`,COP:()=>`copy ${x} to ${y}`,
  ADD:()=>`set ${z} to ${x} + ${y}`,SUB:()=>`set ${z} to ${x} − ${y}`,ABS:()=>`set ${y} to the size of ${x}`,CLR:()=>`set ${x} to 0`,GSV:()=>`read the clock into ${a[3]}`,JSR:()=>`run routine ${x}`}[op];
 return'➜ '+(does?does():`run block ${op} on ${x}`)};
const words=list=>list.map(x=>x.legs?`( ${x.legs.map(words).join('  OR  ')} )`:phrase(x)).join(' · ');

/* ---------- what is worth showing: [tag path, value -> sentence, or nothing] ---------- */
const WATCH=[];
const watch=(path,say)=>WATCH.push({path,say}),when=text=>v=>v?text:null,onOff=(on,off)=>v=>v?on:off;
for(const u of['A','B'])watch(`U${u}_Ok`,onOff(`Utility ${u} voltage is healthy again`,`Utility ${u} voltage is outside its limits`));
for(const[u,what]of[['BATT','Main battery'],['UPSM','Cooling UPS'],['UPSS','Services UPS']])watch(`I_${u}_OnBattery`,onOff(`${what}: running on battery power`,`${what}: no longer on battery power`));
for(const[k,what]of BLOCKS){watch(`I_SWB${k}_VoltOk`,onOff(`${what} switchboard has voltage`,`${what} switchboard lost voltage`));
 watch(`TX${k}_GridOk`,onOff(`${what}: utility supply reaches the transformer again`,`${what}: utility supply no longer reaches the transformer`));
 watch(`ATS_SWB${k}.SeqStep`,v=>`${what} changeover: step ${v}, ${STEPS[v]}`);
 watch(`ATS_SWB${k}.StepFail`,when(`${what} changeover: a breaker step failed`));watch(`ATS_SWB${k}.WaitFail`,when(`${what} changeover: the generator took too long`));
 watch(`GEN_GEN${k}.State`,v=>`${what} generator: ${STATES[v]}`);watch(`GEN_GEN${k}.StartOut`,onOff(`${what} generator: start output on`,`${what} generator: start output off`));
 watch(`GEN_GEN${k}.FailStart`,when(`${what} generator failed to start`));watch(`GEN_GEN${k}.FailRun`,when(`${what} generator stopped unexpectedly`));
 watch(`O_RMU${k}_TX${k}_Trip`,onOff(`${what} transformer: trip command sent`,`${what} transformer: trip command removed`))}
const breakers=DEMO.tags.filter(t=>t.type==='A_Breaker').map(t=>[t.name,t.desc.replace(/ breaker$/,'')]);
for(const[tag,what]of breakers){watch(`${tag}.CloseOut`,onOff(`${what}: close command on`,`${what}: close command off`));
 watch(`${tag}.IsClosed`,when(`${what}: proven closed`));watch(`${tag}.IsOpen`,when(`${what}: proven open`));
 watch(`${tag}.Tripped`,when(`${what}: breaker tripped`));watch(`${tag}.FailClose`,when(`${what}: did not close in time`));watch(`${tag}.FailOpen`,when(`${what}: did not open in time`))}
// the page draws the MOTORS above; the air units' motors appear only in the steps
for(const[m,what]of [...MOTORS,...DEMO.tags.filter(t=>t.type==='A_Motor'&&!MOTORS.some(([m])=>'MTR_'+m===t.name)).map(t=>[t.name.slice(4),t.desc])]){watch(`MTR_${m}.RunOut`,onOff(`${what}: run command on`,`${what}: run command off`));watch(`MTR_${m}.Running`,onOff(`${what}: proven running`,`${what}: stopped`));
 watch(`MTR_${m}.Faulted`,when(`${what}: locked out by a fault`))}
watch('CHW_Short',onOff('Cooling capacity is short','Cooling capacity is enough again'));
for(const a of ALARMS)watch(`${a.tag}.Active`,onOff(`Alarm: ${a.desc} (${a.cls})`,`Alarm cleared: ${a.desc}`));
watch('FO_Code',v=>v?`First cause recorded: ${ALARMS[v-1].desc}`:null);

/* ---------- record ---------- */
const rungs={};   // "name#i" -> the rung, shared by all scenarios
const source=Object.fromEntries([...DEMO.programs[1].routines,...AOIS.filter(a=>a.rungs)].map(r=>[r.name,r.rungs]));
const rung=(where,i)=>{const key=`${where}#${i}`,[comment,text]=source[where][i];rungs[key]??={where,comment,text,words:words(parse(text))};return key};
// an alarm is explained by its condition rung, not by the shared block that latches it
const condition=Object.fromEntries(ALARMS.map(a=>[`${a.tag}.Active`,source.Alarms.findIndex(([,t])=>t.endsWith(`OTE(Cond_${a.id});`))]));
const at=(s,path)=>{let o=s;for(const k of path)o=o[k];return o};
// only writes to watched tags are read back, and the program writes many others on every scan
const watched=new Set(WATCH.map(w=>w.path));for(const w of WATCH)w.parts=w.path.split('.');
const contact=(s,b)=>{const d=s['BKR_'+b];return d.Tripped?'tripped':d.FailClose||d.FailOpen||d.Discrepancy?'failed':d.IsClosed?'closed':d.IsOpen?'open':'moving'};
const snapshot=s=>({ua:+!!s.UA_Ok,ub:+!!s.UB_Ok,batt:Math.round(s.BATT_SocPct),onBatt:+!!s.I_BATT_OnBattery,ups:contact(s,'UPSTXU_UPSOUT'),bypass:contact(s,'UPSIN_UPSOUT'),
 boards:BLOCKS.map(([k])=>({feed:contact(s,`RMU${k}_TX${k}`),main:contact(s,`TX${k}_SWB${k}`),own:contact(s,`GEN${k}_SWB${k}`),volt:+!!s[`I_SWB${k}_VoltOk`],grid:+!!s[`TX${k}_GridOk`],
  step:s[`ATS_SWB${k}`].SeqStep,gen:s[`GEN_GEN${k}`].State,bad:+!!(s[`GEN_GEN${k}`].FailStart||s[`GEN_GEN${k}`].FailRun)})),
 motors:MOTORS.map(([m])=>s[`MTR_${m}`].Faulted?'fault':s[`MTR_${m}`].Running?'running':'stopped'),tes:Math.round(s.TES_LevelPct),temp:+s.HALL_Temp.toFixed(1),
 first:s.FO_Code?ALARMS[s.FO_Code-1].desc:'',alarms:ALARMS.filter(a=>s[a.tag].Active).length});

let settled;{const m=load(DEMO);for(let i=0;i<1200;i++)m.scan();settled=m.s}
// plan: {seconds: [fault tags set to 1 or 0, sentence]}
function record(id,title,seconds,plan){
 const written=new Map();let n=0;
 const m=load(DEMO,{saved:settled,onWrite:(path,where)=>where&&watched.has(path)&&written.set(path,{name:where.name,i:where.i,n:++n})}),{s}=m;
 const prev=new Map(WATCH.map(w=>[w.path,at(s,w.parts)])),steps=[{t:0,events:[],snap:snapshot(s)}];
 for(let scan=0;scan<seconds*10;scan++){
  const t=scan/10,events=[],todo=plan[t];written.clear();
  if(todo){for(const[tag,v]of Object.entries(todo[0]))s[tag]=v;events.push({r:'Equipment',text:'You: '+todo[1],n:-1})}
  m.scan();
  for(const{path,parts,say}of WATCH){const v=at(s,parts);if(v===prev.get(path))continue;prev.set(path,v);
   const text=say(v);if(!text)continue;
   const w=written.get(path),e={r:w?HOME[w.name]||w.name:'Equipment',text,tag:path,v:+v,n:w?.n??0};
   if(w)e.rung=path in condition&&v?rung('Alarms',condition[path]):rung(w.name,w.i);
   events.push(e)}
  if(!events.length)continue;
  const last=steps.at(-1),merge=steps.length>1&&!todo&&t-last.t<.5;
  events.sort((a,b)=>a.n-b.n);
  if(merge){last.events.push(...events);last.snap=snapshot(s)}else steps.push({t,events,snap:snapshot(s)})}
 for(const x of steps)for(const e of x.events)delete e.n;
 return{id,title,steps}}

const LOSS={Sim_UA_Loss:1,Sim_UB_Loss:1},BACK={Sim_UA_Loss:0,Sim_UB_Loss:0};
const scenarios=[record('story','Both utilities fail, then return',130,{0:[LOSS,'both utility supplies fail'],45:[BACK,'both utility supplies return']})];
for(const f of SIMS){
 const slow=f.slow?1800:/CHWP|CH_|SECP|CDU|CAHU|FWU|MUW|SWBM_CH|TXM_SWBM/.test(f.name)?600:f.name==='Sim_Overload'?300:90,text=f.desc[0].toUpperCase()+f.desc.slice(1);
 const plan=f.after?{0:[{[f.after]:1},SIMS.find(x=>x.name===f.after).desc],60:[{[f.name]:1},text]}:f.late?{0:[LOSS,'both utility supplies fail'],30:[{[f.name]:1},text]}:f.outage?{0:[{...LOSS,[f.name]:1},`${f.desc}, and both utility supplies fail`]}:{0:[{[f.name]:1},f.desc]};
 scenarios.push(record(f.name,text+(f.outage||f.late?' (during a utility failure)':''),slow,plan))}

/* ---------- checks ---------- */
const seen=scenarios[0].steps.flatMap(x=>x.events).filter(e=>e.tag==='ATS_SWBI.SeqStep').map(e=>e.v);
assert.deepEqual(seen,[10,20,30,40,50,60,0],'the story must walk through the whole changeover');
SIMS.forEach((f,i)=>{const a=ALARMS.find(a=>a.id===f.expect);
 assert.ok(scenarios[i+1].steps.some(x=>x.events.some(e=>e.tag===a.tag+'.Active'&&e.v&&e.rung)),`${f.name}: the page never shows its alarm`)});
for(const x of scenarios.flatMap(s=>s.steps).flatMap(s=>s.events))assert.ok(ROUTINES.some(r=>r[0]===x.r),'event from an unlisted routine: '+x.r);

/* ---------- page ---------- */
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const data=JSON.stringify({scenarios,rungs,routines:ROUTINES,boards:BLOCKS.map(b=>b[1]),motors:MOTORS.map(m=>m[1]),STEPS,STATES}).replaceAll('<','\\u003c');
const html=read('walkthrough.html').replace('/*TOKENS*/',()=>read('../../sim/styles/tokens.css')).replace('"DATA"',()=>data);
writeFileSync(new URL('../out/walkthrough.html',import.meta.url),html);
console.log(`ok: plc/out/walkthrough.html written (${scenarios.length} scenarios, ${scenarios.reduce((a,s)=>a+s.steps.length,0)} steps, ${(html.length/1024).toFixed(0)} KB)`);
