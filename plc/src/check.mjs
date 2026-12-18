// Check of the PLC sources:  node plc/src/check.mjs
// 1) names, types, members and rung syntax; 2) a small stand-in interpreter runs every fault. It is NOT a Logix compiler.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {PROJECTS,TAGS_CSV} from './build.mjs';
import {DEMO,ALARMS,SIMS,AOIS} from './demo.mjs';
import {load as interp,noComments,ST_WORDS} from './interp.mjs';

const legal=n=>/^[A-Za-z_]\w{0,39}$/.test(n)&&!n.includes('__')&&!n.endsWith('_');
const OPS=new Set('XIC XIO OTE OTL OTU TON RES ONS GRT GEQ LES LEQ EQU NEQ MOV ADD SUB ABS COP CLR GSV JSR'.split(' '));
// Logix compare, math and move instructions take numbers only: a BOOL needs XIC, OTE, OTL or OTU
const NUMERIC=new Set('GRT GEQ LES LEQ EQU NEQ MOV ADD SUB ABS COP CLR'.split(' '));
const BITS=new Set('XIC XIO OTE OTL OTU ONS'.split(' '));
const TIMER={PRE:'DINT',ACC:'DINT',EN:'BOOL',TT:'BOOL',DN:'BOOL'};
const aoiOf=Object.fromEntries(AOIS.map(a=>[a.name,a]));

/* ---------- static checks ---------- */
for(const p of PROJECTS){
 const global=Object.fromEntries(p.tags.map(t=>[t.name,t.type]));
 assert.equal(Object.keys(global).length,p.tags.length,p.name+': duplicate tag');
 assert.equal(new Set(p.tags.map(t=>t.name.toLowerCase())).size,p.tags.length,p.name+': names differ only by case');
 const udts=Object.fromEntries((p.types||[]).map(t=>[t.name,Object.fromEntries(t.members.map(m=>[m[0],m[1]]))]));
 for(const n of Object.keys(global))assert.ok(legal(n),'illegal name '+n);
 // outside a block only its parameters are visible, never its local tags
 const members=type=>type==='TIMER'?TIMER:udts[type]||(aoiOf[type]&&Object.fromEntries(aoiOf[type].params.map(x=>[x[0],x[1]])));
 const typeOf=(path,scope,where)=>{const [,head,rest]=path.match(/^(\w+)(.*)$/)||assert.fail(where+': bad operand '+path);
  let type=scope[head];assert.ok(type,`${where}: undeclared tag ${head}`);
  for(const [,idx,mem] of rest.matchAll(/\[(\w+)\]|\.(\w+)/g)){if(idx){if(!/^\d+$/.test(idx))assert.equal(scope[idx],'DINT',where+': index '+idx)}else{type=members(type)?.[mem];assert.ok(type,`${where}: no member ${mem} in ${path}`)}}
  return type};
 const checkRungs=(rungs,scope,routines,where0)=>{for(const [,text] of rungs){const where=`${where0}: ${text}`;
  assert.ok(text.endsWith(';'),where+': no ;');
  for(const [a,b] of ['()','[]']){let d=0;for(const c of text){d+=(c===a)-(c===b);assert.ok(d>=0,where)}assert.equal(d,0,where+': unbalanced '+a+b)}
  assert.ok(!text.includes('Sim_'),where+': Ladder must not read fault injection');
  for(const [,op,args] of text.matchAll(/([A-Za-z_]\w*)\(([^()]*)\)/g)){const a=args.split(','),block=aoiOf[op];
   if(block){const req=block.params.filter(x=>x[4].req);assert.equal(a.length,req.length+1,where+': wrong number of operands for '+op);
    assert.equal(typeOf(a[0],scope,where),op,where+': instance type');
    req.forEach((x,i)=>assert.equal(typeOf(a[i+1],scope,where),x[1],`${where}: operand ${x[0]} must be ${x[1]}`));continue}
   assert.ok(OPS.has(op),where+': unexpected instruction '+op);
   if(op==='JSR'){assert.ok(routines.has(a[0]),where+': no routine '+a[0]);continue}
   if(op==='GSV'){typeOf(a[3],scope,where);continue}
   for(const arg of a)if(arg!=='?'&&arg!=='S:FS'&&!/^-?[\d.]+$/.test(arg)){const type=typeOf(arg,scope,where);
    assert.ok(!(NUMERIC.has(op)&&type==='BOOL'),`${where}: ${op} cannot use the BOOL ${arg}`);
    assert.ok(!(BITS.has(op)&&type!=='BOOL'&&arg!=='S:FS'),`${where}: ${op} needs a BOOL, not ${arg}`)}
   const target=['OTE','OTL','OTU','MOV','COP','CLR','ADD','SUB','ABS'].includes(op)&&(op==='MOV'||op==='COP'?a[1]:a.at(-1));
   const m=target&&target.match(/^(\w+)\.(\w+)$/),owner=m&&aoiOf[scope[m[1]]];
   if(owner)assert.equal(owner.params.find(x=>x[0]===m[2])?.[2],'in',where+': writes a block output from outside')}}};
 const checkSt=(st,scope,where)=>{for(const [n] of noComments(st).matchAll(/(?<![\w.])[A-Za-z_]\w*/g))assert.ok(ST_WORDS.has(n)||scope[n],`${where}: undeclared ${n}`);
  for(const line of noComments(st).split('\n'))assert.equal((line.match(/\(/g)||[]).length,(line.match(/\)/g)||[]).length,where+': brackets: '+line);
  const count=re=>(noComments(st).match(re)||[]).length;assert.equal(count(/\bIF\b/g),count(/\bEND_IF\b/g),where+': IF without END_IF')};
 for(const a of p.aois||[]){const scope=Object.fromEntries([...a.params,...a.locals].map(x=>[x[0],x[1]]));
  assert.ok(legal(a.name));for(const n of Object.keys(scope))assert.ok(legal(n),a.name+': illegal name '+n);
  if(a.rungs)checkRungs(a.rungs,scope,new Set(),a.name);else checkSt(a.st,scope,a.name)}
 for(const prog of p.programs){const routines=new Set(prog.routines.map(r=>r.name));assert.ok(routines.has(prog.main),prog.name+': no main routine');
  for(const r of prog.routines){assert.ok(legal(r.name));r.rungs?checkRungs(r.rungs,global,routines,r.name):checkSt(r.st,global,r.name)}}}

