// Topology and simulation engine: sections 1 and 2 of the simulator, also loaded by the self-check, the report and the MCP server.
// A classic script, so index.html still opens from disk. It must not touch the DOM or Three.js when it loads or in a tested function.
// The page supplies toast() and refresh(), which are only called while running.
'use strict';

/* =====================================================================
   1. CONFIG / TOPOLOGY — the only place components and positions live.
   One of each component, arranged in the order power flows (a real site repeats these blocks many times).
   Node: id,type,sub (model/catalogue key),name,p:[x,z] m,lvl (output voltage level HV|MV|LV|DC),load kW,kva,kw (gen kW),batt:{kw,min},hall
   Edge: id (from-to),from,to,lvl, br ('closed'|'open' = has breaker; omitted = none), alt (second feeder, used if the first is lost),
         mx / mz (cable elbow), dx (sideways detour), bd (breaker position: 's' source, 'm' middle), bidir (tie), tap (small feed)
   ===================================================================== */
const TOPOLOGY=(()=>{
 const T={zones:[],nodes:[],edges:[]};
 const nd=(id,type,sub,name,x,z,o={})=>T.nodes.push({id,type,sub,name,p:[x,z],lvl:'LV',...o});
 const lvlOf=id=>T.nodes.find(n=>n.id===id).lvl;
 const ed=(from,to,o={})=>{const e={id:from+'-'+to,from,to,lvl:lvlOf(from),br:'closed',...o};if(e.tap)delete e.br;T.edges.push(e)};
 const zone=(id,name,x0,z0,x1,z1)=>T.zones.push({id,name,rect:[x0,z0,x1,z1]});
 // --- incoming supply: utility -> substation -> main switchgear
 zone('UTIL','1 · UTILITY',-94,46,-58,116);
 for(const [s,x] of [['A',-82],['B',-66]]){
  nd('U'+s,'util','util','Utility '+s,x,108,{lvl:'HV'});nd('SUB'+s,'xfmr','subtx','Substation transformer '+s,x,91,{lvl:'MV',kva:100000});
  nd('MVS'+s,'sw','mvs','Main switchgear '+s,x,74,{lvl:'MV',n:3});ed('U'+s,'SUB'+s);ed('SUB'+s,'MVS'+s)}
 ed('MVSA','MVSB',{id:'TIE',bidir:true,br:'open'});nd('PQM','tap','pqm','Power quality meter',-90,60,{lvl:'MV'});ed('MVSA','PQM',{tap:true});
 // --- battery UPS opened up: input switchgear -> step-down -> converter -> battery -> converter -> step-up -> output switchgear
 zone('UPS','2 · BATTERY UPS',-88,-44,-60,42);
 [['UPSIN','upsin','UPS input switchgear',36,'MV','sw'],['UPSTXD','txdown','Step-down transformer',24,'LV','conv'],['CONVIN','convin','Charging converter',12,'DC','conv'],
  ['BATT','battery','Battery',0,'DC','ups'],['CONVOUT','convout','Output converter',-12,'LV','conv'],['UPSTXU','txup','Step-up transformer',-24,'MV','conv'],['UPSOUT','upsout','UPS output switchgear',-36,'MV','sw']]
  .forEach(([id,sub,name,z,lvl,type])=>nd(id,type,sub,name,-74,z,{lvl,n:2,...(id==='BATT'?{batt:{kw:5000,min:8}}:{})}));
 ed('MVSA','UPSIN',{mz:52,bd:'s'});ed('MVSB','UPSIN',{mz:49,alt:true,bd:'s'});
 const chain=['UPSIN','UPSTXD','CONVIN','BATT','CONVOUT','UPSTXU','UPSOUT'];chain.slice(1).forEach((id,i)=>ed(chain[i],id));
 ed('UPSIN','UPSOUT',{br:'open',dx:8,bd:'m'});   // bypass: feeds the loads without battery protection
 // --- the three kinds of power block: ring main unit -> transformer -> switchboard, with a generator behind its own breaker
 const block=(k,z,what,sub,gz)=>{nd('RMU'+k,'sw','rmu',what+' ring main unit',-34,z,{lvl:'MV',n:2});nd('TX'+k,'xfmr','xfmr',what+' transformer',-22,z,{kva:2500});
  nd('SWB'+k,'sw',sub,what+' switchboard',-8,z,{n:3});nd('GEN'+k,'gen','gen',what+' generator',-8,z+gz,{kw:2500});
  ed('UPSOUT','RMU'+k,{mx:-42});ed('RMU'+k,'TX'+k);ed('TX'+k,'SWB'+k);ed('GEN'+k,'SWB'+k,{br:'open'})};
 // data hall block
 zone('IT','3 · DATA HALL',-42,34,38,76);
 block('I',50,'Data hall','swbit',17);
 nd('BUSW','conv','busway','Busway',8,50);nd('HALL','it','hall','Data hall (IT racks)',26,50,{load:1500,hall:'A'});ed('SWBI','BUSW');ed('BUSW','HALL');
 // cooling plant block
 zone('MECH','4 · COOLING PLANT',-42,-30,46,30);
 block('M',0,'Cooling','swbcool',18);
 const m=(id,type,sub,name,x,z,from,o={},eo={})=>{nd(id,type,sub,name,x,z,o);ed(from,id,eo)};
 m('SPD','tap','spd','Surge protection',-18,-13,'SWBM',{},{tap:true,mx:-8});m('AHF','tap','ahf','Harmonic filter',-8,-20,'SWBM',{},{tap:true});
 m('CH','mech','acch','Chillers',10,18,'SWBM',{load:400},{mx:0});m('CP','cab','cp','Cooling panel',10,2,'SWBM',{},{mx:0});
 m('CHWP','mech','chwp','Primary pumps',26,16,'CP',{load:50},{mx:18});m('AHU','mech','ahuA','Air handlers',26,6,'CP',{load:40},{mx:18});m('PH','mech','pumphouse','Pump house',26,-4,'CP',{load:30},{mx:18});
 m('UPSM','ups','upscool','Cooling UPS',10,-16,'SWBM',{batt:{kw:400,min:8}},{mx:0});m('UPSBD','cab','upsbd','Cooling UPS board',24,-16,'UPSM');
 m('SECP','mech','secp','Secondary pumps',40,-12,'UPSBD',{load:120},{mx:32});m('EF','mech','ef','Exhaust fans',40,-23,'UPSBD',{load:5},{mx:32});
 // building services block
 zone('SVC','5 · BUILDING SERVICES',-42,-134,66,-34);
 block('B',-60,'Services','swbsvc',17);
 m('CHS','mech','chiller','Services chiller',10,-44,'SWBB',{load:120},{mx:0});m('CPS','cab','cpsvc','Services cooling panel',10,-58,'SWBB',{},{mx:0});
 m('UPSS','ups','upssvc','Services UPS',10,-74,'SWBB',{batt:{kw:1000,min:8}},{mx:0});m('DP','cab','dp','Distribution panel',10,-92,'SWBB',{},{mx:0});
 m('DOAS','mech','doas','Outdoor air unit',26,-50,'CPS',{load:60},{mx:18});m('RTU','mech','rtu','Rooftop unit',26,-64,'CPS',{load:25},{mx:18});m('CRAC','mech','crac','Computer room air conditioner',26,-57,'CPS',{load:20},{mx:18});
 m('UPSBDS','cab','upsbds','Services UPS board',24,-74,'UPSS');m('AUX','mech','aux','Battery UPS auxiliaries',40,-66,'UPSBDS',{load:80},{mx:32});
 m('CTRL','mech','ctrl','BMS and EPMS controls',40,-78,'UPSBDS',{load:30},{mx:32});m('WSS','mech','wss','Weather station',56,-78,'CTRL',{load:.2},{tap:true});
 m('RP','cab','rp','Receptacle panel',26,-92,'DP');m('HTRACE','mech','htrace','Heat trace',40,-92,'RP',{load:20});
 [['VAV','vav','VAV boxes',30],['FCU','fcu','Fan coil units',15],['DSS','dss','Split systems',9],['WSHP','wshp','Heat pumps',12],['FIRE','fire','Fire alarm',1]]
  .forEach(([id,sub,name,load],i)=>m(id,'mech',sub,name,26,-100-7*i,'DP',{load},{mx:18}));
 // water side and sensors: no modelled power, shown in BMS mode only
 zone('WATER','WATER AND TENANT COOLING',48,-26,86,76);
 [['CDU','cdu','Coolant distribution units',56,66],['CAHU','cahu','Room air handlers',56,52],['FWU','fwu','Fan walls',56,38],
  ['TES','tes','Thermal storage',60,-8],['BT','buf','Buffer tank',76,30],['AS','airsep','Air separator',76,18],['ET','exptank','Expansion tank',76,6],
  ['MUW','makeup','Make-up water',76,-6],['CHEM','chem','Water treatment',76,-18],['CHM','chm','Chiller manager',62,18],
  ['LDS','lds','Leak detection',30,66],['ENV','env','Room sensors',30,38]]
  .forEach(([id,sub,name,x,z])=>nd(id,'bmsonly',sub,name,x,z));
 return T})();
