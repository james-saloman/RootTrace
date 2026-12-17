// Writes the ready-made Ignition setup into ignition/gateway/ and checks it:  node ignition/build.mjs
// gateway/ mirrors Ignition's data folder; setup.sh copies it in. Edit the sources, not the output.
import {writeFileSync,mkdirSync,rmSync,cpSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {TREE,TAG_PATHS} from './tags.mjs';
import {VIEWS,PAGE_CONFIG,PAGES,used,HANDLER} from './screens.mjs';
import {THEME_NAME,THEME_FILES,TOKENS,PALETTE,ROLES,PLANNED,NEUTRAL,BUILT_IN,PEN_ROLES,RADII} from './styles/theme.mjs';
import {FIXES,ALARM_PATH,APPROVER_ROLE,EXPIRE_MIN,PROJECT,HANDLER_NAME} from './fixes.mjs';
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
// writing a tag (every tag is a controller value) needs a role that no user has, so no session can write one, whatever its user
// (the gateway's own scripts are not sessions: only the approval handler below writes)
const NO_ONE='ControllerWrite';
const noSession={securityLevels:[{name:'Authenticated',children:[{name:'Roles',children:[{name:NO_ONE,children:[]}]}]}],type:'AllOf'};
resource('ignition/tag-provider','default',{profile:{allowBackfill:false,enableTagReferenceStore:true,type:'STANDARD'},
 settings:{defaultDatasourceName:null,editPermissions:everyone,readOnly:false,readPermissions:everyone,valuePersistence:'Database',writePermissions:noSession}});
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

// who may use the gateway's REST API (deploy.mjs): administrators, and the token level "api" that setup.sh gives the "deploy" token
const level=(...names)=>names.reduceRight((kids,name)=>[{name,children:kids}],[])[0];
const apiAccess={securityLevels:[level('Authenticated','Roles','Administrator'),level('Authenticated','api')],type:'AnyOf'};
out('config/resources/core/ignition/security-properties/config.json',{accessPermissions:everyone,allowDesignerSSO:false,allowUserAdmin:false,createProjectPermissions:everyone,
 designerAuthStrategy:'CLASSIC',designerAuthTokenInactivityTimeout:10,designerAuthTokenTimeToLive:0,
 designerPermissions:{securityLevels:[level('Authenticated','Roles','Administrator')],type:'AnyOf'},designerRoleName:'Administrator',forceIdpAuth:true,
 readPermissions:apiAccess,systemAuthProfile:'default',systemIdentityProvider:'default',userInactivityTimeout:10,writePermissions:apiAccess});
out('config/resources/core/ignition/security-properties/resource.json',meta('A',['config.json'],{uuid:uuid('security-properties')}));

/* ---------- tags ---------- */
let tagCount=0,alarmCount=0;
const folder=(node,dir)=>{const {_tags,...children}=node;
 out(dir+'unary-resource.json',meta('G',_tags?['tags.json']:[],{config:{}}));
 if(_tags){out(dir+'tags.json',_tags);tagCount+=_tags.length;alarmCount+=_tags.filter(t=>t.alarms).length}
 for(const [name,child] of Object.entries(children))folder(child,`${dir}${name}/`)};
folder(TREE.PLC,'config/resources/core/ignition/tag-definition/default/PLC/');

/* ---------- operator screens ---------- */
out('projects/roottrace/project.json',{title:'RootTrace',description:'Operator screens for the demonstration PLC. The only controller write is an approved fix.',parent:'',enabled:true,inheritable:false});
// the project's identity provider, so Log in works. Binary: set it in the Designer (Project Properties), then copy the file here
cpSync(new URL('project-props/',import.meta.url),new URL('projects/roottrace/ignition/global-props/',ROOT),{recursive:true});
// the approval handler: a gateway message handler (runs without a session, so it alone may write a tag)
{const dir=`projects/${PROJECT}/ignition/message/${HANDLER_NAME}/`,url=new URL(dir+'handleMessage.py',ROOT);mkdirSync(new URL('./',url),{recursive:true});
 writeFileSync(url,'def handleMessage(payload):\n'+HANDLER+'\n');
 out(dir+'resource.json',meta('G',['handleMessage.py'],{enabled:true,threadType:'Shared'}))}
const PERSPECTIVE='projects/roottrace/com.inductiveautomation.perspective/';
const views=VIEWS();
for(const [name,root,[width,height]] of views){
 root.meta={name:'root'};
 // custom.id: which incident the Report screen shows (0 = the newest)
 out(`${PERSPECTIVE}views/${name}/view.json`,{custom:name==='Report'?{id:0,cause:0,choice:'',note:'',saved:'',fix:0,fixMsg:'',fixOpen:false}:name==='Trends'?{minutes:'30'}:name==='FixConfirm'?{msg:'',user:'',password:''}:{},
  params:name==='FixConfirm'?{fix:0,action:'',expected:'',undo:''}:{},
  // a parameter without a direction is not filled by openPopup (seen live: the confirm popup got no fix id)
  ...(name==='FixConfirm'?{propConfig:Object.fromEntries(['fix','action','expected','undo'].map(p=>[`params.${p}`,{paramDirection:'input',persistent:true}]))}:{}),props:{defaultSize:{width,height}},root});
 out(`${PERSPECTIVE}views/${name}/resource.json`,meta('G',['view.json']));
}
out(`${PERSPECTIVE}page-config/config.json`,PAGE_CONFIG);
out(`${PERSPECTIVE}page-config/resource.json`,meta('G',['config.json']));

/* ---------- theme and stylesheet (docs/DESIGN.md 9) ---------- */
{const dir=`config/resources/core/com.inductiveautomation.perspective/themes/${THEME_NAME}/`;
 for(const [file,body] of Object.entries(THEME_FILES)){const url=new URL(dir+file,ROOT);mkdirSync(new URL('./',url),{recursive:true});
  writeFileSync(url,typeof body==='string'?body:JSON.stringify(body,null,1)+'\n')}
 out(dir+'resource.json',meta('G',Object.keys(THEME_FILES),{uuid:uuid('theme/'+THEME_NAME)}))}
// every page needs a signed-in user; the Administrator role is needed only to write a tag (the tag provider above)
out(`${PERSPECTIVE}session-permissions/data.bin`,{type:'AllOf',securityLevels:[{name:'Authenticated',children:[]}]});
out(`${PERSPECTIVE}session-permissions/resource.json`,meta('G',['data.bin']));
// every style class lives in styles/styles.css, copied as the project stylesheet
const CSS=readFileSync(new URL('styles/styles.css',import.meta.url),'utf8');
{const dir=new URL(`${PERSPECTIVE}stylesheet/`,ROOT);mkdirSync(dir,{recursive:true});writeFileSync(new URL('stylesheet.css',dir),CSS)}
out(`${PERSPECTIVE}stylesheet/resource.json`,meta('G',['stylesheet.css']));
out(`${PERSPECTIVE}session-props/props.json`,{props:{theme:THEME_NAME,appBar:{togglePosition:'hidden'}},custom:{}});
out(`${PERSPECTIVE}session-props/resource.json`,meta('G',['props.json']));

/* ---------- checks ---------- */
{const screens=readFileSync(new URL('screens.mjs',import.meta.url),'utf8');
 // colour values are written only in styles/theme.mjs
 for(const f of['screens.mjs','tags.mjs','report.mjs','build.mjs'])
  assert.ok(!/['"`]#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(readFileSync(new URL(f,import.meta.url),'utf8')),f+' has a colour value: use a style class from styles/styles.css');
 const css=CSS.replace(/\/\*[\s\S]*?\*\//g,'');
 assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css),'styles/styles.css has a hex colour: use var(--token) from styles/theme.mjs');
 // Perspective writes overflow inline on containers, so only overflow may be !important
 for(const [d] of css.matchAll(/[a-z-]+:[^;{}]*!important/g))assert.ok(d.startsWith('overflow:'),'styles/styles.css uses !important outside overflow: '+d);
 assert.ok(!/rgba?\(|hsla?\(/.test(css),'styles/styles.css has a colour value: use var(--token) from styles/theme.mjs');
 const vars=new Set([...(css+screens).matchAll(/var\(--([a-z0-9-]+)\)/g)].map(m=>m[1]));
 for(const k of vars)assert.ok(k in TOKENS||k in RADII,'var(--'+k+') is not a role or radius in styles/theme.mjs');
 for(const k of Object.keys(RADII))assert.ok(vars.has(k),'a radius nothing uses: '+k);
 // the palette: each colour once, each used by a role; each role used on a screen, unless planned
 const hexes=Object.values(PALETTE);
 assert.ok(hexes.every(h=>/^#[0-9A-F]{6}$/.test(h)),'PALETTE values must be 6-digit upper-case hex');
 assert.equal(new Set(hexes).size,hexes.length,'PALETTE has the same colour twice: give the role the existing name');
 for(const name of Object.values(BUILT_IN))assert.ok(name in PALETTE,'BUILT_IN names a colour that PALETTE does not have: '+name);
 for(const name of Object.keys(PALETTE))assert.ok([...Object.values(ROLES),...Object.values(BUILT_IN)].includes(name),'PALETTE has a colour no role uses: '+name);
 const roles=new Set([...vars,...Object.values(NEUTRAL),...PEN_ROLES]);
 for(const role of Object.keys(ROLES))assert.ok(roles.has(role)!==PLANNED.has(role),
  PLANNED.has(role)?'a planned role is now used, take it out of PLANNED: '+role:'a role nothing uses: '+role);
 const defined=new Set([...css.matchAll(/\.psc-([a-z0-9-]+)/g)].map(m=>m[1]));
 // class names a view sets, fixed or chosen by an expression; and no other inline style
 const used=new Set(),add=str=>str.split(' ').filter(Boolean).forEach(c=>used.add(c));
 const walk=x=>{if(!x||typeof x!=='object')return;
  // a key set to '' clears a colour Perspective would fill in itself (alarm table rows); any other value is inline style
  if(typeof x.classes==='string'){add(x.classes);assert.ok(Object.entries(x).every(([k,v])=>k==='classes'||v===''),'inline style in a view, use a class from styles/styles.css: '+JSON.stringify(x))}
  if(x.type&&x.props?.style)assert.ok(Object.keys(x.props.style).every(k=>k==='classes'),'inline style in a view: '+JSON.stringify(x.props.style));
  for(const [k,v] of Object.entries(x)){
   if(k.endsWith('style.classes')&&v.binding?.config?.expression){
    // skip what is not a result: dataset column names ([0,"name"], "id", "name") and compared values (= "30")
    const e=v.binding.config.expression.replace(/\[0,"[a-z_]+"\]|"id", "[a-z_]+"|= "[^"]*"/g,'');
    for(const [,q] of e.matchAll(/"([a-z0-9 -]*)"/g))add(q)}
   walk(v)}};
 walk(views);
 for(const c of used)assert.ok(defined.has(c),'a screen uses a style class that styles/styles.css does not define: '+c);
 for(const c of defined)assert.ok(used.has(c),'styles/styles.css defines a class no screen uses: '+c)}
for(const path of used)assert.ok(TAG_PATHS.has(path),'a screen reads a tag that does not exist: '+path);
for(const path of[...Object.values(FIXES).map(f=>f.path),...Object.values(ALARM_PATH)])assert.ok(TAG_PATHS.has(path),'a fix names a tag that does not exist: '+path);
assert.ok(readFileSync(new URL('report.mjs',import.meta.url),'utf8').includes(`interval '${EXPIRE_MIN} minutes'`),'report.mjs expires fixes at another time than EXPIRE_MIN in fixes.mjs');
for(const [,title] of PAGES)assert.ok(views.some(v=>v[0]===title),'page without a view: '+title);
const text=JSON.stringify([TREE,views]);
for(const [,path] of text.matchAll(/"viewPath":"([^"]+)"/g))assert.ok(views.some(v=>v[0]===path),'a link opens a view that does not exist: '+path);
assert.ok(!text.includes('Sim_')&&!text.includes('[plc]P_'),'a hidden tag is exposed');
// the approval popup's user name must reach the gateway on every key, not only on blur (Confirm pressed right after typing saw it empty)
{const fields=[];const find=x=>{if(x&&typeof x==='object'){if(x.type==='ia.input.text-field')fields.push(x);Object.values(x).forEach(find)}};find(views.find(([n])=>n==='FixConfirm'));
 assert.ok(fields.length>0&&fields.every(f=>f.props.deferUpdates===false),'a text field in the approval popup defers its text until blur')}
// a controller write needs two clicks, and no view writes a tag: the popup only asks the approval handler (gateway message handler)
assert.ok(!JSON.stringify(views).includes('writeBlocking'),'a view writes to the controller: only the approval handler may');
assert.deepEqual(views.filter(([,root])=>JSON.stringify(root).includes('sendRequest')).map(([name])=>name),['FixConfirm'],'a view calls the approval handler without the confirm popup');
// the handler is the only script that writes to the controller, and checks the approver's password and role first
{const at=HANDLER.indexOf(`"${APPROVER_ROLE}" not in`),w=HANDLER.indexOf('writeBlocking');
 assert.equal(HANDLER.split('writeBlocking').length,2,'expected one write in the approval handler');
 assert.ok(HANDLER.includes('getUserRoles')&&at>=0&&at<w,'a write without the approver role check')}
console.log(`ok: ignition/gateway written (${tagCount} tags, ${alarmCount} alarms, ${views.length} views, ${used.size} tags on screens)`);