/* ---------- fault injection and lists ---------- */
for(const f of SIMS)assert.ok(ALARMS.some(a=>a.id===f.expect&&a.cls==='cause'),f.name+' has no cause alarm');
assert.ok(!TAGS_CSV.includes('Sim_'),'tags.csv shows a fault injection tag');
const outputs=DEMO.programs[1].routines.flatMap(r=>r.rungs).flatMap(([,t])=>[...t.matchAll(/OTE\((\w+)\)/g)].map(m=>m[1]));
assert.deepEqual(outputs.filter((x,i)=>outputs.indexOf(x)!==i),[],'a coil is written twice');

/* ---------- run the program in the stand-in interpreter ---------- */
const load=(p,saved)=>{const {s:g,scan}=interp(p,{saved});
 const sec=n=>{for(let i=0;i<n*10;i++){scan();
  for(const k of ['I','M','B'])assert.ok(!(g[`P_GEN${k}_SWB${k}_Pos`]>=3&&g[`P_TX${k}_SWB${k}_Pos`]>=3&&!Object.keys(g).some(t=>t.endsWith('_Stuck')&&g[t])),'utility and generator breakers closed together')}};
 return{s:g,sec}};

/* ---------- scenarios ---------- */
let settled;
const normal=()=>{if(!settled){const m=load(DEMO);m.sec(120);settled=m.s}return load(DEMO,settled)};
const active=s=>ALARMS.filter(a=>s[a.tag].Active).map(a=>a.id);
const logged=s=>s.SOE.slice(0,Math.min(100,s.SOE_Total)).map(e=>ALARMS[e.Code-1].id);
const first=s=>ALARMS[s.FO_Code-1]?.id;
const steps=s=>['I','M','B'].map(k=>s[`ATS_SWB${k}`].SeqStep).join(',');
const live=s=>['I','M','B'].map(k=>+!!s[`I_SWB${k}_VoltOk`]).join('');
const reset=(m,...clear)=>{for(const c of clear)m.s[c]=0;m.s.Op_Reset=1;m.sec(3)};
const recovered=(m,name)=>{assert.deepEqual(active(m.s),[],name+' did not recover: '+active(m.s));assert.equal(steps(m.s),'0,0,0',name);assert.equal(live(m.s),'111',name)};

