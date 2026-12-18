// Incident report from the alarm journal: reads the stored PLC alarms (and changeovers from tag history) and runs the simulator's diagnosis rules on them.
//   node ignition/report.mjs            report on the latest incident in the database (the test setup must be running)
//   node ignition/report.mjs --hours 24 look further back (default 8)
//   node ignition/report.mjs --check    no database: run every fault in the stand-in PLC and check the report names its cause
//   node report.mjs --watch             the compose service: keeps the table behind the Report screen up to date
// It never writes to the controller. Only --watch writes to the database: its own rca_* tables, and the agent's login.
// It creates rca_feedback for the screen's verdict buttons but never changes what is stored there.
// It creates rca_fixes for fixes the agent proposes (fixes.mjs), expires unapproved ones after 5 minutes,
// and 2 minutes after an approved write records whether the expected alarm cleared and stayed clear. It never retries one.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dispatch} from './github.mjs';

/* ---------- the diagnosis rules, loaded from the simulator (the same way its self-check does) ---------- */
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
new Function(read('../sim/data/componentKnowledge.js'))();
const sim=new Function('toast','refresh',read('../sim/data/engine.js')+
 ';return{NODE,EDGE,CAUSES,BY_NOTE,recKey,incidents,diagnose,report}')(()=>{},()=>{});
const K=globalThis.KNOWLEDGE;

/* ---------- PLC alarm -> {id, kind} in the simulator's terms ---------- */
const ALARMS=read('../plc/out/alarms.csv').trim().split('\n').slice(1).map(l=>{const[code,tag,component,cls,pri]=l.split(',');return{code:+code,id:tag.slice(3,-7),component,cls,pri:+pri,desc:l.split(',').slice(5).join(',')}});
const RULES=[
 [/^SWB._Transfer$/,'transfer_failed'],[/^SWB._Interlock$/,'interlock'],
 [/^COMM_Cooling_Lost$/,'comm_lost',()=>'CHM'],[/^COMM_Power_Lost$/,'comm_lost',()=>'CTRL'],[/^COMM_UPS_Lost$/,'comm_lost',()=>'BATT'],
 [/^U[AB]_Lost$/,'supply_lost'],[/^RMU._TX._Trip$/,'overtemp_trip'],[/_Trip$/,'breaker_trip'],[/_SWB._Fail$|^RMU._TX._Fail$|^UPS\w+_Fail$|^SWBM_CH_Fail$/,'breaker_fail'],
 [/_Overload$/,'overload',a=>a.component.startsWith('TX')?a.component:null],[/^LDS_Leak$/,'leak'],
 [/^GEN._EStop$/,'gen_estop'],[/^GEN._Inhibit$/,'gen_inhibit'],[/^GEN._FailStart$/,'gen_fail_start'],[/^GEN._FailRun$/,'gen_fail_run'],[/^GEN._LowFuel$/,'low_fuel'],
 [/^(CHWP|CH|SECP|CDU|CAHU|FWU|AHU|FCU|RTU|DOAS|MUW)_(Fault|FailStart|FailRun)$/,'machine_fail'],
 [/_C\d_(Fault|FailStart|FailRun)$/,'compressor_fail'],[/^CRAC_F\d_(Fault|FailStart|FailRun)$|^AHU_FanFail$/,'fan_fail'],[/_LowCharge$|^CRAC_GasLeak$/,'refrigerant_leak'],
 [/^(AHU|RTU|DOAS|CRAC)_FiltersDirty$/,'air_filter'],[/^(AHU|FCU)_ValveFail$|^CRAC_WaterFail$/,'air_valve'],[/^(AHU|FCU|RTU|DOAS)_SpeedFail$/,'fan_speed'],[/_DamperFail$/,'damper_fail'],
 [/^(AHU|FCU)_(Pan|Leak)$|^CRAC_Flood$/,'unit_water'],[/^CRAC_Smoke$/,'smoke_trip'],[/^(AHU|FCU|VAV|CRAC)_Hot$/,'zone_hot'],[/^CHEM_Quality$/,'water_quality'],[/^HALL_FiltersDirty$/,'filters_dirty'],[/^SECP_SpeedFail$/,'speed_fail'],[/^HALL_ValveFail$/,'valve_fail'],
 [/^CHW_PressLow$/,'pressure_low'],[/^MUW_LongRun$/,'makeup_long'],[/^HALL_RhHigh$/,'humidity_high'],[/_Sensor$|^HALL_TempDiff$/,'sensor_bad'],
 [/_WindingHigh$/,'winding_high'],[/^SWB._Dead$/,'no_voltage'],[/_OnBattery$/,'on_battery'],[/^(BATT|UPSM|UPSS)_Low$/,'battery_low'],
 [/_Stopped$/,'stopped'],[/^TES_Discharging$/,'tes_discharge'],[/^TES_Empty$/,'tes_empty'],[/^HALL_TempHigh$/,'hall_hot'],[/^HALL_TempCrit$/,'hall_critical']];
