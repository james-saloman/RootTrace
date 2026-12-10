// The tags the SCADA system may see, as an Ignition tag tree.
// Fault injection (Sim_), plant simulation (P_) and internal tags are deliberately left out.
import {DEMO,ALARMS} from '../plc/src/demo.mjs';

const aoiOf=Object.fromEntries(DEMO.aois.map(a=>[a.name,a]));
export const folderName=comp=>comp.replace('-','_')||'Site';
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
// fixes the agent proposed in the last 24 hours (fixes.mjs), for the Report screen's approval panel
TREE.PLC.Report._tags.push({name:'Fixes',tagType:'AtomicTag',valueSource:'db',dataType:'DataSet',tagGroup:'Default',datasource:'db',executionMode:'FixedRate',executionRate:2000,
 query:`select id, to_char(proposed_at at time zone 'UTC','MM-DD HH24:MI:SS') as proposed, report_id, action, expected, cause, evidence, confidence, undo, status, coalesce(decided_by,'') as decided_by, coalesce(result,'') as result from rca_fixes where proposed_at > now() - interval '24 hours' order by id desc`});
// path used by screens, for example PLC/UA/UA_VoltPct
export const TAG_PATHS=new Set([...POINTS.map(p=>['PLC',p.comp,p.tag,...(p.member?[p.member]:[])].join('/')),'PLC/Report/List','PLC/Report/Fixes']);