let m=normal(),{s,sec}=m;
assert.deepEqual(active(s),[],'alarm in normal state');assert.equal(s.SOE_Total,0);assert.equal(steps(s),'0,0,0');assert.equal(live(s),'111');assert.ok(s.HALL_Temp<25);

// one utility lost, then both: battery bridges, generators take over, return after the supply is stable
s.Sim_UA_Loss=1;sec(5);assert.equal(first(s),'UA_Lost');assert.equal(steps(s),'0,0,0');
s.Sim_UB_Loss=1;sec(5);assert.equal(steps(s),'10,10,10');assert.equal(live(s),'111');assert.ok(s.AL_BATT_OnBattery.Active);
sec(15);assert.equal(steps(s),'40,40,40');assert.equal(live(s),'111');assert.ok(!s.I_BATT_OnBattery);
s.Sim_UA_Loss=s.Sim_UB_Loss=0;sec(20);assert.equal(steps(s),'40,40,40','waits for a stable supply');sec(20);assert.equal(steps(s),'0,0,0');
sec(40);assert.ok(!s.O_GENI_Start,'generator stops after cooldown');reset(m);sec(60);recovered(m,'utility');

// UPS output trip, then the bypass
m=normal();({s,sec}=m);s.Sim_UPSTXU_UPSOUT_Trip=1;sec(30);assert.equal(first(s),'UPSTXU_UPSOUT_Trip');assert.equal(live(s),'111');assert.equal(steps(s),'40,40,40');
s.Op_Bypass_Close=1;sec(45);assert.equal(steps(s),'0,0,0','bypass restores utility');
s.Sim_UPSTXU_UPSOUT_Trip=0;s.Op_Bypass_Close=0;sec(3);reset(m);sec(120);recovered(m,'bypass');

// overload: the trip is a result, not the first cause
m=normal();({s,sec}=m);s.Sim_Overload=1;sec(300);assert.equal(first(s),'TXI_Overload');assert.ok(logged(s).includes('RMUI_TXI_Trip'));assert.equal(s.ATS_SWBI.SeqStep,40);
s.Sim_Overload=0;sec(300);reset(m);sec(120);recovered(m,'overload');

// incomer trip: no transfer onto a faulted switchboard
m=normal();({s,sec}=m);s.Sim_TXM_SWBM_Trip=1;sec(30);assert.equal(s.ATS_SWBM.SeqStep,90);assert.equal(s.ATS_SWBM.BlockReason,3);assert.ok(!s.O_GENM_Start);
assert.ok(!s.AL_SECP_Stopped.Active,'secondary pumps ride through on UPS');sec(360);assert.ok(s.AL_TES_Empty.Active);sec(300);assert.ok(s.AL_HALL_TempCrit.Active);
reset(m,'Sim_TXM_SWBM_Trip');sec(1500);reset(m);sec(60);recovered(m,'incomer');

