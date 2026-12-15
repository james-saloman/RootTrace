// The tags the SCADA system may see, as an Ignition tag tree.
// Fault injection (Sim_), plant simulation (P_) and internal tags are deliberately left out.
import {DEMO,ALARMS} from '../plc/src/demo.mjs';
import {FIXES,folderName} from './fixes.mjs';

const aoiOf=Object.fromEntries(DEMO.aois.map(a=>[a.name,a]));
const POINTS=DEMO.tags.flatMap(t=>{
 if(!['input','output','command','value','device'].includes(t.kind))return[];
 const base={tag:t.name,comp:folderName(t.comp)};
 if(t.kind==='device')return aoiOf[t.type].params.filter(p=>p[2]==='out')
  .map(([member,type,,desc])=>({...base,member,type,doc:`${t.desc}: ${desc}`}));
 return[{...base,type:t.type,doc:t.desc}];
}).filter(p=>['BOOL','DINT','REAL'].includes(p.type)&&!p.tag.startsWith('SOE'))
 .map(p=>({...p,path:p.member?`${p.tag}.${p.member}`:p.tag,alarm:p.member==='Active'?ALARMS.find(a=>a.tag===p.tag):undefined}));

const PRIORITY={1:'Critical',2:'High',3:'Medium',4:'Low'};
const DATATYPE={BOOL:'Boolean',DINT:'Int4',REAL:'Float4'};
const atomic=p=>({name:p.member||p.tag,tagType:'AtomicTag',valueSource:'opc',dataType:DATATYPE[p.type],tagGroup:'plc',
 // the device in Ignition is named plc
 opcServer:'Ignition OPC UA Server',opcItemPath:`ns=1;s=[plc]${p.path}`,documentation:p.doc,
 ...(p.tag.endsWith('_Beat')?{}:{historyEnabled:true,historyProvider:'history',
  // store every change: the default compression for decimals holds a single step back until the next one
  historicalDeadbandStyle:'Discrete'}),
 ...(p.alarm?{alarms:[{name:p.alarm.id,label:p.alarm.desc,displayPath:p.alarm.desc,mode:'Equality',setpointA:1,priority:PRIORITY[p.alarm.pri]}]}:{})});

// folders: PLC / component / tag, or PLC / component / device / member
export const TREE={};
for(const p of POINTS){
 const path=['PLC',p.comp,...(p.member?[p.tag]:[])];
 let node=TREE;for(const name of path)node=(node[name]??={});
 (node._tags??=[]).push(atomic(p));
}
// not from the controller: the incident reports that the report service stores (report.mjs --watch).
// One row even when there is no incident, so the screen can tell whether the service is running.
((TREE.PLC.Report??={})._tags??=[]).push({name:'List',tagType:'AtomicTag',valueSource:'db',dataType:'DataSet',tagGroup:'Default',datasource:'db',executionMode:'FixedRate',executionRate:5000,
 query:`select coalesce(r.id,0) as id, r.started, r.state, coalesce(r.headline,'No incident to explain.') as headline, r.confidence, r.data_window, r.summary, r.advice, r.followed, r.timeline, f.verdict, extract(epoch from now()-s.checked)::int as age from rca_status s left join rca_reports r on true left join lateral (select concat(verdict, ' (', username, ', ', to_char(at at time zone 'UTC','YYYY-MM-DD HH24:MI'), ' UTC)', ' ' || nullif(note,'')) as verdict from rca_feedback where report_id=r.id order by at desc limit 1) f on true order by r.id desc`});
// fixes the agent proposed in the last 24 hours (fixes.mjs), for the Report screen's approval panel.
// What the approver reads is worked out here from tag, value and clears (what the gateway acts on), never from the
// row's stored action, expected and undo text: that is whatever was inserted with the proposal
const sql=s=>`'${s.replaceAll("'","''")}'`;
// writing 0 undoes what the description says, so say so: "taken out of service ... write 0" read as the opposite
const COMMAND=`case when value then '' else 'Reverse of: ' end || case tag ${Object.entries(FIXES).map(([k,f])=>`when ${sql(k)} then ${sql(f.what)}`).join(' ')} else 'Not an allowed command' end || ' (' || tag || '): write ' || value::int`;
const EXPECTED=`'"' || coalesce((select displaypath from alarm_events a where split_part(split_part(a.source,'/alm:',2),':',1)=f.clears and a.displaypath<>'' limit 1), f.clears) || '" clears'`;
const UNDO=`case when tag='Op_Reset' then 'Nothing to undo: the command clears itself.' else 'Write ' || (1-value::int) || ' to ' || tag || ', as a new approved fix.' end`;
TREE.PLC.Report._tags.push({name:'Fixes',tagType:'AtomicTag',valueSource:'db',dataType:'DataSet',tagGroup:'Default',datasource:'db',executionMode:'FixedRate',executionRate:2000,
 query:`select id, to_char(proposed_at at time zone 'UTC','MM-DD HH24:MI:SS') as proposed, report_id, ${COMMAND} as action, ${EXPECTED} as expected, cause, evidence, confidence, ${UNDO} as undo, status, coalesce(decided_by,'') as decided_by, coalesce(result,'') as result from rca_fixes f where proposed_at > now() - interval '24 hours' order by id desc`});
// path used by screens, for example PLC/UA/UA_VoltPct
export const TAG_PATHS=new Set([...POINTS.map(p=>['PLC',p.comp,p.tag,...(p.member?[p.member]:[])].join('/')),'PLC/Report/List','PLC/Report/Fixes']);