const NODE=Object.fromEntries(TOPOLOGY.nodes.map(n=>[n.id,n]));
const EDGE=Object.fromEntries(TOPOLOGY.edges.map(e=>[e.id,e]));
const TAGNAME={U:'Utility',G:'Generator',B:'Battery'};
// water side: who sends water to whom
const WATER=[['CHWP','CH'],['CH','SECP'],['SECP','TES'],['TES','CDU'],['TES','CAHU'],['TES','FWU'],['TES','AHU'],['CDU','HALL'],['CAHU','HALL'],['FWU','HALL'],['HALL','BT'],['AHU','BT'],['BT','AS'],['ET','AS'],['MUW','AS'],['CHEM','AS'],['AS','CHWP']];
const TOUR={power:['UA','SUBA','MVSA','UPSIN','UPSTXD','CONVIN','BATT','CONVOUT','UPSTXU','UPSOUT',
  'RMUI','TXI','SWBI','GENI','BUSW','HALL',
  'RMUM','TXM','SWBM','GENM','SPD','AHF','CH','CP','CHWP','AHU','PH','UPSM','UPSBD','SECP','EF',
  'RMUB','TXB','SWBB','GENB','CHS','CPS','DOAS','CRAC','RTU','UPSS','UPSBDS','AUX','CTRL','WSS','DP','RP','HTRACE','VAV','FCU','DSS','WSHP','FIRE','PQM','UB','SUBB','MVSB'],
 water:['CH','SECP','TES','CDU','CAHU','FWU','HALL','AHU','BT','AS','ET','MUW','CHEM','CHWP','CHM','LDS','ENV']};

/* =====================================================================
   2. SIMULATION ENGINE (1 Hz logic ticks)
   DataProvider: to use a real feed, replace DataProvider.update(S,dt) so it fills
   S.tag[nodeId] ('U'|'G'|'B'|undefined), S.ed[edgeId] ({dir,tag,kw}), S.cwA and S.m[nodeId]
   ({kw}) (and S.hall for BMS tiles) from WebSocket / REST / MQTT messages.
   For the incident report it also calls record(id,kind,on) for each change.
   ===================================================================== */
const S={};
// cooling water: `spare` = chiller capacity over design load; drain / fill = storage change, % per minute per unit of shortfall / surplus
const CW={spare:1.2,drain:20,fill:40};
const brOk=e=>!e.br||S.br[e.id]==='closed';
let evId=0;
function log(msg,sev='low'){if(S.dry)return;const u=msg.match(/utility ([AB])/i),ids=[...(msg.match(/[A-Z][A-Z0-9-]*/g)||[]),...(u?['U'+u[1].toUpperCase()]:[])].filter(k=>NODE[k]||EDGE[k]);
 S.events.unshift({id:++evId,t:S.t,msg,sev,ack:sev==='low',src:ids[0],ids});S.events.length=Math.min(S.events.length,200);if(sev==='crit'||sev==='high')toast(msg,sev)}
// what the cooling controller reports: nothing here changes while its data link is lost
const COOLING=new Set(['machine_fail','tes_discharge','tes_empty','no_flow','hall_hot','hall_critical','leak']);
/* level-triggered alarm: logs once on rising edge, clears on falling edge */
function alarm(key,cond,msg,sev,id,kind){if(S.fault.CHM&&COOLING.has(kind))return;   // data link lost: these states freeze
 if(id)record(id,kind,cond);if(cond&&!S.act[key]){S.act[key]=msg;log('ALARM '+msg,sev)}else if(!cond&&S.act[key]){log('CLEARED '+S.act[key],'low');delete S.act[key]}}   // clears quote the raised message
/* The common event record, and the only thing the incident report reads: time, component, kind, on (started | ended).
   Level-triggered: call it as often as you like, it appends only when the state changes. Any data source can feed it. */
function record(id,kind,on=true,note){const k=id+'|'+kind;if(S.dry||!!S.recOn[k]===!!on)return;if(on)S.recOn[k]=true;else delete S.recOn[k];
 S.rec.push({t:S.t,id,kind,on:!!on,note});if(S.rec.length>1000)S.rec.shift()}   // ponytail: oldest dropped past 1000; keep per incident if real feeds are noisier
// the state of a breaker after a trip or an operator action; the automatic changeover is recorded separately
function noteBreaker(id){const st=S.br[id],e=EDGE[id],why=S.brAt[id]?.cause,hot=why==='transformer over-temperature';
 record(id,'breaker_trip',st==='tripped'&&!hot,why);record(id,'overtemp_trip',st==='tripped'&&hot);
 record(id,'breaker_open',st==='open'&&e.br==='closed');record(id,'standby_closed',st==='closed'&&e.br==='open')}
function resetState(){
 Object.assign(S,{t:0,speed:1,valve:1,auto:true,util:{UA:true,UB:true},br:{},gen:{},soc:{},walk:{},ovl:1,act:{},xf:{},hall:{},leak:{},cwA:{cap:1,sup:14,tes:100,mode:'NORMAL',share:.83,chillers:true,pumps:true},oat:15,tag:{},uTag:{},ed:{},m:{},demand:{},fault:{},events:[],rec:[],recOn:{},brAt:{},lost:{},since:{}});
 TOPOLOGY.edges.forEach(e=>{if(e.br)S.br[e.id]=e.br});
 TOPOLOGY.nodes.forEach(n=>{S.walk[n.id]=0;
  if(n.type==='xfmr')S.xf[n.id]={wt:45,ot:40,tap:0,load:0};
  if(n.type==='gen')S.gen[n.id]={st:'STOPPED',timer:0,rpm:0,fuel:92,oil:0,cool:25,hours:0,force:false,inhibit:false};
  if(n.type==='it')S.hall[n.hall]={t:22,rh:45};
  if(n.type==='ups')S.soc[n.id]=100});
 log('Simulation reset: all sources healthy, tie open.');solve();simulate(S,0);
}
const loadKw=n=>{if(n.type==='mech'&&S.fault[n.id])return 0;let k=S.ovl*n.load*(1+.05*Math.sin(S.t/37+n.p[0])+S.walk[n.id]);
 if(n.sub==='acch')k*=(.3+.7*S.cwA.share)*(.85+.015*(S.oat-10));return k};

/* Topological power flow: flood from sources through closed breakers.
   Pass order = priority: utility > generator > UPS battery. Gives each node a source tag and a
   spanning-tree parent edge, from which per-edge direction and kW are derived. */