// generator failures during an outage
m=normal();({s,sec}=m);s.Sim_GENI_FailStart=1;s.Sim_UA_Loss=s.Sim_UB_Loss=1;sec(60);assert.ok(s.GEN_GENI.FailStart&&s.GEN_GENI.Tries===3);assert.equal(s.ATS_SWBI.BlockReason,5);assert.equal(s.ATS_SWBM.SeqStep,40);
assert.deepEqual(logged(s).filter(x=>x==='UA_Lost'||x==='GENI_FailStart'),['UA_Lost','GENI_FailStart']);
reset(m,'Sim_GENI_FailStart');sec(20);assert.equal(s.ATS_SWBI.SeqStep,40,'starts after repair and reset');
m=normal();({s,sec}=m);s.Sim_GENI_SWBI_Stuck=1;s.Sim_UA_Loss=s.Sim_UB_Loss=1;sec(30);assert.equal(s.ATS_SWBI.SeqStep,90);assert.equal(s.ATS_SWBI.BlockReason,4);
reset(m,'Sim_GENI_SWBI_Stuck','Sim_UA_Loss','Sim_UB_Loss');sec(120);reset(m);sec(60);recovered(m,'stuck breaker');

// pump failure and sensor and communication faults
m=normal();({s,sec}=m);s.Sim_CHWP_Fail=1;sec(30);assert.equal(first(s),'CHWP_FailRun');assert.ok(s.AL_TES_Discharging.Active&&!s.MTR_CH.Running);
reset(m,'Sim_CHWP_Fail');sec(900);reset(m);sec(60);recovered(m,'pump');
// after a changeover gap the pumps wait for the chiller's restart delay, then prove flow for it
m=normal();({s,sec}=m);s.Sim_UA_Loss=s.Sim_UB_Loss=1;sec(45);assert.ok(s.MTR_CH.Waiting&&!s.MTR_CHWP.Running,'pumps wait with the chiller');sec(60);assert.ok(s.MTR_CHWP.Running&&s.MTR_CH.Running,'both back on the generator');
// no usable chiller: the primary pumps stop, so the storage tank carries the data hall
for(const f of['Sim_CH_Fail','Sim_SWBM_CH_Trip']){m=normal();({s,sec}=m);s[f]=1;sec(60);assert.ok(!s.MTR_CHWP.Running&&!s.MTR_CHWP.Faulted&&s.AL_TES_Discharging.Active,f);
 reset(m,f);sec(900);reset(m);sec(60);assert.ok(s.MTR_CHWP.Running&&s.MTR_CH.Running,f+': both restart');recovered(m,f)}
m=normal();({s,sec}=m);s.Sim_TXI_WindSensor=1;sec(30);assert.ok(!s.O_RMUI_TXI_Trip,'a broken sensor must not trip');
// water loop: the make-up pump covers a leak; if it fails too, low pressure stops the pumps before they run dry
m=normal();({s,sec}=m);s.Sim_Leak=1;sec(100);assert.ok(s.AL_MUW_LongRun.Active&&s.CHW_PressPct>70&&!s.AL_CHW_PressLow.Active&&s.MTR_SECP.Running,'make-up covers the leak');
s.Sim_MUW_Fail=1;sec(300);assert.ok(s.AL_CHW_PressLow.Active&&!s.MTR_CHWP.Running&&!s.MTR_SECP.Running&&!s.MTR_SECP.Faulted,'low pressure stops the pumps');assert.ok(s.AL_HALL_TempHigh.Active);
s.Sim_Leak=s.Sim_MUW_Fail=0;reset(m);sec(900);reset(m);sec(60);recovered(m,'water loop');
m=normal();({s,sec}=m);s.Sim_HALL_SensorA=1;sec(30);assert.ok(s.HALL_Temp>18&&s.HALL_Temp<25);

// the coil valve holds the hall on its setpoint part open, the pumps hold the loop pressure at part speed; a stuck drive or valve is named
m=normal();({s,sec}=m);sec(1800);assert.ok(Math.abs(s.HALL_Temp-24)<0.3&&s.HALL_ValvePct>45&&s.HALL_ValvePct<80&&Math.abs(s.SECP_DpPct-100)<3&&s.SECP_SpeedPct>55&&s.SECP_SpeedPct<80,
 `loops settle: ${s.HALL_Temp} C, valve ${s.HALL_ValvePct}%, pressure ${s.SECP_DpPct}%, speed ${s.SECP_SpeedPct}%`);
