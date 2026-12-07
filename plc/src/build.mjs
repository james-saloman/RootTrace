// Builds the Logix project files (.L5X) and tag lists into plc/out/:  node plc/src/build.mjs
import {writeFileSync,mkdirSync} from 'node:fs';
import {DEMO,ALARMS,SIMS} from './demo.mjs';

// change these to match your Studio 5000 version and emulator
const CTRL={revision:33,minor:11,catalog:'1756-L83E',productCode:166,periodMs:100};

const cdata=t=>`<![CDATA[${t}]]>`;
const note=t=>`<Description>${cdata(t)}</Description>`;
const radix=type=>type==='REAL'?' Radix="Float"':['BOOL','DINT','LINT'].includes(type)?' Radix="Decimal"':'';
const member=(name,type,v)=>`<DataValueMember Name="${name}" DataType="${type}"${type==='BOOL'?'':' Radix="Decimal"'} Value="${v}"/>`;
const dataValue=(type,v)=>`<DataValue DataType="${type}"${radix(type)} Value="${v}"/>`;

// tag: {name, type, desc, pre (TIMER preset, ms), init (starting value), dim (array length)}
function tag({name,type,desc,pre,init,dim}){
 const data=type==='TIMER'?`<Structure DataType="TIMER">${member('PRE','DINT',pre)}${member('ACC','DINT',0)}${member('EN','BOOL',0)}${member('TT','BOOL',0)}${member('DN','BOOL',0)}</Structure>`
  :init===undefined?'':dataValue(type,type==='REAL'?Number(init).toFixed(1):init);
 return`<Tag Name="${name}" TagType="Base" DataType="${type}"${dim?` Dimensions="${dim}"`:''}${radix(type)} Constant="false" ExternalAccess="Read/Write">
${note(desc)}${data?`\n<Data Format="Decorated">${data}</Data>`:''}
</Tag>`}

// routine: {name, rungs: [[comment, neutral text]]} for Ladder, {name, st: 'source'} for Structured Text
const routine=r=>r.rungs?`<Routine Name="${r.name}" Type="RLL">
<RLLContent>
${r.rungs.map(([c,t],i)=>`<Rung Number="${i}" Type="N">
<Comment>${cdata(c)}</Comment>
<Text>${cdata(t)}</Text>
</Rung>`).join('\n')}
</RLLContent>
</Routine>`:`<Routine Name="${r.name}" Type="ST">
<STContent>
${r.st.trim().split('\n').map((l,i)=>`<Line Number="${i}">${cdata(l)}</Line>`).join('\n')}
</STContent>
</Routine>`;

const udt=t=>`<DataType Name="${t.name}" Family="NoFamily" Class="User">
${note(t.desc)}
<Members>
${t.members.map(([n,type,d])=>`<Member Name="${n}" DataType="${type}" Dimension="0"${radix(type)} Hidden="false" ExternalAccess="Read/Write">${note(d)}</Member>`).join('\n')}
</Members>
</DataType>`;

const STAMP='2026-11-26T00:00:00.000Z';
const sys=(name,usage,desc)=>`<Parameter Name="${name}" TagType="Base" DataType="BOOL" Usage="${usage}" Radix="Decimal" Required="false" Visible="false" ExternalAccess="Read Only">${note(desc)}</Parameter>`;
const aoi=a=>`<AddOnInstructionDefinition Name="${a.name}" Revision="1.0" ExecutePrescan="false" ExecutePostscan="false" ExecuteEnableInFalse="false" CreatedDate="${STAMP}" CreatedBy="demo" EditedDate="${STAMP}" EditedBy="demo" SoftwareRevision="v${CTRL.revision}.00">
${note(a.desc)}
<Parameters>
${sys('EnableIn','Input','Enable Input - System Defined Parameter')}
${sys('EnableOut','Output','Enable Output - System Defined Parameter')}
${a.params.map(([n,type,usage,d,o])=>`<Parameter Name="${n}" TagType="Base" DataType="${type}" Usage="${usage==='in'?'Input':'Output'}"${radix(type)} Required="${!!o.req}" Visible="${!!o.req||usage==='out'}" ExternalAccess="${usage==='in'?'Read/Write':'Read Only'}">
${note(d)}${o.init===undefined?'':`\n<DefaultData Format="Decorated">${dataValue(type,o.init)}</DefaultData>`}
</Parameter>`).join('\n')}
</Parameters>
<LocalTags>
${a.locals.map(([n,type])=>`<LocalTag Name="${n}" DataType="${type}"${radix(type)} ExternalAccess="None"/>`).join('\n')}
</LocalTags>
<Routines>
${routine({name:'Logic',rungs:a.rungs,st:a.st})}
</Routines>
</AddOnInstructionDefinition>`;