function solve(){
 const adj={},tag={},tree={};
 for(const e of TOPOLOGY.edges){if(!brOk(e)||e.from===S.gone||e.to===S.gone)continue;   // S.gone: see impact()
  (adj[e.from]??=[]).push({e,to:e.to,dir:1});if(e.bidir)(adj[e.to]??=[]).push({e,to:e.from,dir:-1})}
 const flood=(roots,t)=>{const q=roots.filter(id=>!tag[id]&&id!==S.gone),later=[];q.forEach(id=>tag[id]=t);
  const visit=a=>{if(!tag[a.to]){tag[a.to]=t;tree[a.to]={e:a.e,dir:a.dir};q.push(a.to)}};
  for(let i=0;;i++){while(i>=q.length&&later.length)visit(later.shift());if(i>=q.length)break;
   for(const a of adj[q[i]]||[])a.e.alt?later.push(a):visit(a)}};
 const ids=t=>TOPOLOGY.nodes.filter(n=>n.type===t).map(n=>n.id);
 flood(ids('util').filter(i=>S.util[i]),'U');S.uTag={...tag};
 flood(ids('gen').filter(i=>['RUNNING','COOLDOWN'].includes(S.gen[i].st)),'G');
 S.bRoot={};   // battery roots: main battery first so it carries downstream UPSs (they stay on utility-side charge)
 for(const n of byType('ups').sort((a,b)=>(b.sub==='battery')-(a.sub==='battery')))if(S.soc[n.id]>0&&!tag[n.id]&&n.id!==S.gone){flood([n.id],'B');S.bRoot[n.id]=true}
 const out={};
 for(const e of TOPOLOGY.edges){let dir=0;const a=tree[e.to],b=tree[e.from];
  if(a&&a.e===e&&a.dir===1)dir=1;else if(b&&b.e===e&&b.dir===-1)dir=-1;
  S.ed[e.id]={dir,tag:dir?tag[dir>0?e.from:e.to]:null,kw:0};
  if(dir){const f=dir>0?e.from:e.to;(out[f]??=[]).push(e)}}
 const memo={};
 const dem=id=>{if(id in memo)return memo[id];memo[id]=0;const n=NODE[id];let d=n.load&&tag[id]?loadKw(n):0;
  for(const e of out[id]||[]){const k=dem(S.ed[e.id].dir>0?e.to:e.from);S.ed[e.id].kw=k;d+=k}
  return memo[id]=d};
 TOPOLOGY.nodes.forEach(n=>dem(n.id));
 S.tag=tag;S.demand=memo;
 for(const n of TOPOLOGY.nodes)S.m[n.id]={kw:tag[n.id]?memo[n.id]:0};   // per-node power readings
 stamp();
}
const byType=t=>TOPOLOGY.nodes.filter(n=>n.type===t);
function simulate(S,dt){
 S.t+=dt;S.oat=15+8*Math.sin(S.t/900);
 alarm('comm',!!S.fault.CHM,'CHM cooling data link lost','high','CHM','comm_lost');   // first: it hides the rest of the cooling side
 for(const n of TOPOLOGY.nodes)if(n.load)S.walk[n.id]=Math.max(-.05,Math.min(.05,S.walk[n.id]+(Math.random()-.5)*.01));
 // generators: start when the switchboard's normal supply is gone (3 s crank, 3 s warm-up), then take over through their own breaker
 for(const n of byType('gen')){const g=S.gen[n.id],own=TOPOLOGY.edges.find(e=>e.from===n.id),pm=own.to,main=TOPOLOGY.edges.find(e=>e.to===pm&&e.from!==n.id),
  need=g.force||(!S.uTag[main.from]&&S.auto&&!g.inhibit)||(S.fault[own.id]&&S.br[own.id]==='closed'),run=g.st==='RUNNING'||g.st==='COOLDOWN';
  if(g.st==='FAILED'){if(!S.fault[n.id])g.st='STOPPED'}
  else if(g.st==='STOPPED'&&need){g.st='CRANKING';g.timer=0;log(n.id+' start: '+(g.force?'manual':'normal supply lost'),'high')}
  else if(g.st==='CRANKING'){g.timer+=dt;g.rpm=S.fault[n.id]?150:1800*Math.min(1,g.timer/3);
   if(S.fault[n.id]){if(g.timer>=10){g.st='FAILED';g.rpm=0}}else if(g.timer>=3){g.st='WARMUP';g.timer=0}}
  else if(g.st==='WARMUP'){g.timer+=dt;if(g.timer>=3){g.st='RUNNING';log(n.id+' at rated speed','med')}}
  else if(g.st==='RUNNING'&&!need){g.st='COOLDOWN';g.timer=0;log(n.id+' cooldown','low')}
  else if(g.st==='COOLDOWN'){if(need)g.st='RUNNING';else{g.timer+=dt;if(g.timer>=5){g.st='STOPPED';g.rpm=0;log(n.id+' stopped','low')}}}
  const idle=g.st==='STOPPED'||g.st==='FAILED';
  record(n.id,'gen_start',!idle);alarm('gf'+n.id,g.st==='FAILED',n.id+' failed to start','crit',n.id,'gen_fail_start');
  // changeover on the switchboard: utility and generator breakers are never closed together
  const take=g.st==='RUNNING'&&!S.uTag[main.from]&&S.br[main.id]==='closed'&&S.br[own.id]==='open',
   back=S.br[own.id]==='closed'&&S.br[main.id]==='open'&&(S.uTag[main.from]||g.st==='STOPPED'),stuck=!!S.fault[own.id];
  alarm('fail'+own.id,stuck&&(take||back||!!S.act['fail'+own.id]),`breaker ${own.id} failed to operate`,'crit',own.id,'breaker_fail');
  if(take&&!stuck){S.br[main.id]='open';S.br[own.id]='closed';log(`${pm} changed over to ${n.id}`,'high')}
  else if(back&&!stuck){S.br[own.id]='open';S.br[main.id]='closed';log(`${pm} back on its normal supply`,'med')}
  record(pm,'changeover',S.br[own.id]==='closed');
  if(g.st==='RUNNING')g.rpm=1800+(Math.random()-.5)*6;
  const tgt=run||g.st==='WARMUP'?[58,82]:[0,25];g.oil+=((idle?0:tgt[0])-g.oil)*.3;g.cool+=(tgt[1]-g.cool)*.05;
  if(!idle){g.hours+=dt/3600;g.fuel=Math.max(0,g.fuel-S.demand[n.id]/n.kw*dt*.004)}
  alarm('fuel'+n.id,g.fuel<20,n.id+' low fuel '+g.fuel.toFixed(0)+'%','med',n.id,'low_fuel')}
 solve();
 // transformers (first, so an overload is recorded before what it causes): temperatures lag toward a load-dependent target; trip upstream feeder at 150 C
 for(const n of byType('xfmr')){const x=S.xf[n.id],ld=S.demand[n.id]/.95/n.kva,on=!!S.tag[n.id];
  x.load=ld*100;const tw=on?55+95*ld*ld:30,to=on?45+60*ld*ld:30;
  x.wt+=(tw-x.wt)*(1-Math.exp(-dt/60));x.ot+=(to-x.ot)*(1-Math.exp(-dt/90));
  const blind=!!S.fault[n.id];   // a failed sensor hides the temperature: no warning and no trip
  alarm('xs'+n.id,blind,n.id+' temperature sensor failed','med',n.id,'sensor_bad');
  alarm('xl'+n.id,ld>1,n.id+' overload '+x.load.toFixed(0)+'%','high',n.id,'overload');alarm('xt'+n.id,!blind&&x.wt>130,n.id+' winding temp high','high',n.id,'winding_high');
  if(!blind&&x.wt>150){const e=TOPOLOGY.edges.find(e=>e.to===n.id);if(S.br[e.id]==='closed'){S.br[e.id]='tripped';S.brAt[e.id]={t:S.t,cause:'transformer over-temperature'};log(`Breaker ${e.id} TRIPPED (transformer over-temperature)`,'crit');noteBreaker(e.id);solve()}}}
 // cooling water: chillers (with primary pumps) -> secondary pumps -> thermal storage -> data hall
 for(const id of['CH','CHWP','SECP'])alarm('mf'+id,!!S.fault[id]&&(!!S.tag[id]||!!S.act['mf'+id]),id+' stopped by a fault','high',id,'machine_fail');
 const A=S.cwA,up=id=>!!S.tag[id]&&!S.fault[id],need=(S.demand.HALL||0)/NODE.HALL.load,have=up('CH')&&up('CHWP')?CW.spare:0,spare=have-need,flow=up('SECP')?1:0;
 A.chillers=have>0;A.pumps=!!flow;A.share=have?Math.min(1,need/have):0;
 if(flow)A.tes=Math.max(0,Math.min(100,A.tes+spare*(spare<0?CW.drain:CW.fill)*dt/60));
 A.mode=!flow?'NO FLOW':spare<0?(A.tes>0?'DISCHARGE':'ISOLATED'):A.tes<100?'RECHARGE':'NORMAL';
 A.cap=Math.min(flow,A.tes>0?1:have);A.sup+=((14+(1-A.cap)*14)-A.sup)*(1-Math.exp(-dt/30));
 alarm('tesA',A.mode==='DISCHARGE','TES thermal storage discharging: chillers short','high','TES','tes_discharge');
 alarm('tesX',A.mode==='ISOLATED','TES thermal storage exhausted, tank isolated','crit','TES','tes_empty');
 alarm('flow',!flow,'SECP secondary pumps stopped: no water to the data hall','crit','SECP','no_flow');
 const hs=S.hall.A,qit=S.demand.HALL||0,qc=NODE.HALL.load*1.4*A.cap*S.valve,tgt=Math.min(60,21+Math.max(0,qit/Math.max(qc,1)-.72)*45);
 hs.t+=(tgt-hs.t)*(1-Math.exp(-dt/90));hs.rh+=(45-hs.rh)*(1-Math.exp(-dt/120));
 alarm('hth',hs.t>27,`HALL high temperature ${hs.t.toFixed(1)}°C`,'high','HALL','hall_hot');alarm('htc',hs.t>32,'HALL critical temperature','crit','HALL','hall_critical');
 alarm('leak',!!S.leak.A,'LDS leak detected in the data hall','crit','LDS','leak');
 // batteries: runtime per node (batt.min at batt.kw), recharges when input is present
 for(const n of byType('ups')){const b=n.batt;
  if(S.bRoot[n.id]){const was=S.soc[n.id]>0;S.soc[n.id]=Math.max(0,S.soc[n.id]-S.demand[n.id]/b.kw*dt*100/(b.min*60));
   if(was&&!S.soc[n.id])log(n.id+' battery EMPTY','crit')}
  else if(S.tag[n.id])S.soc[n.id]=Math.min(100,S.soc[n.id]+.1*dt);
  alarm('bat'+n.id,!!S.bRoot[n.id]&&S.demand[n.id]>1,n.id+' on battery','high',n.id,'on_battery');alarm('lowb'+n.id,S.soc[n.id]<25,n.id+' battery low','crit',n.id,'battery_low');
  record(n.id,'battery_empty',!S.soc[n.id])}
 for(const n of byType('it'))record(n.id,'power_lost',!S.tag[n.id]);
 for(const k in S.br)alarm('br'+k,S.br[k]==='tripped','breaker '+k+' tripped','crit');
 stamp();
}
const DataProvider={update:simulate};   // <-- swap for a real feed (see comment above)

