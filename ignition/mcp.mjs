// Read-only MCP (Model Context Protocol) server: tools an AI agent uses to investigate a stored incident.
//   node ignition/mcp.mjs           serve over stdio (registered in .mcp.json at the repository root)
//   node ignition/mcp.mjs --check   no database: check the tools never show the fault simulation
// The agent never writes SQL: each tool runs one fixed query in a read-only transaction, with checked inputs.
// It never connects to the controller, and never shows Sim_ or P_ tags, the plant simulation or the fault list.
// ponytail: read-only by transaction setting; on a site, give it a database login that can only read.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {DEMO,ALARMS,AOIS,tags} from '../plc/src/demo.mjs';

const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
new Function(read('../sim/data/componentKnowledge.js'))();
const K=globalThis.KNOWLEDGE,html=read('../sim/index.html');
// only the topology: the rest of that file holds the diagnosis rules
const {TOPOLOGY,WATER}=new Function('tokHex','getToken',html.slice(html.indexOf('const TOPOLOGY=(()=>{'),html.indexOf('const WATER='))+
 html.slice(html.indexOf('const WATER='),html.indexOf(';',html.indexOf('const WATER='))+1)+';return{TOPOLOGY,WATER}')(()=>0,()=>'');
const NODE=Object.fromEntries(TOPOLOGY.nodes.map(n=>[n.id,n]));

const HIDDEN=/\bSim_|\bP_[A-Z]|(^|\/)(sim|p)_/i;
const CONTROL=DEMO.programs.find(p=>p.name==='P_Control').routines.flatMap(r=>r.rungs.map(([what,code])=>({routine:r.name,what,code})))
 .filter(r=>!HIDDEN.test(r.code));

function psql(sql){
 return execFileSync('docker',['compose','exec','-T','-e','PGOPTIONS=-c default_transaction_read_only=on','db','psql','-U','ignition','-d','ignition','--csv','-v','ON_ERROR_STOP=1','-c',sql],
  {cwd:new URL('.',import.meta.url),encoding:'utf8',maxBuffer:1<<26}).trim()}
const rows=csv=>csv.split('\n').slice(1).filter(Boolean);
const ok=(v,re,what)=>{if(typeof v==='number')v=String(v);if(typeof v!=='string'||!re.test(v))throw new Error(`${what}: not accepted: ${JSON.stringify(v)}`);return v};
const ID=/^\d{1,16}$/,TIME=/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d{1,3})?)?$/,NAME=/^[A-Za-z0-9_-]{1,40}$/,PATH=/^[a-z0-9_\/.-]{1,120}$/;
const ms=t=>Date.parse(t.replace(' ','T')+'Z');
const window=id=>{const w=rows(psql(`select data_window from rca_reports where id=${ok(id,ID,'id')}`))[0];
 if(!w)throw new Error('no incident '+id);const[a,b]=w.match(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/g);return[a,b]};
const ALARM=Object.fromEntries(ALARMS.map(a=>[a.id,a]));
// what each stored value is, from the PLC tag descriptions; a renamed tag keeps its history under its old name
const DESC=Object.fromEntries(tags.filter(t=>!HIDDEN.test(t.name)).map(t=>[t.name.toLowerCase(),t.desc]));
DESC.hall_tempc='Data hall temperature used for control and alarms (its name until 2026-12-09; now hall_temp)';
const describe=p=>{const[,tag,member]=p.split('/').slice(1),d=DESC[tag];return d?`${p}  ${d}${member?` (${member})`:''}`:p};

