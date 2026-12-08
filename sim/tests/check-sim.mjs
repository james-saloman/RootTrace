// Self-check for the component catalogue and the power + cooling model in index.html:  node sim/tests/check-sim.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
new Function(readFileSync(new URL('../data/componentKnowledge.js',import.meta.url),'utf8'))();   // sets globalThis.KNOWLEDGE
const src=html.slice(html.indexOf('const TOPOLOGY=(()=>{'),html.indexOf('3. 3D SCENE BUILDER')).replace(/\/\* =+\s*$/,'');
const sim=new Function('tokHex','getToken','toast','refresh',src+';return{TOPOLOGY,NODE,EDGE,know,feeds,LEVEL,now,hood,eventsFor,tripBreaker,record,diagnose,report,CAUSES,impact,readings,hint,TOUR,WATER,S,resetState,simulate,toggleUtil,scenBoth,scenBess,flipTrip,scenOverload,scenLeak,scenFault,faultOf,MECHIN,CHFEED}')(()=>0,()=>'',()=>{},()=>{});
const {TOPOLOGY:T,NODE,TOUR,S}=sim,run=sec=>{for(let i=0;i<sec;i++)sim.simulate(S,1)},tags=(...ids)=>ids.map(i=>S.tag[i]||'-').join('');

// every component is explained and is a stop on a guided tour
assert.equal(new Set(T.nodes.map(n=>n.id)).size,T.nodes.length,'duplicate node id');
for(const e of T.edges)assert.ok(NODE[e.from]&&NODE[e.to],'dangling edge '+e.id);
// knowledge: every type written in full (no silent fallback), short sentences, acronyms spelled out before use
const K=globalThis.KNOWLEDGE,types=new Set([...T.nodes.map(n=>n.sub||n.type),'breaker']);
const CATS='source distribution protection conversion backup mechanical monitoring load'.split(' ');
assert.deepEqual(Object.keys(K.types).filter(t=>!types.has(t)),[],'knowledge for a type that does not exist');
assert.deepEqual(Object.keys(K.instances).filter(i=>!NODE[i]),[],'override for a missing component');
for(const t of types){const k=K.types[t];assert.ok(k,'no knowledge for type '+t);
 for(const f of['oneLiner','whatItDoes','whyItIsUsed','roleInSystem','ifLost'])assert.ok(k[f],`${t}: ${f} missing`);
 assert.ok(CATS.includes(k.category),t+': category');
 for(const f of['failureModes','whatToWatch'])assert.ok(k[f]?.length>=2&&k[f].length<=3,`${t}: ${f} needs 2-3 items`);
 for(const f of['whatItDoes','whyItIsUsed'])assert.ok(!/\.\s/.test(k[f]),`${t}: ${f} is one sentence`)}