/* Inspector helpers (read-only views of TOPOLOGY, S and KNOWLEDGE) */
// text for one component (or breaker): generic < type < this instance; empty fields fall through
function know(id){const n=NODE[id],K=globalThis.KNOWLEDGE,pick=o=>Object.fromEntries(Object.entries(o||{}).filter(([,v])=>v&&v.length));
 return{...K.generic,...pick(K.types[n?n.sub||n.type:'breaker']),...pick(K.instances[id])}}
// one connection, seen as power travelling from -> to: active (carrying) | tripped | standby (alternate, not in use) | open | dead (nothing to give)
function link(e,from,to){const st=S.br[e.id],spare=e.alt||e.bidir||e.br==='open';
 return{id:e.id,from,to,state:S.ed[e.id].dir===(e.from===from?1:-1)?'active':st==='tripped'?'tripped':spare?'standby':st==='open'?'open':!S.tag[from]?'dead':'standby'}}
// the tie works both ways: listed as a feed of either side, and as an output only while it carries power that way
function feeds(id){const T=TOPOLOGY.edges;return{
 in:T.flatMap(e=>e.to===id?[link(e,e.from,id)]:e.bidir&&e.from===id?[link(e,e.to,id)]:[]),
 out:T.flatMap(e=>e.from===id?[link(e,id,e.to)]:e.bidir&&e.to===id?[link(e,id,e.from)]:[]).filter(l=>!EDGE[l.id].bidir||l.state==='active')}}
// steps from the utility along the normal path (no alternates, no normally-open breakers); undefined = not fed that way
const LEVEL=(()=>{const d={},q=TOPOLOGY.nodes.filter(n=>n.type==='util').map(n=>(d[n.id]=0,n.id));
 for(const id of q)for(const e of TOPOLOGY.edges)if(e.from===id&&!e.alt&&!e.bidir&&e.br!=='open'&&!(e.to in d)){d[e.to]=d[id]+1;q.push(e.to)}return d})();

/* Scenarios */
// equipment faults, one per component: set one and it shows when the equipment is next asked to work; again = repair
function scenFault(id){S.fault[id]=!S.fault[id];if(!S.fault[id]&&S.gen[id]?.st==='FAILED')S.gen[id].st='STOPPED';
 log(S.fault[id]?`Scenario: fault set on ${id}`:`${id} repaired`,S.fault[id]?'med':'low');solve()}
// a fault that shows on a component or breaker: [short label, sentence]
function faultOf(id){
 if(S.gen[id]?.st==='FAILED')return['FAILED TO START',`Failed to start. ${NODE[BLOCK[id].pm].name} gets no generator power until it is repaired.`];
 if(S.fault[id]&&S.act['fail'+id])return['FAILED TO OPERATE','Failed to operate: the breaker is stuck.'];
 if(S.fault[id]&&NODE[id]?.type==='mech')return['FAULT','Has a fault and cannot run, even with power.'];
 if(S.fault[id]&&id==='CHM')return['NO DATA LINK','Data link lost: cooling alarms are frozen at their last state.']}
function toggleUtil(id){S.util[id]=!S.util[id];if(!S.util[id])S.lost[id]=S.t;record(id,'supply_lost',!S.util[id]);log(S.util[id]?`Utility ${id[1]} restored`:`UTILITY ${id[1]} LOSS`,S.util[id]?'low':'crit');solve()}
function tripBreaker(id,cause='overcurrent'){S.br[id]='tripped';S.brAt[id]={t:S.t,cause};log(`Breaker ${id} TRIPPED (${cause})`,'crit');noteBreaker(id);solve()}
function scenBoth(){const on=S.util.UA||S.util.UB;for(const id of['UA','UB'])if(S.util[id]===on)toggleUtil(id)}
/* three steps: converter output fails -> close the bypass -> repair */
const BOUTIN='UPSTXU-UPSOUT',BYPASS='UPSIN-UPSOUT',MECHIN='TXM-SWBM',CHFEED='SWBM-CH';
function scenBess(){if(S.br[BOUTIN]!=='tripped')return tripBreaker(BOUTIN,'Battery UPS conversion fault');
 if(S.br[BYPASS]==='open'){S.br[BYPASS]='closed';log(BYPASS+' bypass closed: loads fed without battery protection','med')}
 else{S.br[BOUTIN]='closed';S.br[BYPASS]='open';log(BOUTIN+' repaired, bypass opened','low');noteBreaker(BOUTIN)}noteBreaker(BYPASS);solve()}
function flipTrip(id,cause){if(S.br[id]==='closed')return tripBreaker(id,cause);S.br[id]='closed';log(id+' restored','low');noteBreaker(id);solve()}
function scenOverload(){S.ovl=S.ovl>1?1:2.2;log(S.ovl>1?'Scenario: load surge x2.2 (transformer overload)':'Load back to normal','med')}
function scenLeak(){S.leak.A=!S.leak.A;log(S.leak.A?'Scenario: leak in the data hall':'Leak cleared','med')}
async function genCmd(id,c){const g=S.gen[id];if(!await ask(c+' '+id+'?','Operator control action on a generator.',c==='Stop'))return;
 if(c==='Start'){g.force=true;g.inhibit=false}else{g.force=false;g.inhibit=true;if(g.st==='RUNNING'){g.st='COOLDOWN';g.timer=0}}log(`${id} ${c.toUpperCase()} command (manual)`,'med');record(id,'gen_manual',g.force);record(id,'gen_inhibit',g.inhibit);refresh()}
async function toggleBreaker(id){const st=S.br[id];if(!await ask((st==='closed'?'Open ':'Close ')+id+'?','Operator control action: this changes the topology and the power flow.',st==='closed'))return;
 if(S.fault[id]){alarm('fail'+id,true,`breaker ${id} failed to operate`,'crit',id,'breaker_fail');return refresh()}
 S.br[id]=st==='closed'?'open':'closed';S.brAt[id]={t:S.t};log(`Breaker ${id} ${S.br[id].toUpperCase()} (manual)`,'med');noteBreaker(id);solve();refresh()}
/* "Now": one sentence about a component or breaker, from the live state. First match wins:
   fault > transferring > on backup > on battery > warning > no power > normal */
const WARN=85;   // % of rating
const clockAt=t=>new Date(Date.UTC(2026,0,1,8)+t*1000).toISOString().slice(11,19);
const ago=t=>{const s=Math.max(0,Math.round(S.t-t));return s<60?s+' s':Math.round(s/60)+' min'};
const cap1=t=>t[0].toUpperCase()+t.slice(1);
// kW rating where the model has one (transformer, generator, battery); undefined elsewhere
const ratingOf=n=>n.kva?n.kva*.95:n.kw||n.batt?.kw;
// what each generator can supply: its switchboard and everything below it
const BLOCK=Object.fromEntries(byType('gen').map(g=>{const own=TOPOLOGY.edges.find(e=>e.from===g.id),pm=own.to,main=TOPOLOGY.edges.find(e=>e.to===pm&&e.from!==g.id),set=[pm];
 for(const x of set)for(const e of TOPOLOGY.edges)if(e.from===x&&!set.includes(e.to))set.push(e.to);
 return[g.id,{pm,own:own.id,main:main.id,from:main.from,set:new Set([g.id,...set])}]}));
const blockOf=id=>Object.entries(BLOCK).find(([,b])=>b.set.has(id));
// why a component is without its utility supply: follow the normal path up to the first break
function why(id){if(!S.util.UA&&!S.util.UB)return{t:Math.max(S.lost.UA,S.lost.UB),text:'both utilities were lost'};
 for(let x=id;;){if(NODE[x].type==='util')return S.util[x]?null:{t:S.lost[x],text:NODE[x].name+' was lost'};
  const e=TOPOLOGY.edges.find(e=>e.to===x&&!e.alt&&!e.bidir&&e.br!=='open');if(!e)return null;
  const changeover=Object.values(BLOCK).some(b=>b.main===e.id&&S.br[b.own]==='closed');
  if(!brOk(e)&&!changeover)return{t:S.brAt[e.id]?.t,text:`the breaker from ${NODE[e.from].name} to ${NODE[x].name} ${S.br[e.id]==='tripped'?'tripped':'was opened'}`};
  x=e.from}}