const TOOLS={
 list_incidents:{desc:'Stored incidents, newest first: id, start, state, and the time of their first and last alarm (UTC).',
  args:{limit:['number','How many, default 10']},
  run:({limit=10})=>psql(`select id, started, state, data_window from rca_reports order by id desc limit ${Math.max(1,Math.min(50,+limit|0))}`)},
 incident_alarms:{desc:'Every alarm raised or cleared during one incident, from 30 s before its first alarm to 30 s after its last, with the component, meaning and the PLC designer\'s class (cause or symptom: a guess, check it). Alarms less than 0.75 s apart can be stored in either order.',
  args:{id:['string','Incident id from list_incidents']},required:['id'],
  run:({id})=>{const[a,b]=window(id);
   const out=rows(psql(`select to_char(eventtime,'YYYY-MM-DD HH24:MI:SS.MS'), eventtype, source from alarm_events where eventtype in (0,1) and eventtime between timestamp '${a}' - interval '30 seconds' and timestamp '${b}' + interval '30 seconds' order by eventtime, id`))
    .map(l=>{const[t,type,src]=l.split(','),name=src.split('/alm:')[1]?.split(':')[0],x=ALARM[name]||{};return[t,type==='0'?'ON':'off',name,x.comp||'',x.cls||'',`"${x.desc||''}"`].join(',')});
   return['time_utc,state,alarm,component,class,meaning',...out].join('\n')}},
 list_values:{desc:'The stored values (trends) of one component, as paths for read_values. Component ids are those in the alarms, such as HALL, CH, TXM_SWBM.',
  args:{component:['string','Component id']},required:['component'],
  run:({component})=>{const c=ok(component,NAME,'component').toLowerCase().replace('-','_');
   return rows(psql(`select distinct tagpath from sqlth_te where tagpath like 'plc/${c}/%' order by 1`)).filter(p=>!/\/al_|\/(newalm|unacked)$/.test(p)&&!HIDDEN.test(p)).map(describe).join('\n')||'No stored values for '+component}},
 read_values:{desc:'Stored values over a time window (UTC). History stores changes only: no row means no change. Look from several minutes before the first alarm. At most 2000 rows; use every_seconds to thin noisy values.',
  args:{paths:['array','Paths from list_values'],start:['string','UTC, YYYY-MM-DD HH:MM:SS'],end:['string','UTC'],every_seconds:['number','Keep at most one value per path in this many seconds']},required:['paths','start','end'],
  run:({paths,start,end,every_seconds=0})=>{
   if(typeof paths==='string')paths=paths.split(/[\s,]+/).filter(Boolean);   // a list written as one string
   if(!Array.isArray(paths)||!paths.length||paths.length>10)throw new Error('paths: give a list of 1 to 10 paths from list_values');
   for(const p of paths){ok(p,PATH,'path');if(HIDDEN.test(p))throw new Error('path not available: '+p)}
   const s=ms(ok(start,TIME,'start')),e=ms(ok(end,TIME,'end'));if(!(e>s)||e-s>86400e3)throw new Error('the window must be positive and at most 24 hours');
   const tables=rows(psql(`select pname from sqlth_partitions where end_time>${s} and start_time<${e}`)).filter(t=>/^\w+$/.test(t));
   if(!tables.length)return'No history for that window';
   const got=rows(psql(tables.map(t=>`select d.t_stamp, t.tagpath, coalesce(d.floatvalue, d.intvalue) as v from ${t} d join sqlth_te t on t.id=d.tagid where d.dataintegrity=192 and d.t_stamp between ${s} and ${e} and t.tagpath in (${paths.map(p=>`'${p}'`)})`).join(' union all ')+' order by 1'));
   const keep=thin(got.map(l=>l.split(',')),every_seconds*1000).map(([t,p,v])=>`${new Date(+t).toISOString().slice(0,23).replace('T',' ')},${p},${(+v).toFixed(3).replace(/\.?0+$/,'')}`);
   return['time_utc,path,value',...keep.slice(0,2000)].join('\n')+(keep.length>2000?`\n(${keep.length-2000} more rows: narrow the window or thin with every_seconds)`:'')}},
 connections:{desc:'What feeds a component and what it feeds: power (with breakers, and whether a breaker is normally open) and chilled water.',
  args:{component:['string','Component id, such as SWBM or CH']},required:['component'],
  run:({component})=>{const id=ok(component,NAME,'component'),n=NODE[id];if(!n)throw new Error('unknown component '+id);
   const e=x=>`${x.from} (${NODE[x.from].name}) -> ${x.to} (${NODE[x.to].name})${x.tap?'':`, breaker ${x.from}_${x.to}${x.br==='open'?' normally open':''}`}`;
   return[`${id}: ${n.name}`,'Power in:',...TOPOLOGY.edges.filter(x=>x.to===id).map(e),'Power out:',...TOPOLOGY.edges.filter(x=>x.from===id).map(e),
    'Water from: '+(WATER.filter(([,b])=>b===id).map(([a])=>a).join(', ')||'none'),'Water to: '+(WATER.filter(([a])=>a===id).map(([,b])=>b).join(', ')||'none')].join('\n')}},
 equipment_notes:{desc:'What a kind of equipment does, how it fails and what to watch.',
  args:{component:['string','Component id']},required:['component'],
  run:({component})=>{const id=ok(component,NAME,'component'),n=NODE[id];if(!n)throw new Error('unknown component '+id);
   return JSON.stringify({...(K.types[n.sub]||K.types[n.type]||K.generic),...(K.instances?.[id]||{})},null,1)}},
 control_logic:{desc:'The PLC control logic: the rungs that use a tag, an alarm\'s condition, or an add-on instruction (A_Motor, A_Breaker, A_Analog, A_Alarm, A_Loop, A_Generator, A_Transfer, A_Watchdog).',
  args:{name:['string','A tag, alarm or add-on instruction name']},required:['name'],
  run:({name})=>{const t=ok(name,/^[A-Za-z0-9_.]{1,60}$/,'name').replace(/^AL_/,'').replace(/\.Active$/,'');if(HIDDEN.test(t))throw new Error('not available: '+name);
   const aoi=AOIS.find(a=>a.name===t);if(aoi)return JSON.stringify({desc:aoi.desc,params:aoi.params,rungs:aoi.rungs},null,1);
   const al=ALARM[t],base=t.split('.')[0],re=new RegExp(`\\b${base}\\b`);
   const used=CONTROL.filter(r=>re.test(r.code)).slice(0,60).map(r=>`[${r.routine}] ${r.what}: ${r.code}`);
   return[...(al?[`Alarm ${t} (${al.cls}, priority ${al.pri}): "${al.desc}" when ${al.when}, after ${al.delay} ms`]:[]),...used].join('\n')||'Nothing uses '+name}},
 rules_answer:{desc:'The fixed rules\' report on an incident. Write your own conclusion first and pass it here: the answer is given only then.',
  args:{id:['string','Incident id'],my_conclusion:['string','Your conclusion: root cause, chain and confidence']},required:['id','my_conclusion'],
  run:({id,my_conclusion})=>{if(typeof my_conclusion!=='string'||my_conclusion.trim().length<200)throw new Error('write your full conclusion first (200 characters or more)');
   return psql(`select headline, confidence, followed from rca_reports where id=${ok(id,ID,'id')}`)}}};