for(const [id,k] of [...Object.entries(K.types),...Object.entries(K.instances),...Object.entries(K.causes),...Object.entries(K.events),['generic',K.generic]]){
 const known=new Set((k.acronym||K.types[NODE[id]?.sub||NODE[id]?.type]?.acronym||'').split(/\W+/));
 for(const text of['oneLiner','rating','whatItDoes','whyItIsUsed','roleInSystem','ifLost','failureModes','whatToWatch','note','plain','cause','check','fix','prevent'].flatMap(f=>k[f]||[])){
  for(const sentence of text.split(/(?<=\.)\s/))assert.ok(sentence.split(/\s+/).length<=20,`${id}: over 20 words: ${sentence}`);
  for(const [m,a] of text.matchAll(/\(?\b([A-Z]{2,})\b/g)){if(m[0]==='(')known.add(a);assert.ok(known.has(a),`${id}: spell out ${a} first: ${text}`)}}}
for(const n of T.nodes)assert.ok(sim.know(n.id).whatItDoes);
assert.equal(sim.know('nope').category,'protection');   // unknown ids are treated as breakers
assert.deepEqual([sim.LEVEL.UA,sim.LEVEL.MVSB,sim.LEVEL.HALL,sim.LEVEL.GENI],[0,2,14,undefined]);
const toured=new Set([...TOUR.power,...TOUR.water]);
assert.deepEqual([...toured].filter(i=>!NODE[i]),[],'tour names a missing node');
assert.deepEqual(T.nodes.filter(n=>!toured.has(n.id)).map(n=>n.id),[],'not on any tour');
for(const w of sim.WATER)assert.ok(NODE[w[0]]&&NODE[w[1]],'bad water link '+w);

const normal=()=>{sim.resetState();run(120)},PM=['SWBI','SWBM','SWBB'],GN=['GENI','GENM','GENB'];
normal();
assert.deepEqual(T.nodes.filter(n=>!S.tag[n.id]&&n.type!=='bmsonly'&&n.type!=='gen').map(n=>n.id),[],'dead node in normal state');
assert.equal(S.cwA.mode,'NORMAL');assert.ok(S.hall.A.t<23);

// inspector feeds: which supply is active, which is standing by
const states=(id,side='in')=>sim.feeds(id)[side].map(l=>(side==='in'?l.from:l.to)+':'+l.state).join(' ');
assert.equal(states('SWBI'),'TXI:active GENI:standby');assert.equal(states('UPSIN'),'MVSA:active MVSB:standby');
assert.equal(states('MVSA'),'SUBA:active MVSB:standby');assert.equal(states('MVSA','out'),'PQM:active UPSIN:active');
assert.equal(states('UPSOUT'),'UPSTXU:active UPSIN:standby');
sim.toggleUtil('UA');run(2);assert.equal(states('UPSIN'),'MVSA:dead MVSB:active');
normal();sim.flipTrip('TXI-SWBI');assert.equal(states('SWBI'),'TXI:tripped GENI:standby');
normal();sim.flipTrip('RMUI-TXI');run(15);assert.equal(states('SWBI'),'TXI:open GENI:active');assert.equal(states('TXI'),'RMUI:tripped');normal();

// "Now" sentences, highest priority first
const is=(id,kind,re)=>{const v=sim.now(id);assert.equal(v.kind,kind,`${id}: ${v.text}`);assert.match(v.text,re,id)};
is('SWBI','ok',/^Running normally on utility at \d+ kW\.$/);is('TXI','ok',/\(\d+% of rating\)/);is('GENI','ok',/Standing by/);is('TIE','ok',/standby path/);is('TES','ok',/In service|Recharg/);
sim.scenBoth();sim.simulate(S,0);is('BATT','battery',/^Carrying load from battery, [\d.]+ min remaining/);is('SWBI','transfer',/from battery to Data hall generator, \d s remaining/);
run(15);is('SWBI','backup',/on generator because both utilities were lost at 08:0/);is('GENI','backup',/^Supplying Data hall switchboard/);is('BATT','battery',/no load: the generators/);
assert.ok(S.since.SWBI.fresh&&S.t-S.since.SWBI.t<15);
normal();sim.tripBreaker('RMUI-TXI');is('TXI','fault',/tripped 0 s ago \(overcurrent\).*without power/);is('RMUI-TXI','fault',/^Tripped/);is('SWBI','dead',/breaker from Data hall ring main unit to Data hall transformer tripped/);
is('RMUI','warn',/Outgoing breaker/);run(2);is('SWBI','transfer',/No power until then/);run(15);is('SWBI','backup',/breaker from .* tripped at/);
assert.ok(sim.eventsFor('TXI').some(e=>/RMUI-TXI TRIPPED/.test(e.msg)));assert.ok(sim.eventsFor('UA').length===0);sim.toggleUtil('UA');assert.equal(sim.eventsFor('UA').length,1);
normal();sim.scenOverload();sim.simulate(S,0);is('TXI','warn',/% of rating, above the 85% warning limit/);
normal();
for(const x of [...T.nodes,...T.edges.filter(e=>e.br)])assert.ok(sim.now(x.id).text.length>5,x.id);

// mini-map layout: selected in the middle, two columns each way, at most four per column plus "+N more"
for(const n of T.nodes){const h=sim.hood(n.id),ids=new Set(h.nodes.map(x=>x.id));assert.equal(h.nodes.find(x=>x.id===n.id).col,0);assert.equal(ids.size,h.nodes.length,n.id);
 for(const x of h.nodes)assert.ok(Math.abs(x.col)<=2&&x.i<x.k&&x.k<=5,n.id);for(const l of h.links)assert.ok(ids.has(l.a)&&ids.has(l.b),n.id+' '+l.id)}
const column=(id,c)=>sim.hood(id).nodes.filter(x=>x.col===c).map(x=>x.more?'+'+x.more:x.id).sort().join(' ');
assert.equal(column('SWBI',-1),'GENI TXI');assert.equal(column('SWBI',-2),'RMUI');assert.equal(column('SWBI',1),'BUSW');assert.equal(column('SWBI',2),'HALL');
assert.equal(column('DP',1),'+2 DSS FCU RP VAV');assert.equal(column('SWBB',2).split(' ')[0],'+5');assert.equal(column('MVSA',-1),'MVSB SUBA');
assert.equal(sim.hood('SWBI'),sim.hood('SWBI'),'layout memoized');

// "If it is lost": a dry run that matches a hand trace and leaves the live state alone
normal();const frozen=JSON.stringify(S),hit=id=>sim.impact(id),ids=a=>[...a].sort().join(' ');
for(const x of [...T.nodes,...T.edges.filter(e=>e.br)])assert.ok(['none','partial','critical','water'].includes(hit(x.id).severity),x.id);
assert.equal(JSON.stringify(S),frozen,'dry run changed the live state');
let v=hit('BUSW');assert.equal(ids(v.after.lost),'HALL');assert.equal(v.after.it,100);assert.equal(v.severity,'critical');assert.equal(v.backup,'No backup: load is lost.');
assert.ok(Math.abs(v.after.kw-S.demand.HALL)<1);
v=hit('TXI');assert.equal(ids(v.immediate.lost),'BUSW HALL SWBI');assert.equal(v.immediate.it,100);assert.deepEqual(v.after.lost,[]);assert.equal(v.backup,'Backed up by Data hall generator, after a short interruption.');assert.equal(v.severity,'partial');   // interrupted, then restored
assert.equal(hit('CONVIN').severity,'none');
v=hit('DP');assert.equal(ids(v.after.lost),'DSS FCU FIRE HTRACE RP VAV WSHP');assert.ok(v.after.kw>75&&v.after.kw<100,'DP kW '+v.after.kw);   // 20+30+15+9+12+1 demo kW
assert.equal(v.severity,'partial');assert.equal(v.after.it,0);
v=hit('CH');assert.match(v.cooling,/storage covers the data hall for about [45] min/);assert.equal(v.severity,'critical');assert.ok(v.after.kw>300);
v=hit('SECP');assert.match(v.cooling,/no water reaches/);
v=hit('UA');assert.equal(ids(v.after.lost),'MVSA PQM SUBA');assert.equal(v.severity,'partial');assert.equal(v.backup,'Partly backed up by Main switchgear B; the rest loses power.');
v=hit('GENI');assert.equal(v.severity,'none');assert.deepEqual(v.spare,['Data hall switchboard']);
v=hit('PQM');assert.equal(v.severity,'none');
v=hit('UPSOUT');assert.match(v.backup,/^Partly backed up by .*generator/);assert.equal(v.after.it,0);
v=hit('TXM-SWBM');assert.ok(v.after.lost.includes('SWBM')&&v.after.lost.includes('CH'));assert.equal(v.severity,'critical');assert.match(v.backup,/Cooling UPS battery \(\d+ min\)/);
v=hit('TES');assert.equal(v.severity,'water');assert.ok(v.water.length===4);
const pv=hit('BUSW').view;assert.ok(!pv.tag.HALL&&!pv.tag.BUSW&&S.tag.HALL==='U'&&S.ed['BUSW-HALL'].dir);
assert.equal(hit('TXM').view.tag.SWBM,'G');assert.equal(S.br['GENM-SWBM'],'open');assert.equal(JSON.stringify(S),frozen);
sim.toggleUtil('UB');sim.toggleUtil('UA');sim.simulate(S,0);const dark=JSON.stringify(S);hit('BATT');hit('GENI');assert.equal(JSON.stringify(S),dark);normal();

// Readings: the most relevant group first; bars only where the model has a limit
const groups=id=>sim.readings(id).map(g=>g[0]).join(),bars=id=>sim.readings(id).flatMap(g=>g[1]).filter(t=>t.bar).map(t=>t.k).join();
normal();assert.equal(groups('BATT'),'Battery,Load,Supply');assert.equal(groups('TXI'),'Temperature,Load,Supply');assert.equal(groups('GENI'),'Engine,Load,Supply');assert.equal(groups('UA'),'Supply,Load');assert.equal(groups('SWBI-BUSW'),'Breaker,Load,Supply');
assert.equal(bars('SWBI'),'');assert.equal(bars('BATT'),'soc,ld');assert.equal(bars('TXI'),'wt,ld');assert.equal(bars('GENI'),'fuel,ld');
for(const x of [...T.nodes,...T.edges.filter(e=>e.br)])for(const [,list] of sim.readings(x.id))for(const t of list)assert.ok(!/undefined|NaN/.test(t.v+t.u+(t.bar?t.bar.pct+t.bar.t:'')),x.id+' '+t.k);
// Alarm hints come from the failure modes, and only where one explains the event
for(const [t,k] of Object.entries(K.types))for(const [re,i] of k.alarmHints||[])assert.ok(new RegExp(re)&&k.failureModes[i],t+' alarm hint');
const cause=(id,re)=>{const x=sim.eventsFor(id).find(x=>re.test(x.msg));assert.ok(x,id+' no event '+re);return sim.hint(x)};
sim.scenOverload();run(300);assert.equal(cause('TXI',/ALARM TXI overload/),K.types.xfmr.failureModes[0]);assert.equal(cause('TXI',/TRIPPED \(transformer/),K.types.breaker.failureModes[0]);
const [over,clear]=['ALARM','CLEARED'].map(w=>sim.eventsFor('TXI').find(x=>x.msg.startsWith(w+' TXI overload')).msg);assert.equal(clear.replace('CLEARED','ALARM'),over);   // a clear quotes what was raised
normal();S.gen.GENI.fuel=10;run(1);assert.equal(cause('GENI',/low fuel/),K.types.gen.failureModes[1]);
normal();sim.tripBreaker('RMUI-TXI');assert.equal(cause('TXI',/TRIPPED \(overcurrent/),K.types.breaker.failureModes[0]);
normal();sim.flipTrip(sim.CHFEED,'chiller feeder fault');run(700);assert.equal(cause('CH',/TRIPPED/),undefined);assert.equal(cause('HALL',/high temperature/),K.types.hall.failureModes[1]);assert.equal(cause('TES',/discharging/),undefined);
sim.flipTrip(sim.CHFEED);run(900);assert.equal(cause('HALL',/CLEARED HALL high/),undefined);normal();

// one utility lost: the other carries everything
sim.toggleUtil('UA');run(5);assert.equal(tags(...PM,'HALL'),'UUUU');

// both lost: battery bridges with no gap, then generators take over; restore returns to utility
sim.toggleUtil('UB');sim.simulate(S,0);assert.equal(tags('HALL','CH','SECP'),'BBB');
run(15);assert.equal(tags(...PM,'HALL','CH'),'GGGGG');
for(const g of GN)assert.equal(S.gen[g].st,'RUNNING',g);
sim.scenBoth();run(20);assert.equal(tags(...PM,'HALL'),'UUUU');
for(const g of GN)assert.equal(S.gen[g].st,'STOPPED',g);

// battery UPS fault -> generators -> bypass restores utility -> repair
normal();sim.scenBess();run(2);assert.equal(tags('HALL'),'-');run(10);assert.equal(tags('HALL'),'G');
sim.scenBess();run(20);assert.equal(tags(...PM,'HALL'),'UUUU');
sim.scenBess();run(5);assert.equal(S.br['UPSIN-UPSOUT'],'open');assert.equal(tags('HALL'),'U');

// cooling switchboard / chiller feeder lost: UPS keeps pumps on, storage carries the hall, then it heats; restore recharges
for(const [feed,pumps] of [[sim.MECHIN,'B'],[sim.CHFEED,'U']]){
 normal();sim.flipTrip(feed);run(60);assert.equal(tags('CH','SECP'),'-'+pumps);assert.equal(S.cwA.mode,'DISCHARGE');assert.ok(S.hall.A.t<23);
 run(300);assert.equal(S.cwA.mode,'ISOLATED');run(300);assert.ok(S.hall.A.t>32,'hall '+S.hall.A.t);
 sim.flipTrip(feed);run(30);assert.equal(S.cwA.mode,'RECHARGE');run(900);assert.equal(S.cwA.mode,'NORMAL');assert.ok(S.hall.A.t<23)}

// overload trips the data hall transformer feeder and its generator takes over
normal();sim.scenOverload();run(300);assert.equal(S.br['RMUI-TXI'],'tripped');assert.equal(tags('SWBI'),'G');

// Incident report: the correct first cause for every scenario, with no effect left unexplained
for(const k of sim.CAUSES)for(const f of['plain','cause','check','fix','prevent'])assert.ok(K.causes[k]?.[f]?.length,`cause text ${k}.${f}`);
const incident=(act,sec=900)=>{normal();act();run(sec);return sim.diagnose(S.rec)},
 found=d=>d.groups.map(g=>g.causes.map(r=>r.id+' '+r.kind).sort().join(' + ')),followed=(d,i=0)=>new Set(d.groups[i].effects.map(r=>r.kind));
const expect=(name,d,causes,...effects)=>{assert.deepEqual(found(d),causes,name);assert.deepEqual(d.unknown,[],name+': unexplained');
 for(const k of effects)assert.ok(followed(d).has(k),`${name}: no effect ${k}, got ${[...followed(d)]}`);
 for(const e of d.records)assert.ok(K.events[e.kind],'no name for event '+e.kind)};
normal();assert.equal(sim.report(S.rec),null,'report in normal state');
expect('one utility',incident(()=>sim.toggleUtil('UA')),['UA supply_lost']);
assert.equal(followed(sim.diagnose(S.rec)).size,0,'one utility lost has no effect');
const both=['UA supply_lost + UB supply_lost'];
expect('both utilities',incident(sim.scenBoth),both,'on_battery','gen_start','changeover');
expect('battery UPS fault',incident(sim.scenBess,60),['UPSTXU-UPSOUT breaker_trip'],'gen_start','changeover','power_lost');
expect('cooling switchboard',incident(()=>sim.flipTrip(sim.MECHIN,'switchboard fault'),2000),[sim.MECHIN+' breaker_trip'],'on_battery','tes_discharge','tes_empty','no_flow','hall_critical');
expect('chiller feeder',incident(()=>sim.flipTrip(sim.CHFEED,'chiller feeder fault')),[sim.CHFEED+' breaker_trip'],'tes_discharge','tes_empty','hall_hot');
expect('overload',incident(sim.scenOverload,300),['TXI overload'],'winding_high','overtemp_trip','gen_start','changeover','power_lost');
expect('leak',incident(()=>sim.scenLeak()),['LDS leak']);
// an empty battery without input stays empty (it used to recharge from nothing and flicker every second)
normal();sim.flipTrip(sim.MECHIN,'x');run(2000);assert.equal(S.soc.UPSM,0);assert.equal(S.rec.filter(r=>r.id==='UPSM'&&r.kind==='battery_empty').length,1);
// restoring adds no new cause and nothing unexplained
for(const[name,act,back]of[['both',sim.scenBoth,sim.scenBoth],['switchboard',()=>sim.flipTrip(sim.MECHIN,'x'),()=>sim.flipTrip(sim.MECHIN)]]){
 normal();act();run(600);const before=found(sim.diagnose(S.rec));back();run(900);expect('restore '+name,sim.diagnose(S.rec),before)}
// two faults at once stay separate, each with its own effects
let d=incident(()=>{sim.scenBoth();sim.scenLeak()});expect('utilities and leak',d,[...both,'LDS leak']);assert.equal(d.groups[1].effects.length,0);
d=incident(()=>{sim.flipTrip(sim.CHFEED,'chiller feeder fault');sim.scenOverload()},300);expect('chiller feeder and overload',d,[sim.CHFEED+' breaker_trip','TXI overload'],'tes_discharge');
assert.ok(followed(d,1).has('overtemp_trip')&&!followed(d,1).has('tes_discharge')&&!followed(d,0).has('overtemp_trip'));
// a feeder trip during a utility outage is not blamed on the utilities
normal();sim.scenBoth();run(60);sim.flipTrip(sim.CHFEED,'chiller feeder fault');run(600);d=sim.diagnose(S.rec);
expect('outage then feeder',d,[...both,sim.CHFEED+' breaker_trip']);assert.ok(followed(d,1).has('tes_discharge')&&!followed(d,0).has('tes_discharge'));
// battery UPS: fault, bypass, repair leaves one cause
normal();sim.scenBess();run(60);sim.scenBess();run(60);sim.scenBess();run(120);expect('bypass and repair',sim.diagnose(S.rec),['UPSTXU-UPSOUT breaker_trip']);
// a generator switched off by hand is a joint cause when the data hall then loses power
d=incident(()=>{Object.assign(S.gen.GENI,{inhibit:true});sim.record('GENI','gen_inhibit');sim.scenBoth()},2500);
assert.ok(found(d)[0].includes('GENI gen_inhibit')&&found(d)[0].includes('UA supply_lost'),found(d).join(' | '));assert.deepEqual(d.unknown,[]);
// equipment faults. Set before anything is wrong, they record nothing
for(const id of['GENI','GENI-SWBI']){normal();sim.scenFault(id);run(300);assert.equal(S.rec.length,0,id+' idle')}
const NOGEN=['GENI gen_fail_start'],STUCK=['GENI-SWBI breaker_fail'];
for(const[id,cause]of[['GENI',NOGEN[0]],['GENI-SWBI',STUCK[0]]]){
 // utilities lost: first cause is the supply; the fault is separate while the battery still covers the data hall
 d=incident(()=>{sim.scenFault(id);sim.scenBoth()},60);expect(id+' early',d,[...both,cause]);
 assert.equal(S.tag.HALL,'B');assert.equal(S.tag.SWBM,'G');assert.equal(sim.now(id).kind,'fault');assert.match(sim.faultOf(id)[0],/^FAILED/);
 // battery empty: now they are one joint cause, supply first
 run(2400);d=sim.diagnose(S.rec);assert.equal(d.groups.length,1,found(d).join(' | '));assert.ok(found(d)[0].includes(cause)&&found(d)[0].includes('UA supply_lost'));
 assert.equal(d.groups[0].causes[0].kind,'supply_lost');assert.ok(followed(d).has('power_lost')&&followed(d).has('battery_empty'));assert.deepEqual(d.unknown,[]);
 // repair: the generator takes over, then utility power returns and everything ends
 sim.scenFault(id);run(60);assert.equal(S.tag.HALL,'G',id+' repaired');sim.scenBoth();run(900);assert.equal(S.tag.HALL,'U');assert.equal(sim.report(S.rec).plain.at(-1),'Every recorded event has ended.')}
// a start that is overdue stops counting down
normal();sim.scenFault('GENI');sim.scenBoth();run(7);assert.ok(!/remaining/.test(sim.now('GENI').text+sim.now('SWBI').text.replace(/battery.*remaining/,'')),sim.now('SWBI').text);
// data hall already dark: a generator that then fails joins the cause
d=incident(()=>{sim.scenFault('GENI');sim.scenBess()},60);assert.equal(d.groups.length,1,found(d).join(' | '));assert.equal(d.groups[0].causes[0].kind,'breaker_trip');
assert.ok(found(d)[0].includes(NOGEN[0]));assert.deepEqual(d.unknown,[]);
// a breaker stuck closed on the generator keeps the board on generator power
normal();sim.scenBoth();run(30);sim.scenFault('GENI-SWBI');sim.scenBoth();run(120);assert.equal(S.tag.SWBI,'G');assert.deepEqual(sim.diagnose(S.rec).unknown,[]);
sim.scenFault('GENI-SWBI');run(30);assert.equal(S.tag.SWBI,'U');
// machines
for(const id of['CHWP','CH'])expect(id+' fails',incident(()=>sim.scenFault(id),2000),[id+' machine_fail'],'tes_discharge','tes_empty','hall_hot');
expect('SECP fails',incident(()=>sim.scenFault('SECP')),['SECP machine_fail'],'no_flow','hall_hot');
assert.equal(S.demand.SECP,0);assert.equal(sim.now('SECP').kind,'fault');sim.scenFault('SECP');run(900);assert.equal(S.cwA.mode,'NORMAL');assert.equal(sim.report(S.rec).plain.at(-1),'Every recorded event has ended.');
// a failed sensor hides the temperature: no trip
d=incident(()=>{sim.scenFault('TXI');sim.scenOverload()},300);expect('sensor and overload',d,['TXI sensor_bad','TXI overload']);assert.ok(followed(d,1).has('tes_discharge'));
assert.equal(S.br['RMUI-TXI'],'closed');assert.ok(!d.records.some(r=>r.kind==='winding_high'));is('TXI','warn',/sensor failed/);assert.ok(sim.readings('TXI')[0][1][0].v==='—');
sim.scenFault('TXI');run(60);assert.equal(S.br['RMUI-TXI'],'tripped');
// data link lost: nothing from the cooling side until it returns, and the report says so
d=incident(()=>{sim.scenFault('CHM');sim.scenFault('CHWP')},600);expect('data link',d,['CHM comm_lost']);assert.equal(d.records.length,1);assert.ok(S.hall.A.t>27,'the plant still overheats');
assert.ok(sim.report(S.rec).plain.some(t=>/missing or late/.test(t)));
sim.scenFault('CHM');run(5);d=sim.diagnose(S.rec);expect('data link back',d,['CHM comm_lost','CHWP machine_fail']);assert.ok(followed(d,1).has('hall_hot'));
// every scenario's cause has a likely-cause hint or its own text
normal();sim.scenFault('GENI');sim.scenBoth();run(30);cause('GENI',/failed to start/);assert.equal(cause('GENI',/failed to start/),K.types.gen.failureModes[0]);
// honest: an effect with no cause on record is reported as not identified
d=sim.diagnose([{t:1,id:'CHWP',kind:'machine_fail',on:true},{t:2,id:'CH',kind:'stopped',on:true}]);assert.deepEqual(d.unknown,[],'failed pumps explain stopped chillers');
d=sim.diagnose([{t:1,id:'CH',kind:'machine_fail',on:true},{t:6,id:'CHWP',kind:'stopped',on:true}]);assert.deepEqual(d.unknown,[],'a failed chiller explains stopped primary pumps');
const hot=gap=>sim.diagnose([{t:1,id:'HALL',kind:'sensor_bad',on:true},{t:1+gap,id:'HALL',kind:'hall_hot',on:true}]).unknown.length;
assert.equal(hot(.1),0,'a sensor reading high explains the hall alarm that comes with it');assert.equal(hot(60),1,'an old sensor fault does not');
const told=sim.report([{t:1,id:'HALL',kind:'sensor_bad',on:true},{t:1.1,id:'HALL',kind:'hall_hot',on:true}]).plain.join(' ');
assert.ok(/may be false/.test(told)&&!/became too warm/.test(told),'a sensor fault is not told as a hot room');
// changeovers leave a short gap: effects just after the planned return are traced to the outage, later ones are not
const ret=gap=>sim.diagnose([[1,'UA','supply_lost'],[1,'UB','supply_lost'],[10,'SWBM','changeover'],[20,'UA','supply_lost',false],[20,'UB','supply_lost',false],[50,'SWBM','changeover',false],[50+gap,'SWBM','no_voltage'],[50+gap,'CHWP','stopped']].map(([t,id,kind,on=true])=>({t,id,kind,on})));
assert.deepEqual(ret(2).unknown,[]);assert.equal(ret(40).unknown.length,2);
d=sim.diagnose([[1,'CHWP','machine_fail'],[5,'TES','tes_discharge'],[9,'CHWP','machine_fail',false],[12,'TES','tes_empty']].map(([t,id,kind,on=true])=>({t,id,kind,on})));assert.deepEqual(d.unknown,[],'tank empty after the repair');
d=sim.diagnose([[1,'TXM-SWBM','breaker_fail'],[2,'SWBM','transfer_failed'],[2,'SWBM','interlock']].map(([t,id,kind])=>({t,id,kind,on:true})));assert.deepEqual(d.unknown,[],'a stuck incomer explains the failed changeover');
assert.equal(sim.diagnose([{t:1,id:'SWBM',kind:'interlock',on:true}]).unknown.length,1);
d=sim.diagnose([{t:1,id:'SECP',kind:'machine_fail',on:true},{t:2,id:'HALL',kind:'hall_hot',on:true}]);assert.deepEqual(d.unknown,[],'failed secondary pumps explain a hot hall');
d=sim.diagnose([{t:1,id:'HALL',kind:'power_lost',on:true}]);assert.deepEqual([d.groups.length,d.unknown.length],[0,1]);
assert.ok(sim.report([{t:1,id:'HALL',kind:'power_lost',on:true}]).plain.some(t=>/not identified/.test(t)));
normal();sim.scenLeak();run(5);sim.scenLeak();run(5);assert.equal(sim.report(S.rec).plain.at(-1),'Every recorded event has ended.');
// a quiet gap after everything ended starts a new incident
normal();sim.scenLeak();run(5);sim.scenLeak();run(200);sim.flipTrip(sim.CHFEED,'chiller feeder fault');run(30);expect('new incident',sim.diagnose(S.rec),[sim.CHFEED+' breaker_trip']);
// the words: first cause, plain summary, whether it is still active; a dry run records nothing
const n0=S.rec.length;sim.impact('BUSW');assert.equal(S.rec.length,n0,'dry run recorded events');
const text=sim.report(S.rec);assert.match(text.plain[0],/^At 08:\d\d:\d\d: A protective switch opened/);assert.equal(text.plain.at(-1),'The site is not yet back to normal.');
assert.ok(text.groups[0].active&&/chiller feeder fault/.test(text.groups[0].title));
for(const s of text.plain)for(const part of s.split(/(?<=\.)\s/))assert.ok(part.split(/\s+/).length<=20,'long sentence: '+part);
console.log(`ok: ${T.nodes.length} components, ${T.edges.length} connections`);