s.Sim_HALL_SensorA=1;sec(30);assert.ok(Math.abs(s.HALL_Temp-24)<0.6,'the other sensors take over');
// scoring set, case 4: sensor B reads 8 degrees high. It is outvoted: alarmed as a disagreement, no hot alarm, the valve holds its position
m=normal();({s,sec}=m);sec(1800);{const valve=s.HALL_ValvePct;s.Sim_HALL_DriftB=1;sec(300);
 assert.ok(s.AL_HALL_TempDiff.Active&&!s.AL_HALL_TempHigh.Active&&Math.abs(s.HALL_Temp-24)<0.6&&Math.abs(s.HALL_ValvePct-valve)<10,`drifting sensor B: ${s.HALL_Temp} C, valve ${s.HALL_ValvePct}%`)}
m=normal();({s,sec}=m);s.Sim_SECP_SpeedStuck=1;sec(600);assert.equal(first(s),'SECP_SpeedFail');assert.ok(s.MTR_SECP.Running&&s.AL_HALL_TempCrit.Active,'stuck drive overheats the hall with the pumps still running');
reset(m,'Sim_SECP_SpeedStuck');sec(1500);reset(m);sec(60);recovered(m,'stuck drive');
m=normal();({s,sec}=m);s.Sim_HALL_ValveStuck=1;sec(600);assert.equal(first(s),'HALL_ValveFail');assert.ok(s.MTR_SECP.Running&&s.AL_HALL_TempHigh.Active&&s.SECP_DpPct>95,'stuck valve overheats the hall with the loop pressure held');
reset(m,'Sim_HALL_ValveStuck');sec(1500);reset(m);sec(60);recovered(m,'stuck valve');
// manual mode: the valve follows the hand setting (below the automatic minimum too), the hall warms with no fault named, and automatic takes it back
m=normal();({s,sec}=m);sec(1800);s.Op_HALL_ValveSet=10;s.Op_HALL_ValveManual=1;sec(120);
assert.ok(Math.abs(s.HALL_ValvePct-10)<2&&!s.AL_HALL_ValveFail.Active,`manual valve: ${s.HALL_ValvePct}%`);sec(900);assert.ok(s.HALL_Temp>26,`closed valve warms the hall: ${s.HALL_Temp} C`);
s.Op_HALL_ValveManual=0;sec(1800);assert.ok(Math.abs(s.HALL_Temp-24)<0.5&&s.HALL_ValvePct>45,`back in automatic: ${s.HALL_Temp} C, valve ${s.HALL_ValvePct}%`);
// building air side: every loop on its setpoint, no alarm
m=normal();({s,sec}=m);sec(1200);
const near=(tag,want,by)=>assert.ok(Math.abs(s[tag]-want)<by,`${tag} is ${s[tag]}, expected about ${want}`);
near('AHU_RoomC',24,.5);near('AHU_SatC',18,.5);near('FCU_RoomC',24,.5);near('FCU_SatC',18,.5);near('RTU_StaticPct',100,3);near('VAV_ZoneC',22,.5);near('DOAS_RoomDpPct',100,3);assert.ok(s.CRAC_RetC<26);
assert.ok(s.MTR_RTU_C1.Running&&!s.MTR_RTU_C2.Running&&!s.MTR_CRAC_F2.Running,'one circuit and one fan are enough');near('RTU_OaDamperPct',20,1);near('RTU_RaDamperPct',80,1);assert.deepEqual(active(s),[]);
// one fan of the fan wall fails: the others speed up and hold the room
{const was=s.AHU_FanPct;s.Sim_AHU_FanFail=1;sec(900);assert.deepEqual(active(s),['AHU_FanFail']);assert.ok(s.AHU_FanPct>was+10);near('AHU_RoomC',24,.6)}
// a leak stops the unit and shuts its water valve; the room then overheats, and recovers
m=normal();({s,sec}=m);s.Sim_AHU_Leak=1;sec(300);assert.equal(first(s),'AHU_Leak');assert.ok(!s.MTR_AHU.Running&&s.AHU_ValvePct<1&&s.AL_AHU_Hot.Active,'leak: '+active(s));reset(m,'Sim_AHU_Leak');sec(900);reset(m);sec(60);recovered(m,'leak in the air handler');
// refrigerant circuits back each other up; with both lost the VAV zone overheats
m=normal();({s,sec}=m);s.Sim_RTU_C1_Fail=1;sec(900);assert.ok(s.MTR_RTU_C2.Running&&!s.AL_VAV_Hot.Active,'circuit 2 carries the load');near('VAV_ZoneC',22,.6);
s.Sim_RTU_C2_Fail=1;sec(900);assert.ok(s.AL_VAV_Hot.Active&&s.MTR_RTU.Running,'both circuits lost: zone '+s.VAV_ZoneC);reset(m,'Sim_RTU_C1_Fail','Sim_RTU_C2_Fail');sec(900);reset(m);sec(60);recovered(m,'rooftop circuits');
// cool weather: free cooling opens the outside air damper, the return damper mirrors it and the compressors rest
m=normal();({s,sec}=m);s.P_OaTemp=12;sec(1200);assert.ok(s.RTU_Econ&&s.RTU_OaDamperPct>60&&!s.MTR_RTU_C1.Running&&!s.MTR_RTU_C2.Running,`free cooling: damper ${s.RTU_OaDamperPct}%`);near('RTU_MatC',14,.6);near('VAV_ZoneC',22,.6);near('RTU_RaDamperPct',100-s.RTU_OaDamperPct,1);near('RTU_EaDamperPct',s.RTU_OaDamperPct,1);
// a cold building: electric heat and the box's heating coil, never with a compressor
m=normal();({s,sec}=m);s.P_VAV_Zone=16;sec(5);assert.ok(s.O_RTU_Heat_Run&&s.O_VAV_Heat_Run&&!s.RTU_C1_Call,'heating');sec(1200);assert.ok(!s.O_RTU_Heat_Run&&!s.O_VAV_Heat_Run);near('VAV_ZoneC',22,.6);
// an empty zone gets the minimum airflow; a damper shut by hand warms it with no fault named
s.Op_VAV_Occupied=0;sec(300);near('VAV_FlowPct',20,2);s.Op_VAV_Occupied=1;s.Op_VAV_DamperSet=0;s.Op_VAV_DamperManual=1;sec(600);assert.ok(s.VAV_DamperPct<1);assert.deepEqual(active(s),['VAV_Hot']);
// the outdoor air unit's fan never runs against a closed damper
m=normal();({s,sec}=m);s.Sim_DOAS_DamperStuck=1;sec(20);assert.equal(first(s),'DOAS_DamperFail');assert.ok(!s.O_DOAS_Run&&!s.MTR_DOAS.Faulted&&!s.MTR_DOAS_C1.Running);reset(m,'Sim_DOAS_DamperStuck');sec(120);reset(m);sec(60);recovered(m,'isolation damper');
// computer room air conditioner: fan 2 takes over; no water flow or a gas leak stops the compressor, smoke stops everything
m=normal();({s,sec}=m);s.Sim_CRAC_F1_Fail=1;sec(600);assert.ok(s.MTR_CRAC_F2.Running&&s.MTR_CRAC_C1.Running&&s.CRAC_RetC<26&&!s.AL_CRAC_Stopped.Active,'fan 2 takes over');
for(const f of['WaterStuck','Gas']){m=normal();({s,sec}=m);s['Sim_CRAC_'+f]=1;sec(600);assert.ok(!s.MTR_CRAC_C1.Running&&!s.MTR_CRAC_C1.Faulted&&s.CRAC_FanOn&&s.AL_CRAC_Hot.Active,f);reset(m,'Sim_CRAC_'+f);sec(900);reset(m);sec(60);recovered(m,f)}
m=normal();({s,sec}=m);s.Sim_CRAC_Smoke=1;sec(20);assert.ok(!s.CRAC_FanOn&&!s.MTR_CRAC_C1.Running&&first(s)==='CRAC_Smoke');
// clogging hall filters: first only the coil valve opens, no alarm; later the hall overheats with every unit running
m=normal();({s,sec}=m);sec(1800);{const valve=s.HALL_ValvePct;s.Sim_HALL_Filters=1;sec(300);
 assert.ok(s.HALL_ValvePct>valve+5&&!active(s).length,`filters, 5 min: valve ${s.HALL_ValvePct}% (was ${valve}), alarms ${active(s)}`);sec(1200);
 assert.ok(s.AL_HALL_TempHigh.Active&&s.AL_HALL_FiltersDirty.Active&&s.MTR_CAHU.Running,`filters, 25 min: ${s.HALL_Temp} C, alarms ${active(s)}`)}
