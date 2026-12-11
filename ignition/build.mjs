// Writes the ready-made Ignition setup into ignition/gateway/ and checks it:  node ignition/build.mjs
// gateway/ mirrors Ignition's data folder; setup.sh copies it in. Edit the sources, not the output.
import {writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {TREE,TAG_PATHS} from './tags.mjs';
import {VIEWS,PAGE_CONFIG,PAGES,used} from './screens.mjs';
import {THEME_NAME,THEME_FILES,CLASSES,HOVER} from './theme.mjs';
import {FIXES,ALARM_PATH} from './fixes.mjs';
import {readFileSync} from 'node:fs';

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
out('projects/roottrace/project.json',{title:'RootTrace',description:'Operator screens for the demonstration PLC. Read only.',parent:'',enabled:true,inheritable:false});
const PERSPECTIVE='projects/roottrace/com.inductiveautomation.perspective/';
const views=VIEWS();
for(const [name,root,[width,height]] of views){
 root.meta={name:'root'};
 // custom.id: which incident the Report screen shows (0 = the newest)
 out(`${PERSPECTIVE}views/${name}/view.json`,{custom:name==='Report'?{id:0,cause:0,note:'',saved:'',fix:0,fixMsg:''}:name==='Trends'?{minutes:'30'}:name==='FixConfirm'?{msg:''}:{},
  params:name==='FixConfirm'?{fix:0,action:'',expected:'',undo:''}:{},
  // a parameter without a direction is not filled by openPopup (seen live: the confirm popup got no fix id)
  ...(name==='FixConfirm'?{propConfig:Object.fromEntries(['fix','action','expected','undo'].map(p=>[`params.${p}`,{paramDirection:'input',persistent:true}]))}:{}),props:{defaultSize:{width,height}},root});
 out(`${PERSPECTIVE}views/${name}/resource.json`,meta('G',['view.json']));
}
out(`${PERSPECTIVE}page-config/config.json`,PAGE_CONFIG);
out(`${PERSPECTIVE}page-config/resource.json`,meta('G',['config.json']));

/* ---------- theme and style classes (docs/DESIGN.md 9) ---------- */
{const dir=`config/resources/core/com.inductiveautomation.perspective/themes/${THEME_NAME}/`;
 for(const [file,body] of Object.entries(THEME_FILES)){const url=new URL(dir+file,ROOT);mkdirSync(new URL('./',url),{recursive:true});
  writeFileSync(url,typeof body==='string'?body:JSON.stringify(body,null,1)+'\n')}
 out(dir+'resource.json',meta('G',Object.keys(THEME_FILES),{uuid:uuid('theme/'+THEME_NAME)}))}
for(const [name,declarations] of Object.entries(CLASSES)){
 out(`${PERSPECTIVE}style-classes/${name}/style.json`,{base:{style:declarations},...(HOVER[name]?{variants:[{pseudo:'hover',style:HOVER[name]}]}:{})});
 out(`${PERSPECTIVE}style-classes/${name}/resource.json`,meta('G',['style.json']))}
out(`${PERSPECTIVE}session-props/props.json`,{props:{theme:THEME_NAME},custom:{}});
out(`${PERSPECTIVE}session-props/resource.json`,meta('G',['props.json']));

/* ---------- checks ---------- */
{const screens=readFileSync(new URL('screens.mjs',import.meta.url),'utf8');
 assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(screens),'screens.mjs has a hex colour: use a style class from theme.mjs');
 const names=new Set([...JSON.stringify(views).matchAll(/classes\\?":\\?"([^"\\]*)|"pill ([a-z-]+)/g)].flatMap(m=>(m[1]??'pill '+m[2]).split(' ')));
 for(const c of names)assert.ok(CLASSES[c],'a screen uses a style class that theme.mjs does not define: '+c)}
for(const path of used)assert.ok(TAG_PATHS.has(path),'a screen reads a tag that does not exist: '+path);
for(const path of[...Object.values(FIXES).map(f=>f.path),...Object.values(ALARM_PATH)])assert.ok(TAG_PATHS.has(path),'a fix names a tag that does not exist: '+path);
for(const [,title] of PAGES)assert.ok(views.some(v=>v[0]===title),'page without a view: '+title);
const text=JSON.stringify([TREE,views]);
for(const [,path] of text.matchAll(/"viewPath":"([^"]+)"/g))assert.ok(views.some(v=>v[0]===path),'a link opens a view that does not exist: '+path);
assert.ok(!text.includes('Sim_')&&!text.includes('[plc]P_'),'a hidden tag is exposed');
// a controller write needs two clicks: only the confirm popup writes a tag
assert.deepEqual(views.filter(([,root])=>JSON.stringify(root).includes('writeBlocking')).map(([name])=>name),['FixConfirm'],'a view writes to the controller without the confirm popup');
console.log(`ok: ignition/gateway written (${tagCount} tags, ${alarmCount} alarms, ${views.length} views, ${used.size} tags on screens)`);