// at most one value per path in each `every` ms, but always the value held before a quiet stretch: it may hold for minutes
function thin(rows,every){if(!(every>0))return rows;
 const next=new Map(),last={};for(let i=rows.length-1;i>=0;i--){next.set(i,last[rows[i][1]]);last[rows[i][1]]=+rows[i][0]}
 const kept={};return rows.filter(([t,p],i)=>{const keep=!(p in kept)||t-kept[p]>=every||next.get(i)===undefined||next.get(i)-t>=every;if(keep)kept[p]=+t;return keep})}
const tool=name=>({name,description:TOOLS[name].desc,inputSchema:{type:'object',properties:Object.fromEntries(Object.entries(TOOLS[name].args).map(([k,[type,description]])=>[k,type==='array'?{type,items:{type:'string'},description}:{type,description}])),required:TOOLS[name].required||[]}});

if(process.argv.includes('--check')){
 for(const r of CONTROL)assert.ok(!HIDDEN.test(r.code),r.what);
 assert.ok(CONTROL.length>500&&CONTROL.some(r=>r.code.includes('A_Loop(LOOP_SECP')),'control logic is there');
 assert.ok(!JSON.stringify(TOPOLOGY.nodes).includes('Sim_'));
 const logic=n=>TOOLS.control_logic.run({name:n});
 assert.match(logic('AL_HALL_TempDiff'),/Data hall sensors disagree/);assert.match(logic('HALL_Temp'),/A_Loop/);assert.match(logic('A_Motor'),/rungs/);
 for(const bad of['Sim_Leak','P_Temp','Sim_Enable'])assert.throws(()=>logic(bad),/not available/);
 assert.throws(()=>TOOLS.read_values.run({paths:['plc/site/sim_enable'],start:'2026-01-01 00:00:00',end:'2026-01-01 01:00:00'}),/not available/);
 assert.throws(()=>TOOLS.incident_alarms.run({id:'1; drop table x'}),/not accepted/);
 assert.throws(()=>TOOLS.read_values.run({paths:'plc/hall/hall_temp, plc/site/sim_enable',start:'2026-01-01 00:00:00',end:'2026-01-01 01:00:00'}),/not available/);   // a string list is read too
 assert.throws(()=>TOOLS.rules_answer.run({id:'1',my_conclusion:'short'}),/conclusion first/);
 // seen in scoring: a step 0.5 s after a kept value, then no change for minutes. The step must survive thinning
 assert.deepEqual(thin([[0,'s',70],[500,'s',25],[380000,'s',100]],30000).map(r=>r[2]),[70,25,100]);
 assert.equal(thin([...Array(100)].map((_,i)=>[i*1000,'s',i]),30000).length,5);
 assert.match(describe('plc/hall/hall_tempc'),/used for control/);assert.match(describe('plc/hall/ai_hall_tempa/pv'),/sensor A.*\(pv\)/);
 assert.match(TOOLS.connections.run({component:'CH'}),/SWBM/);assert.match(TOOLS.equipment_notes.run({component:'CH'}),/failureModes/);
 assert.ok(Object.keys(TOOLS).every(n=>tool(n).inputSchema.required.every(r=>r in TOOLS[n].args)));
 console.log(`ok: ${Object.keys(TOOLS).length} tools, ${CONTROL.length} control rungs, no simulation exposed`);process.exit(0)}