// the live route back to the source: [component, breaker/edge, component, ..., source]
function pathTo(id){const p=[id];let x=id,l;while((l=feeds(x).in.find(l=>l.state==='active')))p.push(l.id,x=l.from);return p}
const sourceOf=id=>pathTo(id).at(-1);
// a generator taking over: which one, from what, seconds left; undefined unless the component is in that block
function transfer(id){const[gen,b]=blockOf(id)||[],g=gen&&S.gen[gen];
 if(g&&['CRANKING','WARMUP'].includes(g.st)&&!(g.st==='CRANKING'&&g.timer>3)&&!S.uTag[b.from])return{gen,from:b.from,pm:b.pm,left:Math.max(0,Math.ceil((g.st==='CRANKING'?6:3)-g.timer))}}
const tripText=id=>{const a=S.brAt[id];return a?`${ago(a.t)} ago (${a.cause})`:'just now'};
function now(id){const say=(kind,text)=>({kind,text}),e=EDGE[id],nm=i=>NODE[i].name,failed=faultOf(id);
 if(failed)return say('fault',failed[1]);
 if(e){const st=S.br[id],to=nm(e.to),ed=S.ed[id];
  if(st==='tripped')return say('fault',`Tripped ${tripText(id)}. ${S.tag[e.to]?to+' is fed by another path.':to+' is without power.'}`);
  if(st==='open'){if(Object.values(BLOCK).some(b=>b.main===id&&S.br[b.own]==='closed'))return say('ok',`Open: the changeover has moved ${to} to its generator.`);
   if(e.br==='open'||e.bidir)return say('ok','Open, as normal: this is a standby path.');
   return S.tag[e.to]?say('warn',`Open. ${to} is fed by another path.`):say('dead',`Open. ${to} is without power.`)}
  if(!ed.dir)return S.tag[e.from]?say('ok','Closed, carrying no power.'):say('dead','Closed, but there is no power to pass on.');
  return say(ed.tag==='G'?'backup':ed.tag==='B'?'battery':'ok',`Closed and carrying ${ed.kw.toFixed(0)} kW from ${TAGNAME[ed.tag].toLowerCase()} power.`)}
 const n=NODE[id],tag=S.tag[id],kw=S.demand[id]||0,H=S.hall.A,A=S.cwA;
 if((n.sub==='env'||n.type==='it')&&H.t>32)return say('fault',`Hall temperature is ${H.t.toFixed(1)} °C, above the 32 °C critical limit.`);
 if(n.type==='bmsonly'){const sensor=['lds','env','chm'].includes(n.sub);
  if(n.sub==='lds'&&S.leak.A)return say('fault','Water leak detected in the data hall.');
  if(n.sub==='tes'&&A.mode==='ISOLATED')return say('fault','Stored cold water is used up and the tank is isolated.');
  if(n.sub==='env'&&H.t>27)return say('warn',`Hall temperature is ${H.t.toFixed(1)} °C, above the 27 °C limit.`);
  if(!sensor&&!A.pumps)return say('dead','No water flow: the secondary pumps are off.');
  if(n.sub==='tes'&&A.mode==='DISCHARGE')return say('warn',`Covering a chiller shortfall: ${A.tes.toFixed(0)}% of stored cold water left.`);
  return say('ok',sensor?'Monitoring normally.':n.sub==='tes'&&A.mode==='RECHARGE'?`Recharging: ${A.tes.toFixed(0)}% charged.`:'In service on the water loop.')}
 const r=ratingOf(n),pct=r?kw/r*100:0,trip=TOPOLOGY.edges.find(e=>e.to===id&&S.br[e.id]==='tripped'),[gid,b]=blockOf(id)||[];
 if(trip)return say('fault',`Feed breaker from ${nm(trip.from)} tripped ${tripText(trip.id)}. ${tag?'Now fed by another path.':'This component is without power.'}`);
 const g=gid&&S.gen[gid],tr=transfer(id);
 if(tr)return say('transfer',`Transferring from ${S.tag[tr.pm]==='B'?'battery':nm(tr.from)} to ${nm(tr.gen)}, ${tr.left} s remaining.${tag?'':' No power until then.'}`);
 if(tag==='G'){const w=b&&why(b.from),because=w?` because ${w.text}${w.t===undefined?'':' at '+clockAt(w.t)}`:'';
  if(n.type!=='gen')return say('backup',`Running on generator${because}.`);
  if(S.br[b.own]==='closed')return say('backup',`Supplying ${nm(b.pm)}${because}.`);
  return say('ok',g.st==='COOLDOWN'?'Cooling down: the normal supply is back.':'Running, not connected: the normal supply is healthy.')}
 if(tag==='B'){const src=sourceOf(id),load=S.demand[src];
  if(kw<1)return say('battery',id===src?`Holding on battery with no load: ${Object.values(S.gen).some(g=>g.st==='RUNNING')?'the generators are carrying the blocks':'nothing is drawing from it'}.`:'Energized from battery, carrying no load.');
  const u=NODE[src].batt,min=(S.soc[src]/100*u.min*u.kw/load).toFixed(1);
  return say('battery',id===src?`Carrying load from battery, ${min} min remaining.`:`Running on battery from ${nm(src)}, ${min} min remaining.`)}
 // warnings
 if(n.type==='xfmr'&&S.fault[id])return say('warn','Temperature sensor failed: overheating would not be detected.');
 if(tag&&pct>WARN)return say('warn',`Loading at ${pct.toFixed(0)}% of rating, above the ${WARN}% warning limit.`);
 if(n.type==='xfmr'&&S.xf[id].wt>130)return say('warn',`Winding temperature is ${S.xf[id].wt.toFixed(0)} °C, above its 130 °C alarm limit.`);
 if(n.type==='ups'&&tag&&S.soc[id]<25)return say('warn',`Battery at ${S.soc[id].toFixed(0)}% charge, below 25%.`);
 if(n.type==='gen'){const x=S.gen[id];if(x.inhibit)return say('warn','Automatic start is disabled after a manual stop.');
  if(x.fuel<20)return say('warn',`Fuel at ${x.fuel.toFixed(0)}%, below 20%.`)}
 if(n.type==='it'&&H.t>27)return say('warn',`Hall temperature is ${H.t.toFixed(1)} °C, above the 27 °C limit.`);
 const out=tag&&TOPOLOGY.edges.find(e=>e.from===id&&S.br[e.id]==='tripped');
 if(out)return say('warn',`Outgoing breaker to ${nm(out.to)} is tripped.`);
 if(!tag){if(n.type==='gen')return say('ok',`Standing by. It starts if the normal supply to ${nm(b.pm)} is lost.`);
  if(n.type==='ups'&&!S.soc[id])return say('dead','No power. The battery is empty.');
  const w=why(id);return say('dead',w?`No power. ${cap1(w.text)}.`:'No power from any source.')}
 if(kw<1)return say('ok',`Energized from ${TAGNAME[tag].toLowerCase()} power, carrying no load.`);
 return say('ok',`Running normally on ${TAGNAME[tag].toLowerCase()} at ${kw.toFixed(0)} kW${r?` (${pct.toFixed(0)}% of rating)`:''}.`)}
