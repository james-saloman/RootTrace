// Incident report from the alarm journal: reads the stored PLC alarms and runs the simulator's diagnosis rules on them.
//   node ignition/report.mjs            report on the latest incident in the database (the test setup must be running)
//   node ignition/report.mjs --hours 24 look further back (default 8)
//   node ignition/report.mjs --check    no database: run every fault in the stand-in PLC and check the report names its cause
// Read only: it never writes to the controller or the database.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

/* ---------- the diagnosis rules, loaded from the simulator (the same way its self-check does) ---------- */
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
new Function(read('../sim/data/componentKnowledge.js'))();
const html=read('../sim/index.html');
const sim=new Function('tokHex','getToken','toast','refresh',html.slice(html.indexOf('const TOPOLOGY=(()=>{'),html.indexOf('3. 3D SCENE BUILDER')).replace(/\/\* =+\s*$/,'')+
 ';return{NODE,EDGE,CAUSES,diagnose,report}')(()=>0,()=>'',()=>{},()=>{});
const K=globalThis.KNOWLEDGE;

/* ---------- PLC alarm -> {id, kind} in the simulator's terms ---------- */
const ALARMS=read('../plc/out/alarms.csv').trim().split('\n').slice(1).map(l=>{const[code,tag,component,cls]=l.split(',');return{code:+code,id:tag.slice(3,-7),component,cls,desc:l.split(',').slice(5).join(',')}});
const RULES=[
 [/^COMM_Cooling_Lost$/,'comm_lost',()=>'CHM'],[/^COMM_Power_Lost$/,'comm_lost',()=>'CTRL'],[/^COMM_UPS_Lost$/,'comm_lost',()=>'BATT'],
 [/^U[AB]_Lost$/,'supply_lost'],[/^RMU._TX._Trip$/,'overtemp_trip'],[/_Trip$/,'breaker_trip'],[/_SWB._Fail$|^RMU._TX._Fail$|^UPS\w+_Fail$|^SWBM_CH_Fail$/,'breaker_fail'],
 [/_Overload$/,'overload',a=>a.component.startsWith('TX')?a.component:null],[/^LDS_Leak$/,'leak'],
 [/^GEN._(EStop|Inhibit)$/,'gen_inhibit'],[/^GEN._FailStart$/,'gen_fail_start'],[/^GEN._FailRun$/,'gen_fail_run'],[/^GEN._LowFuel$/,'low_fuel'],
 [/^(CHWP|CH|SECP|CDU|CAHU|FWU|AHU)_(Fault|FailStart|FailRun)$/,'machine_fail'],[/^HALL_RhHigh$/,'humidity_high'],[/_Sensor$|^HALL_TempDiff$/,'sensor_bad'],
 [/_WindingHigh$/,'winding_high'],[/^SWB._Dead$/,'no_voltage'],[/_OnBattery$/,'on_battery'],[/^(BATT|UPSM|UPSS)_Low$/,'battery_low'],
 [/_Stopped$/,'stopped'],[/^TES_Discharging$/,'tes_discharge'],[/^TES_Empty$/,'tes_empty'],[/^HALL_TempHigh$/,'hall_hot'],[/^HALL_TempCrit$/,'hall_critical']];
// alarms the rules have no meaning for yet: they are listed, never silently dropped
const UNUSED=new Set(['SWBI_Transfer','SWBM_Transfer','SWBB_Transfer','SWBI_Interlock','SWBM_Interlock','SWBB_Interlock']);
const MAP=Object.fromEntries(ALARMS.filter(a=>!UNUSED.has(a.id)).map(a=>{const r=RULES.find(([re,k,f])=>re.test(a.id)&&(f?f(a):true));
 assert.ok(r,'no rule for PLC alarm '+a.id);return[a.id,{id:(r[2]?r[2](a):null)??a.component,kind:r[1]}]}));
// causes are keyed by component and kind, so two causes sharing both would show as one (same component is fine)
for(const k of ['comm_lost'])assert.equal(new Set(Object.values(MAP).filter(m=>m.kind===k).map(m=>m.id)).size,Object.values(MAP).filter(m=>m.kind===k).length,k+': two alarms share a component');
for(const[name,m]of Object.entries(MAP)){assert.ok(sim.NODE[m.id]||sim.EDGE[m.id],`${name}: ${m.id} is not in the simulator`);assert.ok(K.events[m.kind],`${name}: no text for ${m.kind}`);
 assert.equal(sim.CAUSES.has(m.kind),ALARMS.find(a=>a.id===name).cls==='cause',`${name}: PLC class and rule kind disagree`)}

