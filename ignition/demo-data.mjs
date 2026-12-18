// Preview without a controller: turns the generated PLC tags into memory tags holding the values of a settled run of the
// stand-in interpreter, and copies them into a running gateway. Never writes into gateway/ of the repo.
// Usage: node ignition/demo-data.mjs <container> [gateway-url]     (the project's real tags return with a gateway reset: docker compose down -v)
import {readdirSync,readFileSync,writeFileSync,mkdirSync,cpSync,mkdtempSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DEMO} from '../plc/src/demo.mjs';
import {load as interp} from '../plc/src/interp.mjs';
import {LOOPS as AIR_LOOPS} from '../plc/src/air.mjs';

const [container,url='http://localhost:8081']=process.argv.slice(2);
if(!container)throw new Error('usage: node ignition/demo-data.mjs <container> [gateway-url]');
const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'gateway/config/resources/core/ignition/tag-definition/default/PLC');
const {s,scan}=interp(DEMO);for(let i=0;i<18000;i++)scan();   // 30 min of 100 ms scans: the loops settle
const out=mkdtempSync(join(tmpdir(),'demo-tags-'));
let n=0;
// moving values: the valve swings slowly in automatic and follows Op_HALL_ValveSet in manual; the hall temperature follows the valve (closing it warms the hall)
const H='{[default]PLC/HALL/';
const VALVE=`if(${H}Op_HALL_ValveManual}, ${H}Op_HALL_ValveSet}, 55 + 20 * sin(toMillis(now(0)) / 12000))`;
const sw=(t,k)=>`sin(toMillis(now(0)) / ${t})`;
const pick=(c,man,set,auto)=>`if({[default]PLC/${c}/${man}}, {[default]PLC/${c}/${set}}, ${auto})`;
// building air side: the loops' outputs swing about their settled value, and what they control follows
const AIR={};
for(const l of AIR_LOOPS.filter(l=>l.fb)){const mid=s[l.name+'Pct'],e=pick(l.comp,`Op_${l.name}Manual`,`Op_${l.name}Set`,`${mid.toFixed(1)} + 5 * ${sw(7000+600*l.name.length)}`);
 AIR[l.name]={e,mid};AIR[l.name+'Pct']=AIR[`LOOP_${l.name}.OutPct`]=e}
const follow=(value,loop,gain)=>`${s[value].toFixed(1)} + (${AIR[loop].mid.toFixed(1)} - ${AIR[loop].e}) * ${gain}`;   // opening it lowers the value (gain > 0)
const LIVE={HALL_ValvePct:VALVE,'LOOP_HALL.OutPct':VALVE,HALL_Temp:`22 + (80 - ${VALVE}) * 0.06`,
 HALL_TempA_C:`22.1 + (80 - ${VALVE}) * 0.06`,HALL_TempB_C:`21.9 + (80 - ${VALVE}) * 0.06`,HALL_TempC_C:`22 + (80 - ${VALVE}) * 0.06`,
 ...Object.fromEntries(Object.entries(AIR).filter(([,v])=>typeof v==='string')),
 ...Object.fromEntries([['AHU_SatC','AHU_Valve',.15],['AHU_RoomC','AHU_Fan',.04],['FCU_SatC','FCU_Valve',.15],['FCU_RoomC','FCU_Fan',.04],['RTU_MatC','RTU_OaDamper',-.08],['RTU_StaticPct','RTU_Fan',-3],
  ['VAV_FlowPct','VAV_Damper',-1],['VAV_ZoneC','VAV_Damper',.06],['DOAS_RoomDpPct','DOAS_Fan',-3]].map(([v,l,g])=>[v,follow(v,l,g)]))};
const walk=(dir,rel)=>{
 for(const f of readdirSync(dir)){const p=join(dir,f);
  if(statSync(p).isDirectory()){mkdirSync(join(out,rel,f),{recursive:true});walk(p,join(rel,f))}
  else if(f==='tags.json'){
   const parts=rel.split('/'),device=parts.length>=2?s[parts.at(-1)]:undefined;   // PLC/comp/DEVICE/tags.json
   const tags=JSON.parse(readFileSync(p,'utf8')).map(t=>{
    let v=parts.length>=2&&typeof device==='object'?device[t.name]:s[t.name];
    if(t.dataType==='Boolean')v=!!v;else if(typeof v==='boolean')v=+v;
    if(v===undefined||typeof v==='object')return t;
    n++;const{opcServer,opcItemPath,...rest}=t,e=LIVE[(parts.length>=2&&typeof device==='object'?parts.at(-1)+'.':'')+t.name];
    return e?{...rest,valueSource:'expr',expression:e}:{...rest,valueSource:'memory',value:/^Op_.*Set$/.test(t.name)?50:v}});
   writeFileSync(join(out,rel,f),JSON.stringify(tags,null,1))}
  else cpSync(p,join(out,rel,f))}};
mkdirSync(join(out,'PLC'));walk(root,'PLC');
const dest=`/usr/local/bin/ignition/data/config/resources/core/ignition/tag-definition/default`;
const owner=execFileSync('docker',['exec',container,'stat','-c','%u:%g',dest]).toString().trim();   // the gateway user must own what it reads
execFileSync('docker',['exec','-u','root',container,'rm','-rf',dest+'/PLC']);
execFileSync('docker',['cp',join(out,'PLC'),`${container}:${dest}/`]);
execFileSync('docker',['exec','-u','root',container,'chown','-R',owner,dest+'/PLC']);
console.log(`${n} tags now hold dummy values`);
const key=(readFileSync(join(here,'.env'),'utf8').match(/^IGNITION_API_KEY=(.*)$/m)||[])[1];
const r=await fetch(url+'/data/api/v1/scan/config',{method:'POST',headers:{'X-Ignition-API-Token':'deploy:'+key}});
console.log('scan',r.status);