// remember when each component and breaker entered its present state (fresh = it changed, rather than started so)
const STATEFUL=[...TOPOLOGY.nodes,...TOPOLOGY.edges.filter(e=>e.br)].map(x=>x.id);
function stamp(){if(S.dry)return;for(const id of STATEFUL){const k=now(id).kind+(S.br[id]||S.tag[id]||''),o=S.since[id];if(!o||o.k!==k)S.since[id]={k,t:S.t,fresh:!!o}}}
// events about a component include those of its breakers
function eventsFor(id){const ids=new Set([id,...TOPOLOGY.edges.filter(e=>e.from===id||e.to===id).map(e=>e.id)]);return S.events.filter(x=>x.ids.some(i=>ids.has(i)))}
/* Readings tab: tiles in groups, the most relevant group first. A bar appears only where the model has a limit. */
const LVL={HV:'High',MV:'Medium',LV:'Low',DC:'DC'};
const tile=(k,l,v,u='',bar)=>({k,l,v:String(v),u,bar});
const upTo=(v,max,warn,t)=>({pct:v/max*100,c:v>=max?'--state-fault':v>warn?'--sev-medium':'--accent',t});   // upper limit
const share=(pct,ok,t,c='--sev-medium')=>({pct,c:ok?'--accent':c,t});                                        // level out of 100
// cooling water, room conditions and building services, derived from S.cwA / S.hall / S.oat
function bmsTiles(n){const on=!!S.tag[n.id]&&!S.fault[n.id],A=S.cwA,H=S.hall.A,ret=A.sup+6*A.share,d=v=>v.toFixed(1),
 st=tile('bs','State',on?'RUNNING':'OFF'),f=(k,l,v,u)=>tile(k,l,on?v:'—',u),avail=k=>tile(k,'Cooling available',(A.cap*100).toFixed(0),'%',share(A.cap*100,A.cap>=1,'of design need'));
 switch(n.sub){
  case'acch':{const run=on&&!!S.tag.CHWP&&!S.fault.CHWP,p=run?A.share*100:0;return[tile('bs','State',run?'RUNNING':'OFF'),tile('cl','Load',p.toFixed(0),'%',share(p,true,'of chiller capacity')),f('chs','Leaving water',d(A.sup),'°C'),f('chr','Entering water',d(ret),'°C')]}
  case'secp':return[st,f('sp','Drive speed',(60+30*A.share).toFixed(0),'%')];
  case'ahuA':return[st,f('sa','Supply air',d(18+A.sup-14),'°C'),tile('ew','Entering water',d(A.sup),'°C')];
  case'tes':return[tile('soc','Cold charge',A.tes.toFixed(0),'%',share(A.tes,A.mode!=='DISCHARGE'&&A.mode!=='ISOLATED','full at 100%',A.mode==='ISOLATED'?'--state-fault':'--sev-medium')),tile('md','Mode',A.mode)];
  case'buf':case'airsep':return[tile('bt','Water temp',d(ret),'°C')];
  case'chm':return[tile('ru','Chillers',A.chillers?'RUNNING':'OFF'),avail('cp')];
  case'cdu':case'cahu':case'fwu':return[tile('fw','Water supply',d(A.sup),'°C'),avail('fc')];
  case'lds':return[tile('ls','Status',S.leak.A?'LEAK':'NORMAL')];
  case'env':case'hall':return[tile('ht','Hall temp',d(H.t),'°C',upTo(H.t,32,27,'warns above 27 °C, critical at 32 °C')),tile('hr','Hall humidity',H.rh.toFixed(0),'%RH'),tile('cv','Coil valve',(S.valve*100).toFixed(0),'%')];
  case'wss':return[tile('ot','Outside temp',d(S.oat),'°C')];
  case'chwp':case'chiller':case'doas':case'rtu':case'crac':case'vav':case'fcu':case'dss':case'wshp':case'ef':case'htrace':case'fire':case'aux':case'ctrl':case'pumphouse':return[st]}
 return[]}
// -> [[group name, tiles]]
function readings(id){const e=EDGE[id],groups=a=>a.filter(g=>g[1].length);
 if(e)return[['Breaker',[tile('st','Breaker',S.br[id].toUpperCase())]],['Load',[tile('kw','Power',S.ed[id].dir?S.ed[id].kw.toFixed(0):'0','kW')]],['Supply',[tile('lv','Voltage level',LVL[e.lvl])]]];
 const n=NODE[id],bt=bmsTiles(n);
 if(n.type==='bmsonly')return groups([[n.sub==='env'?'Room conditions':n.sub==='tes'?'Storage':n.sub==='lds'?'Detection':'Water',bt]]);
 const kw=S.m[id].kw,r=ratingOf(n),pct=r?kw/r*100:0,
  load=['Load',[tile('kw','Power',kw.toFixed(1),'kW'),...(r?[tile('ld','Loading',pct.toFixed(0),'%',upTo(pct,100,WARN,`of rating: warns above ${WARN}%`))]:[])]],
  supply=['Supply',[...(n.type==='util'?[tile('us','Status',S.util[id]?'ONLINE':'LOST')]:[]),tile('lv','Voltage level',LVL[n.lvl])]];
 if(n.type==='gen'){const g=S.gen[id];return[['Engine',[tile('gs','State',g.st),tile('fuel','Fuel',g.fuel.toFixed(1),'%',share(g.fuel,g.fuel>=20,'low below 20%')),tile('cool','Coolant',g.cool.toFixed(0),'°C'),tile('rpm','RPM',g.rpm.toFixed(0))]],load,supply]}
 if(n.type==='xfmr'){const x=S.xf[id];return[['Temperature',[S.fault[id]?tile('wt','Winding temp','—','sensor failed'):tile('wt','Winding temp',x.wt.toFixed(0),'°C',upTo(x.wt,150,130,'alarm at 130 °C, trips at 150 °C')),tile('ot','Oil temp',x.ot.toFixed(0),'°C')]],load,supply]}
 if(n.type==='ups'){const soc=S.soc[id],b=n.batt;return[['Battery',[tile('soc','Battery charge',soc.toFixed(1),'%',share(soc,soc>=25,'low below 25%','--state-fault')),
  tile('rt','Runtime left',kw>1?(soc/100*b.min*b.kw/kw).toFixed(1):'—','min'),tile('um','Mode',S.bRoot[id]?'ON BATTERY':S.tag[id]?'ONLINE':soc>0?'OFF':'EMPTY')]],load,supply]}
 if(n.type==='it')return[['Room conditions',bmsTiles({...n,sub:'hall'})],load,supply];
 if(n.type==='util')return[supply,load];
 return groups([['Operation',bt],load,supply])}
// "likely cause": the failure mode the knowledge file ties to this kind of event, if any
function hint(x){if(x.msg.startsWith('CLEARED'))return;
 for(const id of x.ids){const k=know(id),m=(k.alarmHints||[]).find(([re])=>new RegExp(re,'i').test(x.msg));if(m)return k.failureModes[m[1]]}}
/* Mini-map: the neighbourhood of a component, two steps each way, in columns from source (-2) to load (+2).
   Water-side components use the WATER links. The topology is static, so each layout is computed once. */
const HOOD=new Map();
function hood(id,cap=4){const key=id+':'+cap;if(HOOD.has(key))return HOOD.get(key);
 const water=NODE[id].type==='bmsonly',E=water?WATER.map(([a,b])=>({a,b,id:a+'~'+b})):TOPOLOGY.edges.map(e=>({a:e.from,b:e.to,id:e.id,bidir:e.bidir}));
 const col={[id]:0},step=(from,c)=>from.flatMap(x=>E.flatMap(l=>{const o=c<0?(l.b===x?l.a:l.bidir&&l.a===x?l.b:null):l.a===x&&!l.bidir?l.b:null;if(o===null||o in col)return[];col[o]=c;return[o]}));
 const near={'-1':step([id],-1),1:step([id],1)},cols={0:[id]},nodes=[],links=[];
 const far={'-2':step(near[-1],-2),2:step(near[1],2)};
 const linked=(x,list)=>list.findIndex(y=>E.some(l=>(l.a===x&&l.b===y)||(l.b===x&&l.a===y)));
 for(const c of[-1,1,-2,2]){const inner=cols[c-Math.sign(c)],all=Math.abs(c)===1?near[c]:far[c].filter(x=>linked(x,inner)>=0).sort((a,b)=>linked(a,inner)-linked(b,inner));
  cols[c]=all.slice(0,cap);const hidden=all.slice(cap),k=cols[c].length+(hidden.length?1:0);
  cols[c].forEach((x,i)=>nodes.push({id:x,col:c,i,k}));
  if(hidden.length){const more='more'+c;nodes.push({id:more,more:hidden.length,hidden,col:c,i:k-1,k});
   for(const y of inner)if(hidden.some(x=>linked(x,[y])>=0))links.push(c<0?{id:more,a:more,b:y}:{id:more,a:y,b:more})}}
 nodes.push({id,col:0,i:0,k:1});
 const shown=new Set(Object.values(cols).flat());
 for(const l of E){if(!shown.has(l.a)||!shown.has(l.b))continue;
  if(col[l.a]<col[l.b])links.push({id:l.id,a:l.a,b:l.b});else if(l.bidir&&col[l.a]>col[l.b])links.push({id:l.id,a:l.b,b:l.a})}
 const h={nodes,links,water};HOOD.set(key,h);return h}

/* "If it is lost": the same power engine, run on a copy of the present state with the component removed (a breaker: tripped) */
// run fn on a copy of the state; the real objects are put back untouched
function dryRun(fn){const real={...S};Object.assign(S,structuredClone({...real,events:[],rec:[]}),{dry:true});
 try{return fn()}finally{for(const k in S)if(!(k in real))delete S[k];Object.assign(S,real)}}