reset(m,'Sim_HALL_Filters');sec(1500);reset(m);sec(60);recovered(m,"filters");

// event ring wraps
m=normal();({s,sec}=m);for(let i=0;i<60;i++){s.Sim_Leak=1;sec(2);s.Sim_Leak=0;sec(1);s.Sim_GENI_EStop=1;sec(1);s.Sim_GENI_EStop=0;sec(1)}assert.ok(s.SOE_Total>100&&s.SOE_Next<100);

// every injected fault, done exactly as the test sheet says to do it by hand, raises its own cause alarm
const sheet=SIMS.map(f=>{m=normal();({s,sec}=m);const outage=f.outage&&!f.late,loss=()=>{s.Sim_UA_Loss=1;sec(3);s.Sim_UB_Loss=1},wait=f.slow?1500:outage?40:10;
 if(f.after){s[f.after]=1;sec(60);s[f.name]=1}else if(f.late){loss();sec(30);s[f.name]=1}else{s[f.name]=1;if(outage){sec(3);loss()}}
 sec(wait);const a=ALARMS.find(a=>a.id===f.expect),fo=f.outage?ALARMS.find(a=>a.id==='UA_Lost').code:f.after?ALARMS.find(x=>x.id===SIMS.find(y=>y.name===f.after).expect).code:a.code;
 assert.ok(s[a.tag].Active,`${f.name}: ${f.expect} is not active after ${wait} s, got ${active(s)}`);
 assert.equal(s.FO_Code,fo,`${f.name}: first-out was ${first(s)}`);
 const both='set Sim_UA_Loss then Sim_UB_Loss';
 return[f.name,f.after?`set ${f.after}; wait 60 s; set ${f.name}`:f.late?`${both}; wait 30 s; set ${f.name}`:outage?`set ${f.name}; ${both}`:`set ${f.name}`,wait,a.tag+'.Active',fo,'','','']});
// quick faults first; those that disturb the cooling plant last
const rank=([n])=>/COMM|Sensor|Drift|Leak|U[AB]_Loss/.test(n)?0:/GEN._(EStop|LowFuel)/.test(n)?1:/FailStart|FailRun|Stuck/.test(n)?2:3;
writeFileSync(new URL('../out/test_sheet.csv',import.meta.url),[['fault_tag','what_to_do','then_wait_seconds','alarm_that_must_be_on','FO_Code_expected','FO_Code_seen','pass_or_fail','notes'],
 ...sheet.sort((a,b)=>rank(a)-rank(b))].map(r=>r.join(',')).join('\n')+'\n');

console.log('ok: '+PROJECTS.map(p=>`${p.name} (${p.tags.length} tags, ${p.programs.flatMap(x=>x.routines).length} routines)`).join(', ')+`, ${ALARMS.length} alarms, ${SIMS.length} faults pass in the stand-in interpreter`);
await import('./walkthrough.mjs');
