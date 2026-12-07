// Writes the ready-made Ignition setup into ignition/gateway/ and checks it:  node ignition/build.mjs
// gateway/ mirrors Ignition's data folder; setup.sh copies it in. Edit the sources, not the output.
import {writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {TREE,TAG_PATHS} from './tags.mjs';
import {VIEWS,PAGE_CONFIG,PAGES,used} from './screens.mjs';

const ROOT=new URL('gateway/',import.meta.url);
rmSync(ROOT,{recursive:true,force:true});
const out=(path,value)=>{const url=new URL(path,ROOT);mkdirSync(new URL('./',url),{recursive:true});writeFileSync(url,JSON.stringify(value,null,1)+'\n')};
const meta=(scope,files,attributes={})=>({scope,version:1,restricted:false,overridable:true,files,attributes});
// Ignition ignores some resources without a UUID; derive a stable one from the name
const uuid=key=>createHash('sha256').update(key).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*/,'$1-$2-4$3-8$4-$5');
const resource=(type,name,config)=>{const dir=`config/resources/core/${type}/${name}/`;
 out(dir+'config.json',config);out(dir+'resource.json',meta('A',['config.json'],{uuid:uuid(type+'/'+name),enabled:true}))};

/* ---------- first-install defaults ---------- */
// Ignition refuses a core folder with content but no manifest, and then skips these defaults, so they are written here
out('config/resources/core/config-mode.json',{title:'Core',description:'Core collection of locally managed Gateway configuration resources',enabled:true,inheritable:true,parent:'external'});
const everyone={securityLevels:[],type:'AllOf'};
resource('ignition/tag-provider','default',{profile:{allowBackfill:false,enableTagReferenceStore:true,type:'STANDARD'},
 settings:{defaultDatasourceName:null,editPermissions:everyone,readOnly:false,readPermissions:everyone,valuePersistence:'Database',writePermissions:everyone}});
const tagGroup=(name,rate)=>resource('ignition/tag-group/default',name,{config:{mode:'Direct',oneShot:false,opcDataMode:'Subscribed',optWriteTimeout:60000,optWrites:false,rate,readAfterWrite:false}});
tagGroup('Default',1000);tagGroup('Default Historical',10000);
for(const type of['tag-definition','tag-type-definition'])out(`config/resources/core/ignition/${type}/default/unary-resource.json`,meta('G',[],{config:{}}));

/* ---------- connections ---------- */
// the password is read from a Docker secret, so none is stored in these files
resource('ignition/secret-provider','docker',{profile:{type:'file'},settings:{files:{'db-password':{filePath:'/run/secrets/db_password',fileType:'CLEARTEXT'}}}});
resource('ignition/database-connection','db',{driver:'PostgreSQL',translator:'POSTGRES',connectURL:'jdbc:postgresql://db:5432/ignition',username:'ignition',
 password:{type:'Referenced',data:{providerName:'docker',secretName:'db-password'}},validationQuery:'SELECT 1',testOnBorrow:true,
 poolInitSize:0,poolMaxActive:8,poolMaxIdle:8,poolMinIdle:0,poolMaxWait:5000});
resource('com.inductiveautomation.historian/historian-provider','history',{profile:{type:'SqlHistorian'},
 settings:{database:'db',partition:{enabled:true,size:1,sizeUnits:'MONTH'},pruning:{enabled:false,age:1,ageUnits:'YEAR'},trackSce:true,staleMultiplier:2}});
resource('ignition/alarm-journal','journal',{profile:{type:'DATASOURCE',queryOnly:false},settings:{datasource:'db'}});
// setup.sh fills in the address and slot from .env
resource('com.inductiveautomation.opcua/device','plc',{profile:{type:'LogixDriver'},settings:{
 connectivity:{hostname:'__PLC_ADDRESS__',port:44818,timeout:2000},
 advanced:{slotNumber:'__PLC_SLOT__',automaticRebrowseEnabled:true,identityRequestFrequency:5000,cipConnectionSize:500,cipConnectionTimeout:16000,concurrentRequests:2}}});
// a fast tag group keeps the order of alarms that are close together
tagGroup('plc',250);
// hide the first-start welcome popup
resource('ignition','quickstart',{finished:true,steps:['INSTALL','ENABLED','DESIGNER','PROJECT','SESSION'].map(name=>({completed:true,name}))});

/* ---------- tags ---------- */
let tagCount=0,alarmCount=0;
const folder=(node,dir)=>{const {_tags,...children}=node;
 out(dir+'unary-resource.json',meta('G',_tags?['tags.json']:[],{config:{}}));
 if(_tags){out(dir+'tags.json',_tags);tagCount+=_tags.length;alarmCount+=_tags.filter(t=>t.alarms).length}
 for(const [name,child] of Object.entries(children))folder(child,`${dir}${name}/`)};
folder(TREE.PLC,'config/resources/core/ignition/tag-definition/default/PLC/');

/* ---------- operator screens ---------- */
out('projects/epms/project.json',{title:'Datacenter demo',description:'Operator screens for the demonstration PLC. Read only.',parent:'',enabled:true,inheritable:false});
const PERSPECTIVE='projects/epms/com.inductiveautomation.perspective/';
const views=VIEWS();
for(const [name,root,[width,height]] of views){
 root.meta={name:'root'};
 out(`${PERSPECTIVE}views/${name}/view.json`,{custom:{},params:{},props:{defaultSize:{width,height}},root});
 out(`${PERSPECTIVE}views/${name}/resource.json`,meta('G',['view.json']));
}
out(`${PERSPECTIVE}page-config/config.json`,PAGE_CONFIG);
out(`${PERSPECTIVE}page-config/resource.json`,meta('G',['config.json']));

/* ---------- checks ---------- */
for(const path of used)assert.ok(TAG_PATHS.has(path),'a screen reads a tag that does not exist: '+path);
for(const [,title] of PAGES)assert.ok(views.some(v=>v[0]===title),'page without a view: '+title);
const text=JSON.stringify([TREE,views]);
assert.ok(!text.includes('Sim_')&&!text.includes('[plc]P_'),'a hidden tag is exposed');
console.log(`ok: ignition/gateway written (${tagCount} tags, ${alarmCount} alarms, ${views.length} views, ${used.size} tags on screens)`);