const SETTLE=30;   // s: long enough for a generator start and changeover
let lastImpact={};
// ponytail: one 30-tick dry run per redraw (about 10 ms), cached within a tick; throttle if high speeds ever stutter
function impact(id){const key=`${id} ${S.t} ${evId}`;if(lastImpact.key===key)return lastImpact.v;
 const e=EDGE[id],on=n=>!!S.tag[n.id],mine=Object.fromEntries(TOPOLOGY.nodes.map(n=>[n.id,on(n)&&n.load?loadKw(n):0])),
  powered=TOPOLOGY.nodes.filter(on).map(n=>n.id),itAll=byType('it').reduce((a,n)=>a+mine[n.id],0),
  down=powered.filter(x=>x!==id&&pathTo(x).includes(id)),was=new Set(TOPOLOGY.edges.filter(x=>S.ed[x.id].dir).map(x=>x.id)),
  carrying=e?!!S.ed[id].dir:!!S.tag[id],water=!e&&NODE[id].type==='bmsonly',{pumps,chillers}=S.cwA;
 const v=dryRun(()=>{
  if(e)S.br[id]='tripped';else{S.gone=id;if(S.gen[id])Object.assign(S.gen[id],{st:'STOPPED',inhibit:true,force:false})}
  const look=()=>{const dark=powered.filter(x=>!S.tag[x]),kw=dark.reduce((a,x)=>a+mine[x],0),it=dark.reduce((a,x)=>a+(NODE[x].type==='it'?mine[x]:0),0);
   return{lost:dark.filter(x=>x!==id),kw,it:itAll?Math.round(it/itAll*100):0}};
  solve();const immediate=look();for(let i=0;i<SETTLE;i++)simulate(S,1);const after=look(),by=new Set();
  for(const x of down){if(!S.tag[x])continue;const p=pathTo(x),src=p.at(-1);
   if(S.tag[x]==='B'&&S.demand[src]>=1){const b=NODE[src].batt;by.add(`${src==='BATT'?'main':NODE[src].name} battery (${Math.round(S.soc[src]/100*b.min*b.kw/S.demand[src])} min)`)}
   p.forEach((part,i)=>{const a=EDGE[part];if(a&&(a.alt||a.bidir||a.br==='open')&&!was.has(part))by.add(NODE[p[i+1]].name)})}
  const A=S.cwA,need=(S.demand.HALL||0)/NODE.HALL.load,
   cooling=need<.01?'':pumps&&!A.pumps?'The secondary pumps stop: no water reaches the data hall, so it starts heating.'
    :chillers&&!A.chillers?(A.tes>0?`The chillers stop: thermal storage covers the data hall for about ${Math.max(1,Math.round(A.tes/(CW.drain*need)))} min.`:'The chillers stop and thermal storage is already used up.'):'';
  return{immediate,after,by:[...by],cooling,view:{tag:S.tag,ed:S.ed,demand:S.demand,m:S.m,br:S.br}}});   // view = the copy as it ended up, for the preview
 const dark=down.filter(x=>v.after.lost.includes(x)),names=v.by.join(', ');
 v.backup=!carrying?'It carries no power now, so nothing further would be lost.'
  :!down.length?(v.after.kw?'No backup: its own load is lost.':'Nothing is fed through it, so no backup is needed.')
  :!dark.length?(names?`Backed up by ${names}${v.immediate.lost.length?', after a short interruption':''}.`:'Everything stays powered.')
  :names?`Partly backed up by ${names}; the rest loses power.`:'No backup: load is lost.';
 // alternates it provides but is not using now
 v.spare=e?[]:TOPOLOGY.edges.filter(x=>(x.alt||x.bidir||x.br==='open')&&!was.has(x.id)&&(x.from===id||(x.bidir&&x.to===id))).map(x=>NODE[x.from===id?x.to:x.from].name);
 v.water=water?WATER.filter(w=>w[0]===id).map(w=>NODE[w[1]].name):null;
 // Critical follows the state after backups act; any immediate interruption is at least Partial
 v.severity=water?'water':v.after.it||v.cooling?'critical':[v.immediate,v.after].some(r=>r.lost.length||r.kw)?'partial':'none';
 lastImpact={key,v};return v}
/* Incident report: fixed rules over the event records (S.rec) and the wiring. They never read the simulator's
   own state or what a scenario injected, only what a monitoring system would have seen. */
const CAUSES=new Set(['supply_lost','breaker_trip','breaker_open','breaker_fail','overload','leak','low_fuel','gen_estop','gen_inhibit','gen_manual','gen_fail_start','gen_fail_run','machine_fail','humidity_high','water_quality','speed_fail','valve_fail','cooling_maxed','filters_dirty','sensor_bad','comm_lost','air_filter','air_valve','fan_speed','damper_fail','fan_fail','compressor_fail','refrigerant_leak','unit_water','smoke_trip']);
// kinds one component can have several of at once (sensors, fans, circuits), so its alarm text tells them apart
const BY_NOTE=new Set(['sensor_bad','fan_fail','compressor_fail','refrigerant_leak','unit_water']);
// air units: what cools each room, itself first; the last two also need the chilled water
const AIR={VAV:['VAV','RTU'],CRAC:['CRAC'],RTU:['RTU'],DOAS:['DOAS'],AHU:['AHU'],FCU:['FCU']},ON_WATER=['AHU','FCU'];
// one record's identity
const recKey=r=>r.id+'|'+r.kind+(BY_NOTE.has(r.kind)&&r.note?'|'+r.note:'');
// what stops a generator from restoring its switchboard: part of the cause whenever that block is then short of power
const blockFaults=g=>[g+'|gen_estop',g+'|gen_inhibit',g+'|gen_fail_start',g+'|gen_fail_run',BLOCK[g].own+'|breaker_fail'];
const QUIET=60;   // s: an event this long after everything has ended starts a new incident
const CUTS=['breaker_trip','breaker_open','overtemp_trip'];
// the events cutting every normal supply path to a component; null if one path is intact (so power cannot explain it)
function blocked(id,on,seen=new Set()){
 if(on.has(id+'|supply_lost'))return[id+'|supply_lost'];
 // moving to or from the generator leaves a short gap: if nothing else explains it, the changeover does
 const gap=on.has(id+'|switched')?[id+'|changeover']:null;
 if(on.has(id+'|changeover'))return gap;   // a switchboard on its generator is supplied
 seen.add(id);
 const into=TOPOLOGY.edges.filter(e=>(e.to===id||(e.bidir&&e.from===id))&&NODE[e.from].type!=='gen'&&(e.br!=='open'||on.has(e.id+'|standby_closed')));
 const all=[];
 for(const e of into){const got=via(e,e.to===id?e.from:e.to,on,seen);if(!got)return gap;all.push(...got)}
 return into.length?all:gap}