const MAP=Object.fromEntries(ALARMS.map(a=>{const r=RULES.find(([re,k,f])=>re.test(a.id)&&(f?f(a):true));
 assert.ok(r,'no rule for PLC alarm '+a.id);return[a.id,{id:(r[2]?r[2](a):null)??a.component,kind:r[1]}]}));
// not alarms: states read from the tag history, so changeovers do not clutter the operator's alarm list
const STATES=['I','M','B'].flatMap(k=>[
 {name:'SWB'+k+'_OnGen',id:'SWB'+k,kind:'changeover',tag:`BKR_GEN${k}_SWB${k}.IsClosed`,path:`plc/gen${k}_swb${k}/bkr_gen${k}_swb${k}/isclosed`.toLowerCase()},
 {name:'GEN'+k+'_Start',id:'GEN'+k,kind:'gen_start',tag:`GEN_GEN${k}.StartOut`,path:`plc/gen${k}/gen_gen${k}/startout`.toLowerCase()}]);
// the data hall coil valve control held fully open: the cooling is at its limit. A REAL: on at min, off below off,
// as it hovers just under 100 and an off and on within EARLY s would be reordered
STATES.push({name:'HALL_ValveOpen',id:'HALL',kind:'cooling_maxed',tag:'LOOP_HALL.OutPct',path:'plc/hall/loop_hall/outpct',min:99.9,off:95});
const isOn=(s,v,was)=>+v>=((was?s.off:s.min)??1);
for(const s of STATES)MAP[s.name]={id:s.id,kind:s.kind};
// causes are keyed by component and kind (sensor faults also by alarm), so two causes sharing both would show as one
for(const k of ['comm_lost'])assert.equal(new Set(Object.values(MAP).filter(m=>m.kind===k).map(m=>m.id)).size,Object.values(MAP).filter(m=>m.kind===k).length,k+': two alarms share a component');
for(const[name,m]of Object.entries(MAP)){assert.ok(sim.NODE[m.id]||sim.EDGE[m.id],`${name}: ${m.id} is not in the simulator`);assert.ok(K.events[m.kind],`${name}: no text for ${m.kind}`);
 const a=ALARMS.find(a=>a.id===name);if(a)assert.equal(sim.CAUSES.has(m.kind),a.cls==='cause',`${name}: PLC class and rule kind disagree`)}

// a critical incident has a cause alarm of priority 1 (the GitHub issue, notify() below). Keyed like a record: component|kind
const CRIT=new Set(ALARMS.filter(a=>a.cls==='cause'&&a.pri===1).map(a=>MAP[a.id].id+'|'+MAP[a.id].kind));

const FALLBACK_MIN=15;
const waitingForAgent=(id,analysis,now)=>(!analysis||analysis.status==='running')&&now-id<FALLBACK_MIN*60e3;
const fixText=list=>list.map(f=>`- ${f.action}\n  Writes ${f.tag} = ${f.value}. Expected: ${f.expected}\n  Status when this was opened: ${f.status}. Approve it on the Report screen within 5 minutes; a proposal expires after that. It cannot be approved from GitHub.`).join('\n')||'The agent proposed no fix.';