const l5x=({name,tags,types=[],aois=[],programs})=>`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<RSLogix5000Content SchemaRevision="1.0" SoftwareRevision="${CTRL.revision}.00" TargetName="${name}" TargetType="Controller" ContainsContext="false" ExportOptions="NoRawData L5KData DecoratedData ForceProtectedEncoding AllProjDocTrans">
<Controller Use="Target" Name="${name}" ProcessorType="${CTRL.catalog}" MajorRev="${CTRL.revision}" MinorRev="${CTRL.minor}">
<RedundancyInfo Enabled="false" KeepTestEditsOnSwitchOver="false"/>
<Security Code="0" ChangesToDetect="16#ffff_ffff_ffff_ffff"/>
<SafetyInfo/>
<DataTypes>
${types.map(udt).join('\n')}
</DataTypes>
<Modules>
<Module Name="Local" CatalogNumber="${CTRL.catalog}" Vendor="1" ProductType="14" ProductCode="${CTRL.productCode}" Major="${CTRL.revision}" Minor="${CTRL.minor}" ParentModule="Local" ParentModPortId="1" Inhibited="false" MajorFault="true">
<EKey State="Disabled"/>
<Ports>
<Port Id="1" Address="0" Type="ICP" Upstream="false"><Bus Size="10"/></Port>
<Port Id="2" Type="Ethernet" Upstream="false"><Bus/></Port>
</Ports>
</Module>
</Modules>
<AddOnInstructionDefinitions>
${aois.map(aoi).join('\n')}
</AddOnInstructionDefinitions>
<Tags>
${tags.map(tag).join('\n')}
</Tags>
<Programs>
${programs.map(p=>`<Program Name="${p.name}" TestEdits="false" MainRoutineName="${p.main}" Disabled="false" UseAsFolder="false">
<Tags/>
<Routines>
${p.routines.map(routine).join('\n')}
</Routines>
</Program>`).join('\n')}
</Programs>
<Tasks>
<Task Name="MainTask" Type="PERIODIC" Rate="${CTRL.periodMs}" Priority="10" Watchdog="500" DisableUpdateOutputs="false" InhibitTask="false">
<ScheduledPrograms>
${programs.map(p=>`<ScheduledProgram Name="${p.name}"/>`).join('\n')}
</ScheduledPrograms>
</Task>
</Tasks>
<CST MasterID="0"/>
<WallClockTime LocalTimeAdjustment="0" TimeZone="0"/>
</Controller>
</RSLogix5000Content>
`;

// smoke test: a tiny project for checking import and the emulator connection
export const SMOKE={name:'roottrace_smoke',
 tags:[
  {name:'Smoke_In',type:'BOOL',desc:'Set to 1 to start the timer'},
  {name:'Smoke_Done',type:'BOOL',desc:'On 3 s after Smoke_In'},
  {name:'Smoke_Tmr',type:'TIMER',pre:3000,desc:'3 s demonstration timer'},
  {name:'Smoke_Time',type:'LINT',desc:'Controller clock when the timer finished, microseconds'},
  {name:'Smoke_Count',type:'DINT',desc:'Counts scans of the Structured Text routine'},
  {name:'Smoke_Once',type:'BOOL',desc:'One shot storage'}],
 programs:[{name:'MainProgram',main:'Main',routines:[
  {name:'Main',rungs:[
   ['Run the Structured Text routine','JSR(Plant,0);'],
   ['Timer with a branch','XIC(Smoke_In)[TON(Smoke_Tmr,?,?),XIC(Smoke_Tmr.DN)OTE(Smoke_Done)];'],
   ['Record the controller time once','XIC(Smoke_Tmr.DN)ONS(Smoke_Once)GSV(WallClockTime,,CurrentValue,Smoke_Time);']]},
  {name:'Plant',st:'Smoke_Count := Smoke_Count + 1;'}]}]};

export const PROJECTS=[SMOKE,DEMO];
const csv=rows=>rows.map(r=>r.map(v=>/[",\n]/.test(v)?`"${String(v).replaceAll('"','""')}"`:v).join(',')).join('\n')+'\n';
// path is relative to plc/
const out=(path,text)=>{const url=new URL(path,new URL('../',import.meta.url));mkdirSync(new URL('./',url),{recursive:true});writeFileSync(url,text)};
for(const p of PROJECTS)out(`out/${p.name}.L5X`,l5x(p));
// what the agent and Ignition may read: no fault injection and no internal tags
export const TAGS_CSV=csv([['tag','type','kind','component','meaning'],...DEMO.tags.filter(t=>t.kind!=='sim'&&t.kind!=='internal').map(t=>[t.name,t.type,t.kind,t.comp,t.desc])]);
out('out/tags.csv',TAGS_CSV);
out('out/alarms.csv',csv([['code','tag','component','class','priority','meaning'],...ALARMS.map(a=>[a.code,a.tag+'.Active',a.comp,a.cls,a.pri,a.desc])]));
out('out/faults.csv',csv([['fault_tag','what_it_does','first_alarm_expected','needs_utility_loss'],...SIMS.map(f=>[f.name,f.desc,f.expect,f.outage?'yes':'no'])]));
