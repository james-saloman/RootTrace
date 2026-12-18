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
const AV=pick('AHU','Op_AHU_ValveManual','Op_AHU_ValveSet',`50 + 12 * ${sw(9000)}`),AF=pick('AHU','Op_AHU_FanManual','Op_AHU_FanSet',`60 + 4 * ${sw(7000)}`),
 VD=pick('VAV','Op_VAV_DamperManual','Op_VAV_DamperSet',`83 + 8 * ${sw(11000)}`),RD=pick('RTU','Op_RTU_DamperManual','Op_RTU_DamperSet',`67 + 8 * ${sw(13000)}`);
const LIVE={HALL_ValvePct:VALVE,'LOOP_HALL.OutPct':VALVE,HALL_Temp:`22 + (80 - ${VALVE}) * 0.06`,
 HALL_TempA_C:`22.1 + (80 - ${VALVE}) * 0.06`,HALL_TempB_C:`21.9 + (80 - ${VALVE}) * 0.06`,HALL_TempC_C:`22 + (80 - ${VALVE}) * 0.06`,
 // building air side: the loops' outputs swing, and what they control follows (closing a valve or damper warms what it serves)
 AHU_ValvePct:AV,'LOOP_AHU_VALVE.OutPct':AV,AHU_SatC:`14 + (50 - ${AV}) * 0.24`,AHU_FanPct:AF,'LOOP_AHU_FAN.OutPct':AF,AHU_StaticPct:`100 * (${AF} / 60) * (${AF} / 60)`,
 VAV_DamperPct:VD,'LOOP_VAV.OutPct':VD,VAV_ZoneC:`22 + (83 - ${VD}) * 0.06`,
 RTU_DamperPct:RD,'LOOP_RTU.OutPct':RD,RTU_ZoneC:`24 + 1.2 * ${sw(15000)}`,RTU_MixC:`18 + (67 - ${RD}) * 0.1`,I_RTU_Comp_Running:`{[default]PLC/RTU/RTU_ZoneC} > 24.2`,O_RTU_Comp_Run:`{[default]PLC/RTU/RTU_ZoneC} > 24.2`};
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
    return e?{...rest,valueSource:'expr',expression:e}:{...rest,valueSource:'memory',value:t.name==='Op_HALL_ValveSet'?50:v}});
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