function via(e,from,on,seen=new Set()){const cut=CUTS.map(k=>e.id+'|'+k).find(k=>on.has(k));return cut?[cut]:seen.has(from)?[]:blocked(from,on,seen)}
// the root causes of one effect, as cause keys (empty = not identified); `why` holds the causes of earlier effects
function explain(r,on,causes,why){
 const roots=keys=>new Set((keys||[]).flatMap(k=>causes.has(k)?[k]:[...why.get(k)||[]]));
 const cut=id=>{const lost=blocked(id,on),g=blockOf(id)?.[0];return lost&&g?[...lost,...blockFaults(g).filter(k=>on.has(k))]:lost||[]},
  broke=ids=>ids.map(i=>i+'|machine_fail').filter(k=>on.has(k)),
  faults=(ids,from=on)=>[...from].filter(([k,x])=>ids.includes(x.id)&&x.kind!=='sensor_bad'&&CAUSES.has(x.kind)).map(([k])=>k);
 switch(r.kind){
  case'overtemp_trip':return roots([EDGE[r.id].to+'|overload']);
  case'winding_high':return roots([r.id+'|overload']);
  case'gen_start':{if(on.has(r.id+'|gen_manual'))return roots([r.id+'|gen_manual']);const b=BLOCK[r.id];return roots(via(EDGE[b.main],b.from,on))}
  case'changeover':{const[gen,b]=Object.entries(BLOCK).find(([,b])=>b.pm===r.id);
   return roots(on.has(gen+'|gen_manual')?[gen+'|gen_manual']:via(EDGE[b.main],b.from,on))}
  // chillers short: they lost power or failed, or else the data hall is drawing more than they can remove
  case'tes_discharge':case'tes_empty':{const lost=[...['CH','CHWP'].flatMap(cut),...broke(['CH','CHWP'])];if(lost.length)return roots(lost);
   // a tank can run out after the chillers are back: it was drained by whatever started the discharge
   if(r.kind==='tes_empty'&&why.has('TES|tes_discharge'))return roots(['TES|tes_discharge']);
   // chillers restarting after an earlier stop in this incident wait out their restart delay: the stop's causes
   const restart=['CH|stopped','CHWP|stopped'].filter(k=>why.has(k));if(restart.length)return roots(restart);
   const b=BLOCK[blockOf('HALL')[0]],surge=b.from+'|overload';
   return roots(on.has(surge)?[surge]:(via(EDGE[b.main],b.from,on)||[]).filter(k=>k.endsWith('|overtemp_trip')))}
  case'no_flow':return roots([...cut('SECP'),...broke(['SECP'])]);
  // water loop: only a leak lowers its pressure, and the make-up pump (on the cooling switchboard) should cover it
  case'speed_fail':case'valve_fail':return roots(['CHM|comm_lost']);   // only reached during a cooling link loss (see diagnose)
  case'makeup_long':return roots(['LDS|leak'].filter(k=>causes.has(k)));   // also refilling after the leak has ended
  case'pressure_low':return roots([...['LDS|leak'].filter(k=>on.has(k)),...broke(['MUW']),...cut('SWBM')]);
  case'transfer_failed':case'interlock':{const[gen,b]=Object.entries(BLOCK).find(([,b])=>b.pm===r.id),stuck=[b.main,b.own].map(e=>e+'|breaker_fail');
   return roots((r.kind==='interlock'?stuck:[...stuck,...blockFaults(gen),...CUTS.flatMap(k=>[b.main+'|'+k,b.own+'|'+k])]).filter(k=>on.has(k)))}
  case'stopped':{const needs=['CH','CHWP'].includes(r.id)?['CH','CHWP']:[r.id];// very low loop pressure stops the pumps, and the chillers with them
   const dry=['CH','CHWP','SECP'].includes(r.id)&&on.has('ET|pressure_low')?['ET|pressure_low']:[];
   return roots([...needs.flatMap(cut),...broke(needs),...dry,...(AIR[r.id]?faults([r.id]):[])])}   // chillers and primary pumps stop together
  // a room on its own air unit: a fault there now, its power, or the chilled water; else what stopped it or failed earlier in this incident
  case'zone_hot':{const ids=AIR[r.id],water=ON_WATER.includes(r.id)?['TES|tes_empty','SECP|no_flow','SECP|stopped','ET|pressure_low'].filter(k=>why.has(k)):[],found=[...faults(ids),...ids.flatMap(cut),...water];
   return roots(found.length?found:[...ids.map(i=>i+'|stopped').filter(k=>why.has(k)),...faults(ids,causes)])}
  case'hall_hot':case'hall_critical':{const water=['TES|tes_discharge','TES|tes_empty','SECP|no_flow','SECP|stopped'].filter(k=>why.has(k)),now=water.filter(k=>on.has(k));
   const direct=[...broke(['SECP','CDU','CAHU','FWU']),...['SECP|speed_fail','HALL|valve_fail','HALL|filters_dirty'].filter(k=>on.has(k))];   // failed secondary pumps or data hall units, a stuck drive or valve, or clogged filters
   // stored cold water in use still cools the hall: it is to blame only when nothing in the hall is failing
   const found=[...(now.length?now:water).filter(k=>!(direct.length&&k==='TES|tes_discharge')),...direct];if(found.length)return roots(found);
   // nothing is wrong with the cooling and a hall sensor alarm came with it: a false reading
   const sensor=[...on].filter(([k,x])=>k.startsWith('HALL|sensor_bad')&&r.t-x.t<2).map(([k])=>k);if(sensor.length)return roots(sensor);
   // every machine runs and the coil valve is fully open: cooling is short of the heat, cause unseen
   return roots(['HALL|cooling_maxed'].filter(k=>on.has(k)))}
  default:return roots(cut(r.id))}}   // power_lost, no_voltage, on_battery, battery_low, battery_empty
// records split into incidents
function incidents(rec){const open=new Set(),out=[];
 rec.forEach((r,i)=>{if(!out.length||(r.on&&!open.size&&r.t-rec[i-1].t>QUIET))out.push([]);open[r.on?'add':'delete'](recKey(r));out.at(-1).push(r)});return out}
// -> {records (latest incident), groups: [{causes, effects}] by first cause, unknown: effects with no cause found}
// causes that explain the same effect form one group (a joint cause); otherwise they are separate problems
function diagnose(rec){
 const records=incidents(rec).at(-1)||[],on=new Map(),causes=new Map(),why=new Map(),effects=[],unknown=[];
 for(const r of records){const k=recKey(r);
  for(const[x,at]of on)if(x.endsWith('|switched')&&r.t-at.t>SETTLE)on.delete(x);
  if(r.kind==='changeover')on.set(r.id+'|switched',r);
  if(!r.on){on.delete(k);continue}
  on.set(k,r);
  // speed and valve readings freeze while the cooling data link is lost, so their alarms then say nothing about the drive or valve
  if(CAUSES.has(r.kind)&&!((r.kind==='speed_fail'||r.kind==='valve_fail')&&on.has('CHM|comm_lost'))){if(!causes.has(k))causes.set(k,r);
   // a generator or its breaker failing while its block is already without power: that is why the power stays off
   for(const[other,x]of on){const g=x.kind==='power_lost'&&blockOf(x.id)?.[0];if(g&&blockFaults(g).includes(k))why.get(other)?.add(k)}
   continue}
  if(r.kind==='standby_closed')continue;   // an action: it appears in the timeline only
  const c=explain(r,on,causes,why);
  if(c.size){why.set(k,c);effects.push({r,c})}else unknown.push(r)}
 let groups=[...causes.keys()].map(k=>({keys:new Set([k]),effects:[]}));
 for(const{r,c}of effects){const hit=groups.filter(g=>[...c].some(k=>g.keys.has(k))),g=hit[0];
  for(const other of hit.slice(1)){other.keys.forEach(k=>g.keys.add(k));g.effects.push(...other.effects)}
  groups=groups.filter(x=>!hit.slice(1).includes(x));g.effects.push(r)}
 const order=r=>records.indexOf(r);
 // a fully open valve that explained nothing is not a problem of its own: another cause covered the heat
 groups=groups.filter(g=>g.effects.length||[...g.keys].some(k=>!k.endsWith('|cooling_maxed')));
 return{records,unknown,groups:groups.map(g=>({causes:[...g.keys].map(k=>causes.get(k)).sort((a,b)=>order(a)-order(b)),effects:g.effects.sort((a,b)=>order(a)-order(b))}))
  .sort((a,b)=>order(a.causes[0])-order(b.causes[0]))}}
const thing=id=>NODE[id]?.name||`Breaker ${NODE[EDGE[id].from].name} → ${NODE[EDGE[id].to].name}`;
// the diagnosis in words; null when nothing has been recorded
function report(rec){const d=diagnose(rec),K=globalThis.KNOWLEDGE;if(!d.records.length)return null;
 const label=r=>`${thing(r.id)}: ${K.events[r.kind].label}${r.note?` (${r.note})`:''}`,line=r=>({t:clockAt(r.t),text:label(r)+(r.on?'':' ended'),id:r.id});
 const open=new Set();for(const r of d.records)open[r.on?'add':'delete'](recKey(r));
 const live=r=>open.has(recKey(r));
 const groups=d.groups.map(g=>({t:clockAt(g.causes[0].t),title:g.causes.map(label).join(' and '),active:[...g.causes,...g.effects].some(live),
  causes:g.causes.map(r=>({...line(r),...K.causes[r.kind],active:live(r)})),effects:g.effects.map(line)}));
 const plain=[...d.groups.flatMap(g=>[`At ${clockAt(g.causes[0].t)}: ${[...new Set(g.causes.map(r=>K.causes[r.kind].plain))].join(' ')}`,
   // a hall alarm traced only to a sensor must not be told as a real overheating
   ...new Set(g.effects.map(r=>/^hall_/.test(r.kind)&&g.causes.every(c=>c.kind==='sensor_bad')?'The computer room temperature alarm may be false, because a sensor reading is wrong.':K.events[r.kind].plain))]),
  d.records.some(r=>r.kind==='power_lost')?d.records.some(r=>r.kind==='power_lost'&&live(r))?'The computers still have no power.':'':'No loss of computer power was recorded.',
  d.unknown.length?`The cause of ${d.groups.length?'some events':'these events'} was not identified.`:'',
  d.records.some(r=>r.kind==='comm_lost')?'Some events may be missing or late, because a data link was lost.':'',
  open.size?'The site is not yet back to normal.':'Every recorded event has ended.'].filter(Boolean);
 return{plain,groups,unknown:d.unknown.map(line),timeline:d.records.map(line)}}