/* ---------- MCP over stdio: one JSON-RPC message per line ---------- */
const send=m=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n');
createInterface({input:process.stdin}).on('line',line=>{
 let m;try{m=JSON.parse(line)}catch{return send({id:null,error:{code:-32700,message:'parse error'}})}
 if(m.id===undefined)return;   // notifications need no answer
 const {method,params={}}=m;
 if(method==='initialize')return send({id:m.id,result:{protocolVersion:params.protocolVersion||'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'roottrace',version:'1.0.0'}}});
 if(method==='ping')return send({id:m.id,result:{}});
 if(method==='tools/list')return send({id:m.id,result:{tools:Object.keys(TOOLS).map(tool)}});
 if(method==='tools/call'){const t=TOOLS[params.name];
  if(!t)return send({id:m.id,error:{code:-32602,message:'unknown tool '+params.name}});
  const args=params.arguments||{},missing=(t.required||[]).filter(k=>args[k]===undefined);
  if(missing.length)return send({id:m.id,result:{content:[{type:'text',text:`missing: ${missing.map(k=>`${k} (${t.args[k][1]})`).join(', ')}. Arguments: ${Object.keys(t.args).join(', ')}`}],isError:true}});
  try{return send({id:m.id,result:{content:[{type:'text',text:t.run(args)}]}})}
  catch(e){return send({id:m.id,result:{content:[{type:'text',text:String(e.stderr||e.message).trim()}],isError:true}})}}
 send({id:m.id,error:{code:-32601,message:'unknown method '+method}})});