// alarms -> records. Times: t is seconds since the simulator's clock origin, so its clock shows the real UTC time of day.
// ponytail: incidents spanning midnight UTC show wrapped times; give report() a real clock when that matters
// kinds whose label is too general on its own, so the PLC's own wording is added
const VAGUE=new Set(['comm_lost','sensor_bad','gen_inhibit','machine_fail','breaker_fail']);
const ORIGIN=Date.UTC(2026,0,1,8),EARLY=.5;   // s: alarms stored this close together can arrive in any order
function records(events){   // events: [{ms, name, on}] in stored order
 const out=[];
 for(const e of events){const m=MAP[e.name];if(!m)continue;
  const a=ALARMS.find(a=>a.id===e.name);out.push({t:(e.ms-ORIGIN)/1000,id:m.id,kind:m.kind,on:e.on,note:VAGUE.has(m.kind)?a.desc:undefined,cause:sim.CAUSES.has(m.kind)})}
 // a cause raised within EARLY s of its effects is put first: the journal cannot order them closer than that
 return out.map((r,i)=>[r.t-(r.cause&&r.on?EARLY:0),i,r]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(([,,r])=>{delete r.cause;return r})}

/* ---------- check: every fault in the stand-in PLC gets a report naming its cause ---------- */
if(process.argv.includes('--check')){
 const {DEMO,ALARMS:PLC,SIMS}=await import('../plc/src/demo.mjs'),{load}=await import('../plc/src/interp.mjs');
 const base=load(DEMO);for(let i=0;i<1200;i++)base.scan();
 const run=(setup,seconds)=>{const m=load(DEMO,{saved:base.s}),prev={},ev=[];let ms=ORIGIN;
  const sec=n=>{for(let i=0;i<n*10;i++){m.scan();ms+=100;for(const a of PLC){const v=!!m.s[a.tag].Active;if(v!==!!prev[a.id]){prev[a.id]=v;ev.push({ms,name:a.id,on:v})}}}};
  setup(m.s,sec);sec(seconds);return sim.diagnose(records(ev))};
 const loss=(s,sec)=>{s.Sim_UA_Loss=1;sec(3);s.Sim_UB_Loss=1};
 for(const f of SIMS){const want=MAP[f.expect];
  const d=run((s,sec)=>{if(f.late){loss(s,sec);sec(30);s[f.name]=1}else{s[f.name]=1;if(f.outage){sec(3);loss(s,sec)}}},f.outage?60:30);
  const causes=d.groups.flatMap(g=>g.causes).map(r=>r.id+'|'+r.kind);
  assert.ok(causes.includes(want.id+'|'+want.kind),`${f.name}: report causes are ${causes}`);
  if(!f.outage)assert.equal(causes[0],want.id+'|'+want.kind,`${f.name}: first cause is ${causes[0]}`)}
// a failed data hall unit is named as the reason the hall overheats
 for(const id of['CDU','CAHU','FWU']){const d=run(s=>{s['Sim_'+id+'_Fail']=1},600),g=d.groups.find(g=>g.causes.some(r=>r.id===id));
  assert.ok(g?.effects.some(r=>r.kind==='hall_critical'),id+': hall temperature not traced to it');assert.deepEqual(d.unknown,[],id)}
 // the utility test run on the emulator: both supplies lost, then returned
 const d=run((s,sec)=>{loss(s,sec);sec(180);s.Sim_UA_Loss=s.Sim_UB_Loss=0},120);
 assert.deepEqual(d.groups.flatMap(g=>g.causes).map(r=>r.id+'|'+r.kind),['UA|supply_lost','UB|supply_lost']);
 console.log('utility test, effects with no cause found:',d.unknown.map(r=>r.id+' '+r.kind).join(', ')||'none');
 console.log(`ok: ${Object.keys(MAP).length} PLC alarms mapped (${UNUSED.size} not used), ${SIMS.length} faults get a report naming their cause`);
 process.exit(0)}

/* ---------- report from the database ---------- */
const hours=+(process.argv[process.argv.indexOf('--hours')+1]||8)||8;
const sql=`select (extract(epoch from eventtime)*1000)::bigint, eventtype, source from alarm_events where eventtype in (0,1) and eventtime > now() - interval '${hours} hours' order by eventtime, id`;
let rows;
try{rows=execFileSync('docker',['compose','exec','-T','db','psql','-U','ignition','-d','ignition','-At','-F','\t','-c',sql],{cwd:new URL('.',import.meta.url),encoding:'utf8'})}
catch(e){console.error('Cannot read the alarm journal. Is the test setup running? (docker compose up -d in ignition/)\n'+(e.stderr||e.message));process.exit(1)}
const events=rows.trim().split('\n').filter(Boolean).map(l=>{const[ms,type,source]=l.split('\t');return{ms:+ms,on:type==='0',name:source.split('/alm:')[1]?.split(':')[0]}}).filter(e=>e.name);
const skipped=[...new Set(events.filter(e=>!MAP[e.name]).map(e=>e.name))];
const r=sim.report(records(events));
if(!r){console.log(`No PLC alarms stored in the last ${hours} hours.`);process.exit(0)}
const out=[`INCIDENT REPORT (times UTC, from the alarm journal)`,'',...r.plain.map(p=>'  '+p),''];
for(const g of r.groups){out.push(`${g.t}  ${g.title}${g.active?'  [still active]':''}`);
 for(const c of g.causes.filter((c,i)=>g.causes.findIndex(x=>x.cause===c.cause)===i))out.push(`    Cause: ${c.cause}`,`    Check: ${c.check}`,`    Fix:   ${c.fix.join(' ')}`,`    Prevent: ${c.prevent.join(' ')}`);
 if(g.effects.length)out.push('    What followed:',...g.effects.map(e=>`      ${e.t}  ${e.text}`));out.push('')}
if(r.unknown.length)out.push('Cause not identified for:',...r.unknown.map(e=>`  ${e.t}  ${e.text}`),'');
if(skipped.length)out.push('Alarms the rules do not use yet: '+skipped.join(', '),'');
out.push('Timeline:',...r.timeline.map(e=>`  ${e.t}  ${e.text}`));
console.log(out.join('\n'));