// alarms -> records. Times: t is seconds since the simulator's clock origin, so its clock shows the real UTC time of day.
// ponytail: incidents spanning midnight UTC show wrapped times; give report() a real clock when that matters
// kinds whose label is too general on its own, so the PLC's own wording is added
const VAGUE=new Set(['comm_lost','machine_fail','breaker_fail',...sim.BY_NOTE]);
const ORIGIN=Date.UTC(2026,0,1,8),EARLY=.75;  // s: more than the PLC's 0.5 s alarm on-delay ("changeover failed" has none), plus storage jitter
function records(events){   // events: [{ms, name, on}] in stored order
 const out=[],add=(e,name,on)=>{const m=MAP[name];out.push({t:(e.ms-ORIGIN)/1000,id:m.id,kind:m.kind,on,note:VAGUE.has(m.kind)?ALARMS.find(a=>a.id===name).desc:undefined,cause:sim.CAUSES.has(m.kind)})};
 // a fully open valve is recorded only while the hall is hot, so a long one does not join separate incidents
 let full=false,fullAt=0,shown=false;const hot=new Set();
 for(const e of events){if(!MAP[e.name])continue;
  if(e.name==='HALL_ValveOpen'){full=e.on;if(full)fullAt=e.ms;if(!full&&shown){add(e,e.name,false);shown=false}continue}
  add(e,e.name,e.on);
  if(/^HALL_Temp(High|Crit)$/.test(e.name)){hot[e.on?'add':'delete'](e.name);
   // its record sits at the alarm, but when it really began is a clue to a slow fault (scoring set 3), so it is named
   if(e.on&&full&&!shown){add(e,'HALL_ValveOpen',true);if(e.ms-fullAt>=1000)out.at(-1).note='since '+utc(fullAt).slice(11);shown=true}else if(!hot.size&&shown){add(e,'HALL_ValveOpen',false);shown=false}}}
 // a cause raised within EARLY s of its effects is put first: the journal cannot order them closer than that
 return out.map((r,i)=>[r.t-(r.cause&&r.on?EARLY:0),i,r]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(([,,r])=>{delete r.cause;return r})}

/* ---------- one stored row per incident, for the Report screen ---------- */
const utc=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
const lines=list=>list.map(e=>`${e.t}  ${e.text}`).join('\n');
function rows(events){
 return sim.incidents(records(events)).filter(i=>i.some(r=>r.on)).slice(-30).map(i=>{
  const r=sim.report(i),open=new Set();for(const x of i)open[x.on?'add':'delete'](sim.recKey(x));
  const at=x=>ORIGIN+Math.round(x.t*1000),lost=i.some(x=>x.on&&x.kind==='comm_lost');
  // words, never a percentage: nothing has been measured against past incidents (docs/DESIGN.md 8.4)
  const confidence=!r.groups.length?'NOT IDENTIFIED: no cause alarm explains these events'
   :r.unknown.length?`MEDIUM: ${r.unknown.length} event(s) not explained`
   :lost?'MEDIUM: a data link was lost, so events may be missing'
   :r.groups.some(g=>g.causes.some(c=>c.cause===K.causes.cooling_maxed.cause))?'MEDIUM: the cooling was at full output, and what limits it is not stored':'HIGH: every event is explained';
  const causes=r.groups.flatMap(g=>g.causes).filter((c,n,all)=>all.findIndex(x=>x.cause===c.cause)===n);
  return{id:at(i[0]),started:utc(at(i[0])),state:open.size?'Active':'Ended',critical:i.some(x=>x.on&&CRIT.has(x.id+'|'+x.kind)),
   headline:r.groups.map(g=>g.title).join(' | ')||'Cause not identified',confidence,
   data_window:`Alarms from ${utc(at(i[0]))} to ${utc(at(i.at(-1)))} UTC`,
   summary:r.plain.join('\n'),
   advice:causes.map(c=>`${c.text}\nCause: ${c.cause}\nInspect: ${c.check}\nFix: ${c.fix.join(' ')}\nPrevent: ${c.prevent.join(' ')}`).join('\n\n')||'No advice: the cause is not identified.',
   // effects under the cause they follow from: a flat list was read as if every effect followed every cause
   followed:[...r.groups.flatMap(g=>[g.title,...(g.effects.length?g.effects.map(e=>`  ${e.t}  ${e.text}`):['  Nothing followed.'])]),...(r.unknown.length?['','Cause not identified for:',lines(r.unknown)]:[])].join('\n'),
   // JSON for the screen's event table; comp is the equipment's tag folder, which names its popup
   timeline:JSON.stringify(r.timeline.slice(0,100).map(e=>({t:e.t,text:e.text,comp:e.id.replace('-','_')})))}})}

/* ---------- check: every fault in the stand-in PLC gets a report naming its cause ---------- */
if(process.argv.includes('--check')){
 const {DEMO,ALARMS:PLC,SIMS}=await import('../plc/src/demo.mjs'),{load}=await import('../plc/src/interp.mjs');
 const base=load(DEMO);for(let i=0;i<1200;i++)base.scan();
 const run=(setup,seconds)=>{const m=load(DEMO,{saved:base.s}),prev={},ev=[];let ms=ORIGIN;
  const sec=n=>{for(let i=0;i<n*10;i++){m.scan();ms+=100;for(const[name,v]of[...PLC.map(a=>[a.id,!!m.s[a.tag].Active]),...STATES.map(x=>[x.name,isOn(x,x.tag.split('.').reduce((o,k)=>o[k],m.s),prev[x.name])])])if(v!==!!prev[name]){prev[name]=v;ev.push({ms,name,on:v})}}};
  setup(m.s,sec);sec(seconds);return sim.diagnose(records(ev))};
 const loss=(s,sec)=>{s.Sim_UA_Loss=1;sec(3);s.Sim_UB_Loss=1};
 for(const f of SIMS.filter(f=>!f.slow)){const want=MAP[f.expect];
  const d=run((s,sec)=>{if(f.after){s[f.after]=1;sec(60);s[f.name]=1}else if(f.late){loss(s,sec);sec(30);s[f.name]=1}else{s[f.name]=1;if(f.outage){sec(3);loss(s,sec)}}},f.outage?60:30);
  const causes=d.groups.flatMap(g=>g.causes).map(r=>r.id+'|'+r.kind);
  assert.deepEqual(d.unknown.filter(r=>r.kind==='transfer_failed'||r.kind==='interlock'),[],f.name+': changeover alarm not explained');
  assert.ok(causes.includes(want.id+'|'+want.kind),`${f.name}: report causes are ${causes}`);
  if(!f.outage&&!f.after)assert.equal(causes[0],want.id+'|'+want.kind,`${f.name}: first cause is ${causes[0]}`)}
// clogging hall filters: their own alarm is a cause, and the hot hall is explained. In the plant model the filter alarm
 // comes first (about 18 of 19.5 min); the PLC's simpler model overheats at about 7 min, so there the fully open valve explains it
 {const d=run(s=>{s.Sim_HALL_Filters=1},1500),kinds=d.groups.flatMap(g=>g.causes.map(r=>r.kind)),hot=d.groups.find(g=>g.effects.some(r=>r.kind==='hall_hot'));
  assert.ok(kinds.includes('filters_dirty')&&['filters_dirty','cooling_maxed'].includes(hot?.causes[0].kind),'filters: '+JSON.stringify(d.groups.map(g=>[g.causes.map(r=>r.kind+'@'+r.t),g.effects.map(r=>r.kind+'@'+r.t)])));
  assert.deepEqual(d.unknown.map(r=>r.id+' '+r.kind),[],'filters')}
 // a fully open valve with nothing else is not stored as an incident
 assert.deepEqual(rows([{ms:ORIGIN,name:'HALL_ValveOpen',on:true}]),[],'fully open valve alone');
 // a failed data hall unit is named as the reason the hall overheats
 for(const id of['CDU','CAHU','FWU']){const d=run(s=>{s['Sim_'+id+'_Fail']=1},600),g=d.groups.find(g=>g.causes.some(r=>r.id===id));
  assert.ok(g?.effects.some(r=>r.kind==='hall_critical'),id+': hall temperature not traced to it');assert.deepEqual(d.unknown,[],id)}
 // an overheated room is traced to its own unit, to the rooftop unit that feeds its VAV box, or to the lost chilled water
 for(const[faults,room,want]of[[['AHU_Fail'],'AHU','AHU|machine_fail'],[['FCU_Leak'],'FCU','FCU|unit_water'],[['RTU_C1_Fail','RTU_C2_Fail'],'VAV','RTU|compressor_fail'],[['CRAC_WaterStuck'],'CRAC','CRAC|air_valve'],[['TXM_SWBM_Trip'],'AHU','TXM-SWBM|breaker_trip'],[['CHWP_Fail'],'FCU','CHWP|machine_fail']]){
  const d=run(s=>{for(const f of faults)s['Sim_'+f]=1},900),g=d.groups.find(g=>g.effects.some(r=>r.id===room&&r.kind==='zone_hot'));
  assert.ok(g?.causes.some(r=>r.id+'|'+r.kind===want),`${faults}: ${room} hot follows ${g?.causes.map(r=>r.id+'|'+r.kind)}`);assert.deepEqual(d.unknown.map(r=>r.id+' '+r.kind),[],faults+'')}
 // a leak with a failed make-up pump: both are named, and the stopped pumps and hot hall follow from them
 {const d=run((s,sec)=>{s.Sim_Leak=1;sec(60);s.Sim_MUW_Fail=1},600),g=d.groups.find(g=>g.causes.some(r=>r.id==='MUW'));
  assert.ok(g?.causes.some(r=>r.kind==='leak')&&['pressure_low','stopped','hall_hot'].every(k=>g.effects.some(r=>r.kind===k)),'water loop chain not traced');assert.deepEqual(d.unknown,[],'water loop')}
 // scoring set, case 2: the same, then both cleared and reset. The refill and the chiller restart follow from the leak
 {const d=run((s,sec)=>{s.Sim_Leak=1;sec(60);s.Sim_MUW_Fail=1;sec(300);s.Sim_Leak=s.Sim_MUW_Fail=0;sec(1);s.Op_Reset=1},400);
  assert.deepEqual(d.unknown.map(r=>r.id+' '+r.kind),[],'water loop recovery')}
 // case 3: a chiller fails during a cooling link loss. The pump speed alarm comes from the frozen link, not the drive
 {const d=run((s,sec)=>{s.Sim_COMM_Cooling=1;sec(20);s.Sim_CH_Fail=1;sec(70);s.Sim_COMM_Cooling=0},120),causes=d.groups.flatMap(g=>g.causes).map(r=>r.id+'|'+r.kind);
  assert.ok(causes.includes('CH|machine_fail')&&!causes.includes('SECP|speed_fail')&&!causes.includes('HALL|valve_fail'),'link loss: causes are '+causes)}
 // case 5: a drive sticks during a utility loss. The hot hall is the drive's, not the outage's
 {const d=run((s,sec)=>{loss(s,sec);sec(37);s.Sim_SECP_SpeedStuck=1;sec(260);s.Sim_UA_Loss=s.Sim_UB_Loss=0},150),
   g=d.groups.find(g=>g.effects.some(r=>r.kind==='hall_hot'));
  assert.deepEqual(g?.causes.map(r=>r.kind),['speed_fail'],'drive in outage: hot hall follows '+g?.causes.map(r=>r.id+'|'+r.kind))}
 // a stuck pump drive is named as the reason the hall overheats, although every pump still runs
 {const d=run(s=>{s.Sim_SECP_SpeedStuck=1},600);assert.ok(d.groups[0].causes[0].kind==='speed_fail'&&d.groups[0].effects.some(r=>r.kind==='hall_critical'),'stuck drive');assert.deepEqual(d.unknown,[],'stuck drive')}
 // a stuck coil valve likewise, with the pumps holding their pressure
 {const d=run(s=>{s.Sim_HALL_ValveStuck=1},600);assert.ok(d.groups[0].causes[0].kind==='valve_fail'&&d.groups[0].effects.some(r=>r.kind==='hall_hot'),'stuck valve');assert.deepEqual(d.unknown,[],'stuck valve')}
 // seen on the emulator: sensor A fails and recovers, then sensor B reads high. The hot alarm belongs to the second, not the first
 {const ev=(s,name,on=true)=>({ms:ORIGIN+s*1000,name,on}),d=sim.diagnose(records([ev(0,'HALL_TempA_Sensor'),ev(13,'HALL_TempA_Sensor',false),ev(30,'HALL_TempHigh'),ev(30.001,'HALL_TempDiff')]));
  assert.equal(d.groups.length,2,'two sensor problems are two causes');assert.deepEqual(d.unknown,[]);
  assert.match(d.groups.find(g=>g.effects.length).causes.map(c=>c.note).join(),/^Data hall sensors disagree$/,'the hot alarm follows the sensor that is wrong now');
  // one sensor alarm ending must not end the other
  assert.equal(rows([ev(0,'HALL_TempA_Sensor'),ev(5,'HALL_TempDiff'),ev(10,'HALL_TempDiff',false)])[0].state,'Active')}
 // the stored effects sit under their own cause: the hot hall under the stuck drive, not the outage (scoring set, case 5)
 {const ev=(s,name,on=true)=>({ms:ORIGIN+s*1000,name,on}),f=rows([ev(0,'UA_Lost'),ev(3,'UB_Lost'),ev(4,'BATT_OnBattery'),ev(40,'SECP_SpeedFail'),ev(400,'HALL_TempHigh')])[0].followed;
  assert.match(f,/^Secondary pumps[^\n]*\n  \S+  Data hall[^\n]*27/m,'followed not grouped by cause:\n'+f)}
 // priority 1 cause alarms make an incident critical; lower priorities and symptoms do not
 {const ev=(t,name,on=true)=>({ms:ORIGIN+t*1000,name,on}),crit=l=>rows(l)[0].critical;
  assert.equal(crit([ev(0,'UA_Lost')]),true,'utility lost is critical');
  assert.equal(crit([ev(0,'COMM_Cooling_Lost')]),false,'a priority 2 cause is not critical');
  assert.equal(crit([ev(0,'UA_Lost'),ev(5,'UA_Lost',false)]),true,'an ended critical incident keeps the flag');
  assert.equal(crit([ev(0,'RMUI_TXI_Trip')]),false,'a priority 1 symptom is not critical')}
 // the issue waits for the agent, then opens without it after FALLBACK_MIN minutes
 {const id=ORIGIN,min=m=>id+m*60e3;
  assert.equal(waitingForAgent(id,undefined,min(1)),true,'no analysis yet: wait');
  assert.equal(waitingForAgent(id,{status:'running'},min(5)),true,'analysis running: wait');
  assert.equal(waitingForAgent(id,{status:'done'},min(1)),false,'analysis done: send');
  assert.equal(waitingForAgent(id,{status:'failed'},min(1)),false,'analysis failed: send');
  assert.equal(waitingForAgent(id,undefined,min(FALLBACK_MIN+1)),false,'agent never ran: send without it');
  assert.equal(waitingForAgent(id,{status:'running'},min(FALLBACK_MIN+1)),false,'agent stuck: send without it');
  assert.match(fixText([{action:'Reset the alarm',tag:'PLC/X/Op_Reset',value:true,expected:'Alarm clears',status:'proposed'}]),/Reset the alarm[\s\S]*Op_Reset = true[\s\S]*cannot be approved from GitHub/);
  assert.equal(fixText([]),'The agent proposed no fix.')}
 // two faults far apart are stored as two incidents
 const two=[{ms:ORIGIN,name:'CHWP_FailRun',on:true},{ms:ORIGIN+5000,name:'CHWP_FailRun',on:false},{ms:ORIGIN+300000,name:'LDS_Leak',on:true}],stored=rows(two);
 // a fully open valve covered by another cause does not lower the confidence
 {const ev=(t,name,on=true)=>({ms:ORIGIN+t*1000,name,on});assert.match(rows([ev(0,'HALL_ValveOpen'),ev(5,'CDU_FailRun'),ev(60,'HALL_TempHigh')])[0].confidence,/^HIGH/,'open valve under another cause');
  assert.match(rows([ev(0,'HALL_ValveOpen'),ev(60,'HALL_TempHigh')])[0].confidence,/full output/,'open valve alone');
  assert.match(rows([ev(0,'HALL_ValveOpen'),ev(300,'HALL_TempHigh')])[0].followed,/falls short \(since 08:00:00\)/,'when the valve opened fully');
  // the plant model's order: the filters' alarm, then a hot hall with the valve fully open. The filters are the cause, at high confidence
  {const r=rows([ev(0,'HALL_ValveOpen'),ev(60,'HALL_FiltersDirty'),ev(90,'HALL_TempHigh')])[0];assert.match(r.headline,/filters/,'filters first: '+r.headline);assert.match(r.confidence,/^HIGH/,'filters first: '+r.confidence)}}
 assert.deepEqual(stored.map(x=>x.state),['Ended','Active']);assert.match(stored[1].headline,/leak/i);assert.match(stored[1].confidence,/^HIGH/);
 // seen on the emulator: "changeover failed" stored just over one alarm on-delay before the trip that caused it
 const late=sim.diagnose(records([{ms:ORIGIN,name:'SWBM_Transfer',on:true},{ms:ORIGIN+501,name:'TXM_SWBM_Trip',on:true}]));
 assert.deepEqual(late.unknown,[],'changeover stored before its trip');
 // the utility test run on the emulator: both supplies lost, then returned
 const d=run((s,sec)=>{loss(s,sec);sec(180);s.Sim_UA_Loss=s.Sim_UB_Loss=0},120);
 assert.deepEqual(d.groups.flatMap(g=>g.causes).map(r=>r.id+'|'+r.kind),['UA|supply_lost','UB|supply_lost']);
 assert.deepEqual(d.unknown.map(r=>r.id+' '+r.kind),[],'utility test: effects with no cause found');
 console.log(`ok: ${Object.keys(MAP).length-STATES.length} PLC alarms mapped, ${SIMS.filter(f=>!f.slow).length} faults get a report naming their cause, ${SIMS.filter(f=>f.slow).length} slow fault traced to its own alarm`);
 process.exit(0)}

/* ---------- the database ---------- */
// inside the compose service PGHOST is set; on this computer psql runs inside the db container
function psql(input){
 const args=['-q','-At','-F','\t','-v','ON_ERROR_STOP=1'];
 return process.env.PGHOST?execFileSync('psql',args,{input,encoding:'utf8',maxBuffer:1<<26})
  :execFileSync('docker',['compose','exec','-T','db','psql','-U','ignition','-d','ignition',...args],{input,cwd:new URL('.',import.meta.url),encoding:'utf8',maxBuffer:1<<26})}
// changeovers and generator starts, from the history tables (one per month); only real changes are kept
function states(hours){
 const since=Date.now()-Number(hours)*3600e3,tables=psql(`select pname from sqlth_partitions where end_time>${Math.round(since)};`).trim().split('\n').filter(t=>/^\w+$/.test(t));
 if(!tables.length)return[];
 const last={};
 return psql(tables.map(t=>`select d.t_stamp,t.tagpath,coalesce(d.floatvalue,d.intvalue) from ${t} d join sqlth_te t on t.id=d.tagid where d.dataintegrity=192 and t.tagpath in (${STATES.map(s=>`'${s.path}'`)}) and (d.t_stamp>${Math.round(since)}
  or d.t_stamp=(select max(x.t_stamp) from ${t} x where x.tagid=d.tagid and x.dataintegrity=192 and x.t_stamp<=${Math.round(since)}))`).join(' union all ')+' order by 1;')
  .trim().split('\n').filter(Boolean).flatMap(l=>{const[ms,path,v]=l.split('\t'),st=STATES.find(s=>s.path===path),name=st.name,on=isOn(st,v,last[name]);
   if(+ms<=since){last[name]=on;return on?[{ms:+ms,name,on}]:[]}   // the state at the window's start
   // ponytail: the state at the start is looked up only in partitions overlapping the window; one set in an earlier month is missed
   if(on===!!last[name])return[];last[name]=on;return[{ms:+ms,name,on}]})}
const journal=hours=>[...states(hours),...alarms(hours)].sort((a,b)=>a.ms-b.ms);
const alarms=hours=>psql(`select (extract(epoch from eventtime)*1000)::bigint, eventtype, source from alarm_events where eventtype in (0,1) and eventtime > now() - interval '${Number(hours)} hours' order by eventtime, id;`)
 .trim().split('\n').filter(Boolean).map(l=>{const[ms,type,source]=l.split('\t');return{ms:+ms,on:type==='0',name:source.split('/alm:')[1]?.split(':')[0]}}).filter(e=>e.name);

// the log of each fix is its row: proposed, approved or rejected (by whom, when), written, and the result. EXPIRE_MIN in fixes.mjs is the 5 minutes
const FIX_CHECK=`update rca_fixes set status='expired',done_at=now(),result='Expired: not approved within 5 minutes. Nothing written.' where status='proposed' and proposed_at<now()-interval '5 minutes';
update rca_fixes set status='unknown',done_at=now(),result='Approved, but no write result was recorded: check on site. Not retried.' where status='approved' and decided_at<now()-interval '2 minutes';
update rca_fixes f set status=case when l.bad then 'not cleared' else 'cleared' end,done_at=now(),
 result=f.result||case when l.bad then ' Alarm still active, or raised again, within 2 minutes of the write. Not retried: check on site.' else ' The alarm cleared.' end
 from rca_fixes g cross join lateral (select coalesce((select eventtype=0 from alarm_events where eventtype in (0,1) and split_part(split_part(source,'/alm:',2),':',1)=g.clears
  order by eventtime desc,id desc limit 1),false)
  or exists(select 1 from alarm_events where eventtype=0 and split_part(split_part(source,'/alm:',2),':',1)=g.clears and eventtime>g.decided_at at time zone 'utc') as bad) l
 where f.id=g.id and g.status='applied' and g.decided_at<now()-interval '2 minutes';`;

// the login the agent's tools use (mcp.mjs): it reads everything here and can only add a proposal, never its status or
// approver. It has no password, so it works only from inside the database container
const AGENT_ROLE=`do $$ begin if not exists (select 1 from pg_roles where rolname='agent') then create role agent login; end if; end $$;
grant select on all tables in schema public to agent;
alter default privileges in schema public grant select on tables to agent;
grant insert (report_id,tag,value,action,clears,expected,cause_alarm,cause,evidence,confidence,undo) on rca_fixes to agent;
grant usage on sequence rca_fixes_id_seq to agent;`;

// critical incidents -> GitHub issues (github.mjs, .github/workflows/critical-incident.yml). Off unless GITHUB_ISSUES=on.
// rca_issues holds one row per incident already sent, so the 5 s rewrite of every report never sends one twice.
// Row 0 marks that the incidents already stored when this was switched on were skipped, not sent.
// The issue waits for the agent (analyse-watch.mjs, rca_analysis), so it carries the analysis and the proposed fix.
// The agent runs on the host and can fail or be off, so after FALLBACK_MIN minutes the issue opens without it.
const GH={repo:process.env.GITHUB_REPO,token:process.env.GITHUB_TOKEN};
// same table as analyse-watch.mjs; the agent's login must not read it (it would read its own earlier answers)
const ANALYSIS_TABLE=`create table if not exists rca_analysis(report_id bigint primary key, status text, started timestamptz default now(), finished timestamptz, text text);
do $$ begin if exists (select 1 from pg_roles where rolname='agent') then revoke all on rca_analysis from agent; end if; end $$;`;
async function notify(list){
 const sent=new Map(psql('select report_id,ended_sent from rca_issues;').trim().split('\n').filter(Boolean).map(l=>{const[id,ended]=l.split('\t');return[+id,ended==='t']}));
 const critical=list.filter(r=>r.critical);
 if(!sent.has(0)){
  psql(`begin;insert into rca_issues(report_id,ended_sent) values(0,true)${critical.map(r=>`,(${+r.id},${r.state==='Ended'})`).join('')};commit;`);return}
 const extra=critical.length?JSON.parse(psql(`select json_build_object('analysis',(select coalesce(json_agg(json_build_object('id',report_id,'status',status,'text',text)),'[]') from rca_analysis),'fixes',(select coalesce(json_agg(json_build_object('id',report_id,'tag',tag,'value',value,'action',action,'expected',expected,'status',status)),'[]') from rca_fixes));`).trim()):{analysis:[],fixes:[]};
 for(const r of critical){
  if(!sent.has(r.id)){
   const a=extra.analysis.find(x=>x.id===r.id);
   if(waitingForAgent(r.id,a,Date.now()))continue;
   const row={...r,analysis:a?.status==='done'?a.text:a?'The AI analysis failed or did not finish, so only the rule-based report above is available.':'No AI analysis was available when this issue was opened (the agent may not be running).',
    fixes:fixText(extra.fixes.filter(f=>f.id===r.id))};
   if(await dispatch('critical-incident',row,GH))psql(`insert into rca_issues(report_id,sent_at) values(${+r.id},now()) on conflict do nothing;`)}
  else if(r.state==='Ended'&&!sent.get(r.id)&&await dispatch('incident-ended',r,GH))psql(`update rca_issues set ended_sent=true where report_id=${+r.id};`)}}

if(process.argv.includes('--watch')){
 const save=list=>{const json=JSON.stringify(list);assert.ok(!json.includes('$rca$'));
  psql(`begin;delete from rca_reports;insert into rca_reports select * from json_populate_recordset(null::rca_reports,$rca$${json}$rca$::json);delete from rca_status;insert into rca_status values(now());commit;`)};
 const GH_ON=process.env.GITHUB_ISSUES==='on'&&!!GH.repo&&!!GH.token;
 if(process.env.GITHUB_ISSUES==='on'&&!GH_ON)console.error('GITHUB_ISSUES is on, but GITHUB_REPO or GITHUB_TOKEN is missing: no issues will be opened.');
 let last='',granted=false;
 for(;;){
  try{psql(`set client_min_messages=warning;create table if not exists rca_reports(id bigint primary key,started text,state text,headline text,confidence text,data_window text,summary text,advice text,followed text,timeline text);create table if not exists rca_status(checked timestamptz);create table if not exists rca_feedback(report_id bigint,at timestamptz default now(),username text,verdict text,note text,headline text);create table if not exists rca_fixes(id serial primary key,report_id bigint,proposed_at timestamptz default now(),tag text,value boolean,action text,clears text,expected text,cause_alarm text,cause text,evidence text,confidence text,undo text,status text default 'proposed',decided_by text,decided_at timestamptz,done_at timestamptz,result text);`);
   if(!granted){psql(AGENT_ROLE);granted=true}
   psql(FIX_CHECK);
   const list=rows(journal(168));
   save(list);
   if(GH_ON){psql('create table if not exists rca_issues(report_id bigint primary key,sent_at timestamptz,ended_sent boolean default false);'+ANALYSIS_TABLE);await notify(list)}
   last=''}   // ponytail: rewrites the last 7 days each time; an id is the start time, so feedback stays attached
  catch(e){const why=String(e.stderr||e.message).trim();if(why!==last)console.error(last=why)}
  await new Promise(r=>setTimeout(r,5000))}}

/* ---------- report in the terminal ---------- */
const hours=+(process.argv[process.argv.indexOf('--hours')+1]||8)||8;
let events;
try{events=journal(hours)}
catch(e){console.error('Cannot read the alarm journal. Is the test setup running? (docker compose up -d in ignition/)\n'+(e.stderr||e.message));process.exit(1)}
const r=sim.report(records(events));
if(!r){console.log(`No PLC alarms stored in the last ${hours} hours.`);process.exit(0)}
const out=[`INCIDENT REPORT (times UTC, from the alarm journal)`,'',...r.plain.map(p=>'  '+p),''];
for(const g of r.groups){out.push(`${g.t}  ${g.title}${g.active?'  [still active]':''}`);
 for(const c of g.causes.filter((c,i)=>g.causes.findIndex(x=>x.cause===c.cause)===i))out.push(`    Cause: ${c.cause}`,`    Check: ${c.check}`,`    Fix:   ${c.fix.join(' ')}`,`    Prevent: ${c.prevent.join(' ')}`);
 if(g.effects.length)out.push('    What followed:',...g.effects.map(e=>`      ${e.t}  ${e.text}`));out.push('')}
if(r.unknown.length)out.push('Cause not identified for:',...r.unknown.map(e=>`  ${e.t}  ${e.text}`),'');
out.push('Timeline:',...r.timeline.map(e=>`  ${e.t}  ${e.text}`));
console.log(out.join('\n'));
