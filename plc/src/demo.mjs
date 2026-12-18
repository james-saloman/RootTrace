// The demonstration program: tags, control logic (Ladder) and plant simulation (Structured Text).
// Control logic reads only I_ (inputs) and Op_ (operator) tags and writes O_ (outputs).
// Only the plant simulation reads Sim_ (fault injection) tags. On real equipment it is replaced by input/output mapping.
import {AOIS,UDTS} from './blocks.mjs';
export {AOIS,UDTS};

export const tags=[],ALARMS=[],SIMS=[];
// kind: input | output | command | value | device | internal | sim
const add=(name,type,kind,comp,desc,o={})=>{tags.push({name,type,kind,comp,desc,...o});return name};
const I=(name,comp,desc,o={})=>add('I_'+name,o.type||'BOOL','input',comp,desc,o);
const AIraw=(name,comp,desc)=>I(name+'_Raw',comp,desc+', 4-20 mA',{type:'REAL'});
const O=(name,comp,desc)=>add('O_'+name,'BOOL','output',comp,desc);
const Op=(name,comp,desc,o={})=>add('Op_'+name,o.type||'BOOL','command',comp,desc,o);
const internal=(name,type='BOOL',o={})=>add(name,type,'internal','','Internal',o);
const timer=(name,pre)=>add(name,'TIMER','internal','','Timer',{pre});
const device=(name,type,comp,desc)=>add(name,type,'device',comp,desc);
const value=(name,type,comp,desc)=>add(name,type,'value',comp,desc);
const sim=(name,desc,o={})=>{add('Sim_'+name,'BOOL','sim','','FAULT INJECTION: '+desc);SIMS.push({name:'Sim_'+name,desc,...o});return'Sim_'+name};

const BLOCKS=[{k:'I',what:'Data hall',load:65},{k:'M',what:'Cooling plant',load:30},{k:'B',what:'Building services',load:20}]
 .map(b=>({...b,tx:'TX'+b.k,swb:'SWB'+b.k,gen:'GEN'+b.k,feed:`RMU${b.k}_TX${b.k}`,main:`TX${b.k}_SWB${b.k}`,own:`GEN${b.k}_SWB${b.k}`}));
const UPS=[{id:'BATT',what:'Main battery',drain:'0.1'},{id:'UPSM',what:'Cooling UPS',drain:'0.06'},{id:'UPSS',what:'Services UPS',drain:'0.02'}];
const MOTORS=[{id:'CHWP',what:'Primary pumps'},{id:'CH',what:'Chillers'},{id:'SECP',what:'Secondary pumps'},
 {id:'CDU',what:'Coolant distribution unit'},{id:'CAHU',what:'Room air handler'},{id:'FWU',what:'Fan wall'},{id:'AHU',what:'Air handler'},{id:'RTU',what:'Rooftop unit supply fan'},
 {id:'MUW',what:'Make-up water pump',standby:true}];   // standby: normally stopped, so "not running" is no alarm
// breakers: closed = normally closed; stuck = a mechanism failure can be injected
const BREAKERS=[
 {id:'UPSTXU_UPSOUT',what:'Battery UPS output',closed:true,cmd:'',permit:'XIC(BKR_UPSIN_UPSOUT.IsOpen)'},
 {id:'UPSIN_UPSOUT',what:'Battery UPS bypass',closed:false,cmd:'XIC(Op_Bypass_Close)',permit:'XIO(BKR_UPSTXU_UPSOUT.IsClosed)'},
 ...BLOCKS.flatMap(b=>[{id:b.feed,what:b.what+' transformer feeder',closed:true,cmd:''},
  {id:b.main,what:b.what+' incomer',closed:true,cmd:`XIC(CmdMain_${b.swb})`,stuck:true},
  {id:b.own,what:b.what+' generator breaker',closed:false,cmd:`XIC(CmdGen_${b.swb})`,stuck:true}]),
 {id:'SWBM_CH',what:'Chiller feeder',closed:true,cmd:''}];
const comp=id=>id.replace('_','-');
const TRIP_INJECT=['UPSTXU_UPSOUT','TXM_SWBM','SWBM_CH'];
// analog inputs: [name, component, description, scale low, scale high, limits, tag for the value]
const ANALOG=[
 ...['UA','UB'].map(u=>[u+'_Volt',u,'Utility voltage, percent',0,120,{LimH:110,LimL:90},u+'_VoltPct']),
 ...BLOCKS.flatMap(b=>[[b.tx+'_Load',b.tx,b.what+' transformer load, percent',0,300,{LimH:100},b.tx+'_LoadPct'],
  [b.tx+'_Wind',b.tx,b.what+' transformer winding temperature, degrees C',0,250,{LimHH:150,LimH:130},b.tx+'_WindingC'],
  [b.gen+'_Fuel',b.gen,b.what+' generator fuel, percent',0,100,{LimL:20},b.gen+'_FuelPct']]),
 ...UPS.map(u=>[u.id+'_Soc',u.id,u.what+' charge, percent',0,100,{LimL:25},u.id+'_SocPct']),
 ['TES_Level','TES','Thermal storage charge, percent',0,100,{LimL:25,LimLL:1},'TES_LevelPct'],
 ['CHW_Press','ET','Chilled water loop pressure, percent of fill pressure',0,150,{LimL:70,LimLL:40},'CHW_PressPct'],
 ['CHW_Cond','CHEM','Chilled water conductivity, percent of limit',0,200,{LimH:100},'CHW_CondPct'],
 ['SECP_Speed','SECP','Secondary pump speed, percent',0,100,{},'SECP_SpeedPct'],
 ['SECP_Dp','SECP','Secondary loop differential pressure, percent of setpoint',0,200,{},'SECP_DpPct'],
 ['HALL_Valve','HALL','Data hall cooling coil valve position, percent open',0,100,{},'HALL_ValvePct'],
 ['HALL_TempA','HALL','Data hall temperature sensor A, degrees C',0,60,{},'HALL_TempA_C'],
 ['HALL_TempB','HALL','Data hall temperature sensor B, degrees C',0,60,{},'HALL_TempB_C'],
 ['HALL_TempC','HALL','Data hall temperature sensor C, degrees C',0,60,{},'HALL_TempC_C'],
 ['HALL_Load','HALL','Data hall cooling demand, percent of design',0,300,{},'HALL_LoadPct'],
 ['HALL_Rh','HALL','Data hall relative humidity, percent',0,100,{LimH:60},'HALL_RhPct'],
 // clean filters sit near half the change limit; fully clogged they pass it, shortly before the hall overheats
 ['HALL_FilterDp','HALL','Data hall air filter pressure drop, percent of change limit',0,200,{LimH:100},'HALL_FilterDpPct'],
 // building air side: one air handler, one VAV box and one rooftop unit
 ['AHU_Sat','AHU','Air handler supply air temperature, degrees C',0,50,{},'AHU_SatC'],
 ['AHU_Static','AHU','Air handler duct static pressure, percent of setpoint',0,200,{},'AHU_StaticPct'],
 ['AHU_Fan','AHU','Air handler supply fan speed, percent',0,100,{},'AHU_FanPct'],
 ['AHU_Valve','AHU','Air handler chilled water valve position, percent open',0,100,{},'AHU_ValvePct'],
 ['AHU_FilterDp','AHU','Air handler filter pressure drop, percent of change limit',0,200,{LimH:100},'AHU_FilterDpPct'],
 ['VAV_Zone','VAV','VAV box zone temperature, degrees C',0,50,{},'VAV_ZoneC'],
 ['VAV_Damper','VAV','VAV box damper position, percent open',0,100,{},'VAV_DamperPct'],
 ['RTU_Zone','RTU','Rooftop unit zone temperature, degrees C',0,50,{},'RTU_ZoneC'],
 ['RTU_Mix','RTU','Rooftop unit mixed air temperature, degrees C',0,50,{},'RTU_MixC'],
 ['RTU_Damper','RTU','Rooftop unit outside air damper position, percent open',0,100,{},'RTU_DamperPct']];
const AREAS=[['Power','Power relay gateway'],['Cooling','Cooling controller gateway'],['UPS','UPS gateway']];

/* ---------- tags ---------- */
Op('Ack','','Acknowledge all alarms. Clears itself');Op('Reset','','Reset faults, trips and first-out. Clears itself');
// manual mode of the two loops: a person forces the output, as a technician would with the hand/auto station. Never an agent fix (fix:false)
for(const[c,what,n]of[['HALL','Data hall coil valve','Valve'],['SECP','Secondary pump speed','Speed'],['AHU','Air handler chilled water valve','Valve'],['AHU','Air handler supply fan speed','Fan'],['VAV','VAV box damper','Damper'],['RTU','Rooftop unit outside air damper','Damper']]){Op(`${c}_${n}Manual`,c,what+' in manual mode',{fix:false});Op(`${c}_${n}Set`,c,what+' manual output, percent',{type:'REAL',fix:false})}
Op('Gen_Auto','','Automatic transfer to generators',{init:1});Op('Bypass_Close','UPSIN-UPSOUT','Close the battery UPS bypass');
add('SYS_Starting','BOOL','value','','Start-up: alarms are suppressed');internal('SYS_RunUp');internal('SYS_Configured');internal('SYS_ResetOns');timer('SYS_StartTmr',30000);timer('SYS_ResetTmr',1000);timer('SYS_AckTmr',1000);
for(const b of BREAKERS){I(b.id+'_Closed',comp(b.id),b.what+' closed contact');I(b.id+'_Open',comp(b.id),b.what+' open contact');I(b.id+'_Trip',comp(b.id),b.what+' trip contact');
 O(b.id+'_Close',comp(b.id),b.what+' close output');device('BKR_'+b.id,'A_Breaker',comp(b.id),b.what+' breaker');internal('Cmd_'+b.id);internal('Perm_'+b.id)}
for(const [n,c,d,,,,pv] of ANALOG){AIraw(n,c,d);device('AI_'+n,'A_Analog',c,d);value(pv,'REAL',c,d)}
value('UPSIN_Ok','BOOL','UPSIN','At least one utility is healthy');
for(const u of ['UA','UB'])value(u+'_Ok','BOOL',u,'Utility voltage healthy');
for(const b of BLOCKS){const {k,what,tx,swb,gen,feed}=b;
 I(swb+'_VoltOk',swb,what+' switchboard voltage present');I(gen+'_Running',gen,what+' generator running');I(gen+'_EStop',gen,what+' generator emergency stop');
 O(gen+'_Start',gen,what+' generator start output');O(feed+'_Trip',comp(feed),what+' transformer protection trip output');
 value(tx+'_GridOk',`BOOL`,tx,what+' utility supply available');
 device('GEN_'+gen,'A_Generator',gen,what+' generator sequence');device('ATS_'+swb,'A_Transfer',swb,what+' changeover sequence');
 for(const n of ['CmdMain_','CmdGen_','Demand_'])internal(n+swb);internal('GenRun_'+gen);internal('GenOk_'+gen);
 Op(gen+'_ManualStart',gen,what+' generator manual start');Op(gen+'_Inhibit',gen,what+' generator taken out of service')}
for(const m of MOTORS){I(m.id+'_Running',m.id,m.what+' running feedback');I(m.id+'_Fault',m.id,m.what+' fault contact');O(m.id+'_Run',m.id,m.what+' run output');
 device('MTR_'+m.id,'A_Motor',m.id,m.what);internal('Perm_'+m.id)}
timer('CHW_FlowTmr',10000);internal('MUW_Call');
add('O_SECP_Speed_Raw','REAL','output','SECP','Secondary pump speed command, 4-20 mA');device('LOOP_SECP','A_Loop','SECP','Secondary pump speed control');
add('O_HALL_Valve_Raw','REAL','output','HALL','Data hall cooling coil valve command, 4-20 mA');device('LOOP_HALL','A_Loop','HALL','Data hall cooling coil valve control');internal('HALL_ValveDev','REAL');internal('HALL_NoSensor');internal('SECP_Dev','REAL');
// building air side: controller outputs (4-20 mA), a freeze stat and the rooftop compressor
for(const [n,c,d,loop] of [['AHU_Valve','AHU','Air handler chilled water valve command','LOOP_AHU_VALVE'],['AHU_Fan','AHU','Air handler supply fan speed command','LOOP_AHU_FAN'],
 ['VAV_Damper','VAV','VAV box damper command','LOOP_VAV'],['RTU_Damper','RTU','Rooftop unit outside air damper command','LOOP_RTU']]){
 add(`O_${n}_Raw`,'REAL','output',c,d+', 4-20 mA');device(loop,'A_Loop',c,d.replace(' command',' control'));internal(n+'Dev','REAL')}
I('AHU_Freeze','AHU','Air handler freeze stat: coil air too cold');I('RTU_Comp_Running','RTU','Rooftop unit compressor running feedback');O('RTU_Comp_Run','RTU','Rooftop unit compressor run output');timer('RTU_RestTmr',60000);
for(const u of UPS){I(u.id+'_OnBattery',u.id,u.what+' discharging')}
I('UPSM_OutputOk','UPSM','Cooling UPS output healthy');I('LDS_Leak','LDS','Leak sensor');
for(const [a,d] of AREAS){I('COMM_'+a+'_Beat','',d+' heartbeat',{type:'DINT'});device('WD_'+a,'A_Watchdog','',d+' communication check')}
value('HALL_Temp','REAL','HALL','Data hall temperature used for control and alarms');internal('HALL_Dev','REAL');internal('HALL_DevHigh');
for(const n of ['HALL_Lo','HALL_Hi','HALL_DevX'])internal(n,'REAL');
value('CHW_Short','BOOL','CH','Chiller capacity below demand');

/* ---------- fault injection ---------- */
const S={};
for(const u of ['A','B'])S['U'+u]=sim(`U${u}_Loss`,`lose utility ${u}`,{expect:`U${u}_Lost`});
for(const id of TRIP_INJECT)sim(id+'_Trip',BREAKERS.find(b=>b.id===id).what+' trips',{expect:id+'_Trip'});
for(const b of BREAKERS.filter(b=>b.stuck))sim(b.id+'_Stuck',b.what+' mechanism stuck',{expect:b.id+'_Fail',outage:true});
sim('Overload','load surge',{expect:'TXI_Overload'});
for(const b of BLOCKS){sim(b.gen+'_FailStart',b.what+' generator does not start',{expect:b.gen+'_FailStart',outage:true,seconds:60});
 sim(b.gen+'_FailRun',b.what+' generator stops while running',{expect:b.gen+'_FailRun',outage:true,late:true});
 sim(b.gen+'_EStop',b.what+' generator emergency stop pressed',{expect:b.gen+'_EStop'});
 sim(b.gen+'_LowFuel',b.what+' generator low fuel',{expect:b.gen+'_LowFuel'})}
for(const m of MOTORS){sim(m.id+'_Fail',m.what+' stop or do not start',{expect:m.id+'_FailRun',...(m.standby?{after:'Sim_Leak'}:{})});   // after: shows only once that fault has made it run
 sim(m.id+'_Overload',m.what+' report a fault',{expect:m.id+'_Fault'})}
sim('TXI_WindSensor','data hall transformer temperature sensor broken',{expect:'TXI_Wind_Sensor'});
sim('HALL_SensorA','data hall sensor A broken',{expect:'HALL_TempA_Sensor'});sim('HALL_DriftB','data hall sensor B reads high',{expect:'HALL_TempDiff'});
for(const [a,d] of AREAS)sim('COMM_'+a,d+' communication lost',{expect:'COMM_'+a+'_Lost'});
sim('Leak','leak in the data hall',{expect:'LDS_Leak'});
sim('HALL_Humid','data hall air becomes too damp',{expect:'HALL_RhHigh'});
sim('CHEM_Fail','water treatment stops dosing',{expect:'CHEM_Quality'});
sim('SECP_SpeedStuck','secondary pump drive sticks at low speed',{expect:'SECP_SpeedFail'});
sim('HALL_ValveStuck','data hall cooling coil valve sticks nearly closed',{expect:'HALL_ValveFail'});
// no alarm of its own: the pumps speed up to hide it, then the hall warms. Only the trends show it early
sim('HALL_Filters','data hall air filters clog over 20 min',{expect:'HALL_FiltersDirty',slow:true});
// building air side
sim('AHU_ValveStuck','air handler chilled water valve sticks nearly closed',{expect:'AHU_ValveFail'});
sim('AHU_FanStuck','air handler supply fan drive sticks at low speed',{expect:'AHU_SpeedFail'});
sim('AHU_Filters','air handler filters are blocked',{expect:'AHU_FiltersDirty'});
sim('AHU_Freeze','air handler freeze stat trips',{expect:'AHU_Freeze'});
sim('VAV_DamperStuck','VAV box damper sticks nearly closed',{expect:'VAV_DamperFail'});
sim('RTU_DamperStuck','rooftop unit outside air damper sticks nearly closed',{expect:'RTU_DamperFail'});
sim('RTU_CompFail','rooftop unit compressor does not start',{expect:'RTU_CompFail'});
add('Sim_Enable','BOOL','sim','','Run the plant simulation',{init:1});

/* ---------- alarms: list order is the priority for first-out within one scan ---------- */
// alarm(id, component, class, priority, text, condition rung, delay ms)
const alm=(id,c,cls,pri,desc,when,delay=500)=>ALARMS.push({code:ALARMS.length+1,id,tag:'AL_'+id,comp:c,cls,pri,desc,when,delay});
for(const [a,d] of AREAS)alm('COMM_'+a+'_Lost','','cause',2,d+' communication lost',`XIC(WD_${a}.Lost)`);
for(const u of ['UA','UB'])alm(u+'_Lost',u,'cause',1,`Utility ${u[1]} lost`,`XIO(${u}_Ok)`);
for(const b of BREAKERS){const isFeed=BLOCKS.some(x=>x.feed===b.id);
 alm(b.id+'_Trip',comp(b.id),isFeed?'symptom':'cause',1,b.what+' breaker tripped',`XIC(BKR_${b.id}.Tripped)`);
 alm(b.id+'_Fail',comp(b.id),'cause',1,b.what+' breaker failed to operate',`[XIC(BKR_${b.id}.FailClose),XIC(BKR_${b.id}.FailOpen),XIC(BKR_${b.id}.Discrepancy)]`,100)}
for(const b of BLOCKS)alm(b.tx+'_Overload',b.tx,'cause',2,b.what+' transformer overload',`XIC(AI_${b.tx}_Load.AlmH)`,2000);
alm('LDS_Leak','LDS','cause',1,'Leak detected in the data hall','XIC(I_LDS_Leak)',1000);
for(const b of BLOCKS){const g=b.gen;
 alm(g+'_EStop',g,'cause',1,b.what+' generator emergency stop',`XIC(I_${g}_EStop)`);
 alm(g+'_FailStart',g,'cause',1,b.what+' generator failed to start',`XIC(GEN_${g}.FailStart)`,0);
 alm(g+'_FailRun',g,'cause',1,b.what+' generator stopped unexpectedly',`XIC(GEN_${g}.FailRun)`,0);
 alm(g+'_Inhibit',g,'cause',3,b.what+' generator out of service',`XIC(Op_${g}_Inhibit)`);
 alm(g+'_LowFuel',g,'cause',2,b.what+' generator fuel low',`XIC(AI_${g}_Fuel.AlmL)`,5000)}
for(const m of MOTORS){alm(m.id+'_Fault',m.id,'cause',1,m.what+' fault contact',`XIC(I_${m.id}_Fault)`,100);
 alm(m.id+'_FailStart',m.id,'cause',1,m.what+' failed to start',`XIC(MTR_${m.id}.FailStart)`,0);
 alm(m.id+'_FailRun',m.id,'cause',1,m.what+' stopped unexpectedly',`XIC(MTR_${m.id}.FailRun)`,0)}
alm('HALL_ValveFail','HALL','cause',2,'Data hall cooling coil valve does not follow its command','XIC(MTR_SECP.Running)XIO(AI_HALL_Valve.SensorBad)GRT(HALL_ValveDev,10.0)',5000);
alm('SECP_SpeedFail','SECP','cause',2,'Secondary pump speed does not follow its command','XIC(MTR_SECP.Running)XIO(AI_SECP_Speed.SensorBad)GRT(SECP_Dev,10.0)',5000);
alm('AHU_ValveFail','AHU','cause',2,'Air handler chilled water valve does not follow its command','XIC(MTR_AHU.Running)XIO(AI_AHU_Valve.SensorBad)GRT(AHU_ValveDev,10.0)',5000);
alm('AHU_SpeedFail','AHU','cause',2,'Air handler supply fan speed does not follow its command','XIC(MTR_AHU.Running)XIO(AI_AHU_Fan.SensorBad)GRT(AHU_FanDev,10.0)',5000);
alm('AHU_Freeze','AHU','cause',1,'Air handler freeze stat tripped','XIC(I_AHU_Freeze)',100);
alm('VAV_DamperFail','VAV','cause',2,'VAV box damper does not follow its command','XIC(MTR_AHU.Running)XIO(AI_VAV_Damper.SensorBad)GRT(VAV_DamperDev,10.0)',5000);
alm('RTU_DamperFail','RTU','cause',2,'Rooftop unit outside air damper does not follow its command','XIC(MTR_RTU.Running)XIO(AI_RTU_Damper.SensorBad)GRT(RTU_DamperDev,10.0)',5000);
alm('RTU_CompFail','RTU','cause',2,'Rooftop unit compressor did not start','XIC(O_RTU_Comp_Run)XIO(I_RTU_Comp_Running)',8000);
for(const [n,c,d] of ANALOG)alm(n+'_Sensor',c,'cause',3,d+': sensor failed',`XIC(AI_${n}.SensorBad)`,1000);
alm('HALL_TempDiff','HALL','cause',3,'Data hall sensors disagree','XIC(HALL_DevHigh)',5000);
alm('HALL_RhHigh','HALL','cause',3,'Data hall humidity above 60 percent','XIC(AI_HALL_Rh.AlmH)',5000);
alm('CHEM_Quality','CHEM','cause',3,'Chilled water quality outside limits','XIC(AI_CHW_Cond.AlmH)',5000);
alm('HALL_FiltersDirty','HALL','cause',4,'Data hall air filters need changing','XIC(AI_HALL_FilterDp.AlmH)',5000);
alm('AHU_FiltersDirty','AHU','cause',4,'Air handler filters need changing','XIC(AI_AHU_FilterDp.AlmH)',5000);
for(const b of BLOCKS){const s=b.swb;
 alm(b.tx+'_WindingHigh',b.tx,'symptom',2,b.what+' transformer winding hot',`XIC(AI_${b.tx}_Wind.AlmH)`,2000);
 alm(s+'_Dead',s,'symptom',1,b.what+' switchboard has no voltage',`XIO(I_${s}_VoltOk)`,2000);
 alm(s+'_Transfer',s,'symptom',1,b.what+' changeover failed',`[EQU(ATS_${s}.SeqStep,90),XIC(ATS_${s}.WaitFail)]`,0);
 alm(s+'_Interlock',s,'symptom',1,b.what+' utility and generator breakers closed together',`XIC(BKR_${b.main}.IsClosed)XIC(BKR_${b.own}.IsClosed)`,100)}
for(const u of UPS){alm(u.id+'_OnBattery',u.id,'symptom',2,u.what+' on battery',`XIC(I_${u.id}_OnBattery)`,1000);alm(u.id+'_Low',u.id,'symptom',1,u.what+' charge low',`XIC(AI_${u.id}_Soc.AlmL)`,1000)}
for(const m of MOTORS.filter(m=>!m.standby))alm(m.id+'_Stopped',m.id,'symptom',2,m.what+' not running',`XIO(MTR_${m.id}.Running)`,5000);
alm('CHW_PressLow','ET','symptom',2,'Chilled water loop pressure low','XIC(AI_CHW_Press.AlmL)',1000);
alm('MUW_LongRun','MUW','symptom',2,'Make-up water pump running for a long time','XIC(MTR_MUW.Running)',60000);
alm('TES_Discharging','TES','symptom',2,'Thermal storage discharging','XIC(MTR_SECP.Running)XIC(CHW_Short)XIO(AI_TES_Level.AlmLL)',5000);
alm('TES_Empty','TES','symptom',1,'Thermal storage used up','XIC(CHW_Short)XIC(AI_TES_Level.AlmLL)',1000);
alm('HALL_TempHigh','HALL','symptom',2,'Data hall above 27 degrees C','GRT(HALL_Temp,27.0)',5000);
alm('HALL_TempCrit','HALL','symptom',1,'Data hall above 32 degrees C','GRT(HALL_Temp,32.0)',5000);
for(const a of ALARMS){device(a.tag,'A_Alarm',a.comp,a.desc);internal('Cond_'+a.id)}

add('SOE','U_Event','value','','Sequence of events, a ring of 100 entries',{dim:100});
value('SOE_Next','DINT','','Next entry to be written');value('SOE_Total','DINT','','Events since reset');
value('FO_Code','DINT','','First-out: code of the first cause since reset, 0 = none');value('FO_Time','LINT','','First-out: controller time, microseconds');
internal('Clock_Now','LINT');

/* ---------- control routines (Ladder) ---------- */
// Block settings are written once after a download, then kept, so values tuned on site survive a restart.
// the coil valve holds the hall temperature; the pumps hold the loop pressure the valve draws from (open valve, lower pressure, faster pumps)
const settings={'MTR_CH':{RestartMs:60000},'LOOP_SECP':{SP:100,Dir:-1,Kp:0.1,Ki:0.2,Lo:40},'LOOP_HALL':{SP:24,Lo:10},
 // air side: duct static like the pump loop (fan speeds up when static is low); supply air like the hall valve; the VAV damper keeps a minimum airflow; the outside air damper keeps a minimum fresh air
 'LOOP_AHU_FAN':{SP:100,Dir:-1,Kp:0.1,Ki:0.2,Lo:30},'LOOP_AHU_VALVE':{SP:14,Lo:0},'LOOP_VAV':{SP:22,Kp:10,Ki:0.5,Lo:20},'LOOP_RTU':{SP:18,Kp:5,Ki:0.2,Lo:20}};
for(const [n,,,lo,hi,lim] of ANALOG)settings['AI_'+n]={ScaleLo:lo,ScaleHi:hi,...lim};
for(const a of ALARMS)settings[a.tag]={DelayMs:a.delay};
const init=[
 ['First scan: start up again','XIC(S:FS)OTU(SYS_RunUp);'],
 ['Time the start-up','XIO(SYS_RunUp)TON(SYS_StartTmr,?,?);'],
 ['The plant has settled','XIC(SYS_StartTmr.DN)OTL(SYS_RunUp);'],
 ['Alarms are suppressed during start-up','XIO(SYS_RunUp)OTE(SYS_Starting);'],
 ...tags.filter(t=>t.kind==='device').map(t=>{const block=AOIS.find(a=>a.name===t.type);
  // BOOL settings are left out: MOV cannot write a BOOL, and they start from the block's default value
  return[`Settings: ${t.desc}`,'XIO(SYS_Configured)'+block.params.filter(p=>p[4].init!==undefined&&p[1]!=='BOOL')
   .map(([n,type,,,o])=>{const v=settings[t.name]?.[n]??o.init;return`MOV(${type==='REAL'?Number(v).toFixed(1):v},${t.name}.${n})`}).join('')+';']}),
 ['Settings are written','OTL(SYS_Configured);']];

const signals=[
 ...ANALOG.map(([n,,d,,,,pv])=>[d,`A_Analog(AI_${n},I_${n}_Raw,${pv});`]),
 ...AREAS.map(([a,d])=>[d,`A_Watchdog(WD_${a},I_COMM_${a}_Beat);`]),
 ...['UA','UB'].map(u=>[`${u} healthy: voltage in limits and sensor good`,`XIO(AI_${u}_Volt.AlmL)XIO(AI_${u}_Volt.AlmH)XIO(AI_${u}_Volt.SensorBad)OTE(${u}_Ok);`]),
 ['Battery UPS input available','[XIC(UA_Ok),XIC(UB_Ok)]OTE(UPSIN_Ok);'],
 ...BLOCKS.map(b=>[b.what+' utility supply reaches the transformer',`XIC(UPSIN_Ok)[XIC(BKR_UPSTXU_UPSOUT.IsClosed),XIC(BKR_UPSIN_UPSOUT.IsClosed)]XIC(BKR_${b.feed}.IsClosed)OTE(${b.tx}_GridOk);`])];

const gens=BLOCKS.flatMap(({what,tx,swb,gen,main,own})=>[
 [what+': generator available',`XIO(GEN_${gen}.FailStart)XIO(GEN_${gen}.FailRun)XIO(I_${gen}_EStop)XIO(Op_${gen}_Inhibit)OTE(GenOk_${gen});`],
 [what+': changeover sequence',`A_Transfer(ATS_${swb},${tx}_GridOk,Op_Gen_Auto,GEN_${gen}.Ready,GenOk_${gen},BKR_${main}.IsClosed,BKR_${main}.IsOpen,BKR_${main}.Tripped,BKR_${main}.Healthy,BKR_${own}.IsClosed,BKR_${own}.IsOpen,BKR_${own}.Healthy,Op_Reset,CmdMain_${swb},CmdGen_${swb},Demand_${swb});`],
 [what+': engine demand from the sequence or the operator',`[XIC(Demand_${swb}),XIC(Op_${gen}_ManualStart)]XIO(Op_${gen}_Inhibit)OTE(GenRun_${gen});`],
 [what+': engine sequence',`A_Generator(GEN_${gen},GenRun_${gen},I_${gen}_EStop,I_${gen}_Running,Op_Reset,O_${gen}_Start);`]]);

const breakers=BREAKERS.flatMap(b=>[
 [b.what+': close request',(b.cmd||'')+`OTE(Cmd_${b.id});`],
 [b.what+': permit',(b.permit||'')+`OTE(Perm_${b.id});`],
 [b.what+': breaker',`A_Breaker(BKR_${b.id},Cmd_${b.id},Perm_${b.id},I_${b.id}_Closed,I_${b.id}_Open,I_${b.id}_Trip,Op_Reset,O_${b.id}_Close);`]]);

const protection=BLOCKS.map(({what,tx,feed})=>[what+' transformer over-temperature trip, held until cooled and reset. A broken sensor never trips',
 `[XIC(AI_${tx}_Wind.AlmHH),XIC(O_${feed}_Trip)XIO(Op_Reset),XIC(O_${feed}_Trip)XIC(AI_${tx}_Wind.AlmH)]OTE(O_${feed}_Trip);`]);

const motor=(id,request)=>[id+' control',`A_Motor(MTR_${id},${request},Perm_${id},I_${id}_Running,I_${id}_Fault,Op_Reset,O_${id}_Run);`];
const cooling=[
 ['Primary pumps need the cooling switchboard and a usable chiller: without one, they would push warm water past the storage tank. Stopped pumps also wait out the chiller restart delay. Very low loop pressure stops them, so they never run dry','XIO(AI_CHW_Press.AlmLL)XIC(I_SWBM_VoltOk)XIC(BKR_SWBM_CH.IsClosed)XIO(MTR_CH.Faulted)[XIC(MTR_CHWP.RunOut),XIO(MTR_CH.Waiting)]OTE(Perm_CHWP);'],motor('CHWP','Perm_CHWP'),
 ['Prove primary flow for 10 s before the chillers','XIC(MTR_CHWP.Running)TON(CHW_FlowTmr,?,?);'],
 ['Chillers need power, their feeder and flow','XIC(I_SWBM_VoltOk)XIC(BKR_SWBM_CH.IsClosed)XIC(CHW_FlowTmr.DN)OTE(Perm_CH);'],motor('CH','Perm_CH'),
 ['Secondary pumps are fed by the cooling UPS, and never run dry','XIC(I_UPSM_OutputOk)XIO(AI_CHW_Press.AlmLL)OTE(Perm_SECP);'],motor('SECP','Perm_SECP'),
 ['Top up the water loop: start below 90 percent pressure, stop at 99. A broken sensor never starts it','[LES(CHW_PressPct,90.0),XIC(MUW_Call)LES(CHW_PressPct,99.0)]XIO(AI_CHW_Press.SensorBad)OTE(MUW_Call);'],
 ['The make-up pump needs the cooling switchboard','XIC(I_SWBM_VoltOk)OTE(Perm_MUW);'],motor('MUW','MUW_Call'),
 ['The data hall units have no modelled power supply, so they are always permitted','OTE(Perm_CDU)OTE(Perm_CAHU)OTE(Perm_FWU);'],
 ...['CDU','CAHU','FWU'].map(id=>motor(id,'Perm_'+id)),
 ['The electrical room air handler needs the cooling switchboard. The freeze stat stops its fan','XIC(I_SWBM_VoltOk)XIO(I_AHU_Freeze)OTE(Perm_AHU);'],motor('AHU','Perm_AHU'),
 ['Short of cooling','[XIO(MTR_CH.Running),XIO(MTR_CHWP.Running),GRT(HALL_LoadPct,120.0)]OTE(CHW_Short);'],
// data hall temperature: the middle of three good sensors, so one wrong sensor is outvoted;
 // of two good sensors the higher (cautious: they cannot outvote each other); of one, that one
 ...(()=>{const ok=x=>`XIO(AI_HALL_Temp${x}.SensorBad)`,bad=x=>`XIC(AI_HALL_Temp${x}.SensorBad)`,v=x=>`HALL_Temp${x}_C`,all=ok('A')+ok('B')+ok('C');
  return[['Use sensor A',`${ok('A')}MOV(${v('A')},HALL_Temp);`],
   ['Use sensor B if A has failed',`${bad('A')}${ok('B')}MOV(${v('B')},HALL_Temp);`],
   ['Use sensor C if A and B have failed',`${bad('A')}${bad('B')}${ok('C')}MOV(${v('C')},HALL_Temp);`],
   ['C failed: the higher of A and B',`${ok('A')}${ok('B')}${bad('C')}GRT(${v('B')},HALL_Temp)MOV(${v('B')},HALL_Temp);`],
   ['B failed: the higher of A and C',`${ok('A')}${bad('B')}${ok('C')}GRT(${v('C')},HALL_Temp)MOV(${v('C')},HALL_Temp);`],
   ['A failed: the higher of B and C',`${bad('A')}${ok('B')}${ok('C')}GRT(${v('C')},HALL_Temp)MOV(${v('C')},HALL_Temp);`],
   ['All good: the lower and higher of A and B',`${all}MOV(${v('A')},HALL_Lo)MOV(${v('B')},HALL_Hi)GRT(${v('A')},${v('B')})MOV(${v('B')},HALL_Lo)MOV(${v('A')},HALL_Hi);`],
   ['All good: start from C',`${all}MOV(${v('C')},HALL_Temp);`],
   ['All good: C is below both, so the lower of A and B is the middle',`${all}LES(${v('C')},HALL_Lo)MOV(HALL_Lo,HALL_Temp);`],
   ['All good: C is above both, so the higher of A and B is the middle',`${all}GRT(${v('C')},HALL_Hi)MOV(HALL_Hi,HALL_Temp);`],
   ['Largest difference between a good sensor and the value used','MOV(0,HALL_Dev);'],
   ...['A','B','C'].map(x=>[`Sensor ${x} difference`,`${ok(x)}SUB(${v(x)},HALL_Temp,HALL_DevX)ABS(HALL_DevX,HALL_DevX)GRT(HALL_DevX,HALL_Dev)MOV(HALL_DevX,HALL_Dev);`]),
   ['Sensors disagree','GRT(HALL_Dev,3.0)OTE(HALL_DevHigh);'],
   ['No usable hall temperature',`${bad('A')}${bad('B')}${bad('C')}OTE(HALL_NoSensor);`]]})(),
 ['Data hall coil valve holds the hall temperature. Blind or with the pumps stopped, it opens fully','A_Loop(LOOP_HALL,HALL_Temp,MTR_SECP.Running,HALL_NoSensor,Op_HALL_ValveManual,Op_HALL_ValveSet,O_HALL_Valve_Raw);'],
 ['Difference between the valve position and its command','SUB(HALL_ValvePct,LOOP_HALL.OutPct,HALL_ValveDev)ABS(HALL_ValveDev,HALL_ValveDev);'],
 ['Secondary pump speed holds the loop pressure. Without a pressure reading it runs full','A_Loop(LOOP_SECP,SECP_DpPct,MTR_SECP.Running,AI_SECP_Dp.SensorBad,Op_SECP_SpeedManual,Op_SECP_SpeedSet,O_SECP_Speed_Raw);'],
 ['Difference between the speed and its command','SUB(SECP_SpeedPct,LOOP_SECP.OutPct,SECP_Dev)ABS(SECP_Dev,SECP_Dev);']];

// building air side: air handler, VAV box and rooftop unit, each held by the same loop block as the water side
const air=[
 ['Air handler supply fan speed holds the duct static pressure. Without a reading it runs full','A_Loop(LOOP_AHU_FAN,AHU_StaticPct,MTR_AHU.Running,AI_AHU_Static.SensorBad,Op_AHU_FanManual,Op_AHU_FanSet,O_AHU_Fan_Raw);'],
 ['Air handler chilled water valve holds the supply air temperature. Blind or with the fan stopped, it opens fully (freeze protection)','A_Loop(LOOP_AHU_VALVE,AHU_SatC,MTR_AHU.Running,AI_AHU_Sat.SensorBad,Op_AHU_ValveManual,Op_AHU_ValveSet,O_AHU_Valve_Raw);'],
 ['Difference between the fan speed and its command','SUB(AHU_FanPct,LOOP_AHU_FAN.OutPct,AHU_FanDev)ABS(AHU_FanDev,AHU_FanDev);'],
 ['Difference between the chilled water valve and its command','SUB(AHU_ValvePct,LOOP_AHU_VALVE.OutPct,AHU_ValveDev)ABS(AHU_ValveDev,AHU_ValveDev);'],
 ['VAV box damper holds the zone temperature while the air handler runs, with a minimum airflow','A_Loop(LOOP_VAV,VAV_ZoneC,MTR_AHU.Running,AI_VAV_Zone.SensorBad,Op_VAV_DamperManual,Op_VAV_DamperSet,O_VAV_Damper_Raw);'],
 ['Difference between the VAV damper and its command','SUB(VAV_DamperPct,LOOP_VAV.OutPct,VAV_DamperDev)ABS(VAV_DamperDev,VAV_DamperDev);'],
 ['The rooftop unit needs the building services switchboard','XIC(I_SWBB_VoltOk)OTE(Perm_RTU);'],motor('RTU','Perm_RTU'),
 ['Rooftop unit outside air damper holds the mixed air temperature (free cooling), with a minimum fresh air','A_Loop(LOOP_RTU,RTU_MixC,MTR_RTU.Running,AI_RTU_Mix.SensorBad,Op_RTU_DamperManual,Op_RTU_DamperSet,O_RTU_Damper_Raw);'],
 ['Difference between the rooftop damper and its command','SUB(RTU_DamperPct,LOOP_RTU.OutPct,RTU_DamperDev)ABS(RTU_DamperDev,RTU_DamperDev);'],
 ['Compressor rest time: it waits one minute after stopping before it starts again','XIO(O_RTU_Comp_Run)TON(RTU_RestTmr,?,?);'],
 ['Compressor starts above 25 degrees C and runs down to 23, only with the fan running and a usable zone sensor','XIC(MTR_RTU.Running)XIO(AI_RTU_Zone.SensorBad)[GRT(RTU_ZoneC,25.0)XIC(RTU_RestTmr.DN),XIC(O_RTU_Comp_Run)GRT(RTU_ZoneC,23.0)]OTE(O_RTU_Comp_Run);']];

const alarms=ALARMS.flatMap(a=>[
 [`${a.code} ${a.desc}`,`${a.when}OTE(Cond_${a.id});`],
 ['Alarm block',`A_Alarm(${a.tag},Cond_${a.id},Op_Ack,Op_Reset,SYS_Starting);`]]);

const events=[
 ['Read the controller clock','GSV(WallClockTime,,CurrentValue,Clock_Now);'],
 ['Operator reset: clear the first-out and event list once','XIC(Op_Reset)ONS(SYS_ResetOns)CLR(FO_Code)CLR(SOE_Next)CLR(SOE_Total);'],
 ...ALARMS.filter(a=>a.cls==='cause').map(a=>[`First-out ${a.code}`,`XIC(${a.tag}.NewAlm)EQU(FO_Code,0)COP(Clock_Now,FO_Time,1)MOV(${a.code},FO_Code);`]),
 ...ALARMS.map(a=>[`Event ${a.code}: ${a.desc}`,`XIC(${a.tag}.NewAlm)MOV(${a.code},SOE[SOE_Next].Code)MOV(${a.pri},SOE[SOE_Next].Priority)COP(Clock_Now,SOE[SOE_Next].Time,1)ADD(SOE_Total,1,SOE_Total)ADD(SOE_Next,1,SOE_Next)GEQ(SOE_Next,100)CLR(SOE_Next);`])];

const housekeeping=[
 ['Operator reset lasts 1 s so every device sees it','XIC(Op_Reset)TON(SYS_ResetTmr,?,?);'],['End of reset','XIC(SYS_ResetTmr.DN)OTU(Op_Reset);'],
 ['Acknowledge lasts 1 s','XIC(Op_Ack)TON(SYS_AckTmr,?,?);'],['End of acknowledge','XIC(SYS_AckTmr.DN)OTU(Op_Ack);']];

const ladder={Init:init,Signals:signals,Breakers:breakers,Generators:gens,Protection:protection,Cooling:cooling,Air:air,Alarms:alarms,Events:events,Housekeeping:housekeeping};

/* ---------- plant simulation (Structured Text): stands in for the field wiring ---------- */
const P=(name,type='BOOL',init)=>internal('P_'+name,type,init===undefined?{}:{init});
for(const b of BREAKERS){P(b.id+'_Pos','DINT',b.closed?3:0);P(b.id+'_Trip')}
for(const b of BLOCKS){P(b.tx);P(b.swb+'_Grid');P(b.gen+'_Run','DINT');P(b.gen+'_Fuel','REAL',92);P(b.tx+'_Wind','REAL',45);P(b.tx+'_Load','REAL')}
for(const m of MOTORS){P(m.id+'_Run','DINT');P(m.id+'_Power')}
for(const u of UPS)P(u.id+'_Soc','REAL',100);
P('RComp','DINT');
for(const n of ['UPSIN','UpsGrid','UpsOut'])P(n);
for(const [n,init] of [['Factor',1],['Target',0],['Spare',0],['Cool',0],['Level',100],['Temp',22],['HallLoad',0],['Air',1],['Foul',0],['Press',100],['AFan',0],['AStatic',0],['AValve',0],['ACoil',0],['ATarget',24],['ASat',24],['VDamper',0],['VCool',0],['VZone',24],['RDamper',0],['RCool',0],['RZone',27],['RMix',20],['Speed',0],['Flow',0],['Valve',0],['Dp',0],['Root',1]])P(n,'REAL',init);

const raw=(name,value,lo,hi,fault)=>(fault?`IF ${fault} THEN I_${name}_Raw := 0.0; ELSE `:'')+`I_${name}_Raw := 4.0 + (${value} - ${lo}.0) / ${hi-lo}.0 * 16.0;`+(fault?' END_IF;':'');
const clamp=(t,lo='0.0',hi='100.0')=>`IF ${t} > ${hi} THEN ${t} := ${hi}; END_IF;
IF ${t} < ${lo} THEN ${t} := ${lo}; END_IF;`;
const area=(a,body)=>`// ${a} signals freeze when communication is lost
IF NOT Sim_COMM_${a} THEN
I_COMM_${a}_Beat := I_COMM_${a}_Beat + 1;
${body}
END_IF;`;
const plant=`IF Sim_Enable THEN
IF Sim_Overload THEN P_Factor := 2.2; ELSE P_Factor := 1.0; END_IF;
// breaker mechanisms: 3 scans of travel
${BREAKERS.map(({id,stuck})=>{const trip=[TRIP_INJECT.includes(id)&&`Sim_${id}_Trip`,BLOCKS.some(b=>b.feed===id)&&`O_${id}_Trip`].filter(Boolean).join(' OR ');
 return`${trip?`IF ${trip} THEN P_${id}_Trip := 1; ELSIF Op_Reset THEN P_${id}_Trip := 0; END_IF;\n`:''}IF P_${id}_Trip THEN P_${id}_Pos := 0;
ELSIF ${stuck?`NOT Sim_${id}_Stuck AND `:''}O_${id}_Close AND (P_${id}_Pos < 3) THEN P_${id}_Pos := P_${id}_Pos + 1;
ELSIF ${stuck?`NOT Sim_${id}_Stuck AND `:''}NOT O_${id}_Close AND (P_${id}_Pos > 0) THEN P_${id}_Pos := P_${id}_Pos - 1; END_IF;`}).join('\n')}
// power flow
P_UPSIN := NOT Sim_UA_Loss OR NOT Sim_UB_Loss;
P_UpsGrid := P_UPSIN AND ((P_UPSTXU_UPSOUT_Pos >= 3) OR (P_UPSIN_UPSOUT_Pos >= 3));
P_UpsOut := P_UpsGrid OR (NOT P_UPSIN AND (P_UPSTXU_UPSOUT_Pos >= 3) AND (P_BATT_Soc > 0.0));
${BLOCKS.map(({tx,swb,gen,feed,main,own,load})=>`// ${swb}
P_${tx} := P_UpsOut AND (P_${feed}_Pos >= 3);
P_${swb}_Grid := P_${tx} AND (P_${main}_Pos >= 3);
IF O_${gen}_Start AND NOT Sim_${gen}_FailStart AND (P_${gen}_Run < 30) THEN P_${gen}_Run := P_${gen}_Run + 1; END_IF;
IF NOT O_${gen}_Start OR Sim_${gen}_FailRun OR Sim_${gen}_EStop THEN P_${gen}_Run := 0; END_IF;
IF Sim_${gen}_LowFuel THEN P_${gen}_Fuel := 10.0; ELSIF Op_Reset THEN P_${gen}_Fuel := 92.0; END_IF;
I_${swb}_VoltOk := P_${swb}_Grid OR ((P_${gen}_Run >= 30) AND (P_${own}_Pos >= 3));
IF P_${swb}_Grid THEN P_${tx}_Load := ${load}.0 * P_Factor; ELSE P_${tx}_Load := 0.0; END_IF;
IF P_${tx} THEN P_Target := 55.0 + 95.0 * (P_${tx}_Load / 100.0) * (P_${tx}_Load / 100.0); ELSE P_Target := 30.0; END_IF;
P_${tx}_Wind := P_${tx}_Wind + (P_Target - P_${tx}_Wind) * 0.1 / 60.0;`).join('\n')}
${area('Power',`${BREAKERS.map(({id})=>`I_${id}_Closed := P_${id}_Pos >= 3;
I_${id}_Open := P_${id}_Pos <= 0;
I_${id}_Trip := P_${id}_Trip;`).join('\n')}
IF Sim_UA_Loss THEN I_UA_Volt_Raw := 4.0; ELSE ${raw('UA_Volt','100.0',0,120)} END_IF;
IF Sim_UB_Loss THEN I_UB_Volt_Raw := 4.0; ELSE ${raw('UB_Volt','100.0',0,120)} END_IF;
${BLOCKS.map(({tx,gen})=>`${raw(tx+'_Load',`P_${tx}_Load`,0,300)}
${raw(tx+'_Wind',`P_${tx}_Wind`,0,250,tx==='TXI'&&'Sim_TXI_WindSensor')}
I_${gen}_Running := P_${gen}_Run >= 30;
I_${gen}_EStop := Sim_${gen}_EStop;
${raw(gen+'_Fuel',`P_${gen}_Fuel`,0,100)}`).join('\n')}`)}
${area('UPS',`I_BATT_OnBattery := NOT P_UPSIN AND (P_SWBI_Grid OR P_SWBM_Grid OR P_SWBB_Grid);
I_UPSM_OnBattery := NOT I_SWBM_VoltOk AND (P_UPSM_Soc > 0.0);
I_UPSS_OnBattery := NOT I_SWBB_VoltOk AND (P_UPSS_Soc > 0.0);
I_UPSM_OutputOk := I_SWBM_VoltOk OR I_UPSM_OnBattery;
${UPS.map(({id,drain})=>`IF I_${id}_OnBattery THEN P_${id}_Soc := P_${id}_Soc - ${drain} * 0.1; ELSE P_${id}_Soc := P_${id}_Soc + 0.01; END_IF;
${clamp(`P_${id}_Soc`)}
${raw(id+'_Soc',`P_${id}_Soc`,0,100)}`).join('\n')}`)}
// machines: 2 s to report running
P_CHWP_Power := I_SWBM_VoltOk;
P_CH_Power := I_SWBM_VoltOk AND (P_SWBM_CH_Pos >= 3);
P_SECP_Power := I_UPSM_OutputOk;
P_CDU_Power := 1;
P_CAHU_Power := 1;
P_FWU_Power := 1;
P_AHU_Power := I_SWBM_VoltOk;
P_RTU_Power := I_SWBB_VoltOk;
P_MUW_Power := I_SWBM_VoltOk;
${MOTORS.map(({id})=>`IF O_${id}_Run AND P_${id}_Power AND NOT Sim_${id}_Fail AND NOT Sim_${id}_Overload THEN
IF P_${id}_Run < 20 THEN P_${id}_Run := P_${id}_Run + 1; END_IF;
ELSE P_${id}_Run := 0; END_IF;`).join('\n')}
// cooling water and data hall
IF I_SWBI_VoltOk THEN P_HallLoad := 100.0 * P_Factor; ELSE P_HallLoad := 0.0; END_IF;
IF (P_CH_Run >= 20) AND (P_CHWP_Run >= 20) THEN P_Spare := 1.2 - P_HallLoad / 100.0; ELSE P_Spare := 0.0 - P_HallLoad / 100.0; END_IF;
IF (P_SECP_Run >= 20) AND (P_Spare < 0.0) THEN P_Level := P_Level + P_Spare * 20.0 * 0.1 / 60.0;
ELSIF P_SECP_Run >= 20 THEN P_Level := P_Level + P_Spare * 40.0 * 0.1 / 60.0; END_IF;
${clamp('P_Level')}
IF (P_SECP_Run >= 20) AND ((P_Level > 0.0) OR ((P_CH_Run >= 20) AND (P_CHWP_Run >= 20))) THEN P_Cool := 1.0; ELSE P_Cool := 0.0; END_IF;
// water loop pressure: a leak drains it, the make-up pump refills it a little faster
IF Sim_Leak THEN P_Press := P_Press - 0.4 * 0.1; END_IF;
IF P_MUW_Run >= 20 THEN P_Press := P_Press + 0.5 * 0.1; END_IF;
${clamp('P_Press')}
// each data hall unit carries a share of the heat: losing any one overheats the hall
P_Air := 0.0;
IF P_CDU_Run >= 20 THEN P_Air := P_Air + 0.4; END_IF;
IF P_CAHU_Run >= 20 THEN P_Air := P_Air + 0.3; END_IF;
IF P_FWU_Run >= 20 THEN P_Air := P_Air + 0.3; END_IF;
// clogging filters cut every unit's air, to 40% after 20 min; new filters (fault off) restore it
IF Sim_HALL_Filters THEN P_Foul := P_Foul + 0.1 / 1200.0; ELSE P_Foul := 0.0; END_IF;
${clamp('P_Foul','0.0','1.0')}
P_Air := P_Air * (1.0 - 0.6 * P_Foul);
// secondary pump drive: it follows the command unless it is stuck. Less water flow leaves the hall warmer
IF P_SECP_Run < 20 THEN P_Speed := 0.0; ELSIF Sim_SECP_SpeedStuck THEN P_Speed := 15.0; ELSE P_Speed := (O_SECP_Speed_Raw - 4.0) / 0.16; END_IF;
// coil valve: follows its command unless stuck. The pumps' pressure falls as the valve opens; flow is valve times root of pressure
IF Sim_HALL_ValveStuck THEN P_Valve := 15.0; ELSE P_Valve := (O_HALL_Valve_Raw - 4.0) / 0.16; END_IF;
${clamp('P_Valve')}
P_Dp := 300.0 * (P_Speed / 100.0) * (P_Speed / 100.0) / (1.0 + (P_Valve / 100.0) * (P_Valve / 100.0));
// ponytail: square root by one Newton step per scan (the interpreter has no SQRT); it settles within a second
IF P_Root < 0.01 THEN P_Root := 0.01; END_IF;
P_Root := (P_Root + P_Dp / 100.0 / P_Root) / 2.0;
${clamp('P_Root','0.01','1.5')}
P_Flow := P_Valve / 100.0 * P_Root;
${clamp('P_Flow','0.0','1.0')}
IF (P_Cool > 0.0) AND (P_Air > 0.0) THEN P_Target := 21.0 + (P_HallLoad / (140.0 * P_Air) - 0.72) * 45.0; ELSE P_Target := 60.0; END_IF;
${clamp('P_Target','21.0','60.0')}
P_Target := P_Target + (1.0 - P_Flow) * (1.0 - P_Flow) * 20.0;
P_Temp := P_Temp + (P_Target - P_Temp) * 0.1 / 90.0;
// building air side. Air handler: the fan drive follows its command unless stuck; static pressure rises with the square of the speed
IF P_AHU_Run < 20 THEN P_AFan := 0.0; ELSIF Sim_AHU_FanStuck THEN P_AFan := 15.0; ELSE P_AFan := (O_AHU_Fan_Raw - 4.0) / 0.16; END_IF;
${clamp('P_AFan')}
P_AStatic := 100.0 * (P_AFan / 60.0) * (P_AFan / 60.0);
${clamp('P_AStatic','0.0','190.0')}
// chilled water valve: stuck nearly closed, or following its command. The coil cools only with chilled water and a running fan
IF Sim_AHU_ValveStuck THEN P_AValve := 15.0; ELSE P_AValve := (O_AHU_Valve_Raw - 4.0) / 0.16; END_IF;
${clamp('P_AValve')}
IF (P_Cool > 0.0) AND (P_AHU_Run >= 20) THEN P_ACoil := P_AValve / 50.0; ELSE P_ACoil := 0.0; END_IF;
${clamp('P_ACoil','0.0','1.2')}
P_ATarget := 26.0 - 12.0 * P_ACoil;
P_ASat := P_ASat + (P_ATarget - P_ASat) * 0.1 / 30.0;
// VAV box: its damper lets the cold supply air into the zone
IF Sim_VAV_DamperStuck THEN P_VDamper := 15.0; ELSE P_VDamper := (O_VAV_Damper_Raw - 4.0) / 0.16; END_IF;
${clamp('P_VDamper')}
IF P_AHU_Run >= 20 THEN P_VCool := P_VDamper / 100.0 * (26.0 - P_ASat) / 12.0; ELSE P_VCool := 0.0; END_IF;
${clamp('P_VCool','0.0','1.0')}
P_VZone := P_VZone + (27.0 - 6.0 * P_VCool - P_VZone) * 0.1 / 90.0;
// rooftop unit: outside air damper (free cooling) and a compressor that needs the fan
IF Sim_RTU_DamperStuck THEN P_RDamper := 15.0; ELSE P_RDamper := (O_RTU_Damper_Raw - 4.0) / 0.16; END_IF;
${clamp('P_RDamper')}
IF O_RTU_Comp_Run AND (P_RTU_Run >= 20) AND NOT Sim_RTU_CompFail AND (P_RComp < 20) THEN P_RComp := P_RComp + 1;
ELSIF (NOT O_RTU_Comp_Run) OR (P_RTU_Run < 20) OR Sim_RTU_CompFail THEN P_RComp := 0; END_IF;
IF P_RTU_Run >= 20 THEN P_RCool := P_RDamper / 100.0 * 0.5; ELSE P_RCool := 0.0; END_IF;
IF P_RComp >= 20 THEN P_RCool := P_RCool + 0.5; END_IF;
P_RZone := P_RZone + (28.0 - 8.0 * P_RCool - P_RZone) * 0.1 / 120.0;
P_RMix := P_RZone * (1.0 - P_RDamper / 100.0) + 15.0 * P_RDamper / 100.0;
${area('Cooling',`${MOTORS.map(({id})=>`I_${id}_Running := P_${id}_Run >= 20;
I_${id}_Fault := Sim_${id}_Overload;`).join('\n')}
${raw('TES_Level','P_Level',0,100)}
${raw('CHW_Press','P_Press',0,150)}
${raw('SECP_Speed','P_Speed',0,100)}
${raw('SECP_Dp','P_Dp',0,200)}
${raw('HALL_Valve','P_Valve',0,100)}
IF Sim_CHEM_Fail THEN ${raw('CHW_Cond','150.0',0,200)} ELSE ${raw('CHW_Cond','40.0',0,200)} END_IF;
${raw('HALL_TempA','P_Temp',0,60,'Sim_HALL_SensorA')}
IF Sim_HALL_DriftB THEN ${raw('HALL_TempB','(P_Temp + 8.0)',0,60)} ELSE ${raw('HALL_TempB','P_Temp',0,60)} END_IF;
${raw('HALL_TempC','P_Temp',0,60)}
${raw('HALL_Load','P_HallLoad',0,300)}
${raw('HALL_FilterDp','(50.0 + 55.0 * P_Foul)',0,200)}
IF Sim_HALL_Humid THEN ${raw('HALL_Rh','75.0',0,100)} ELSE ${raw('HALL_Rh','45.0',0,100)} END_IF;
${raw('AHU_Sat','P_ASat',0,50)}
${raw('AHU_Static','P_AStatic',0,200)}
${raw('AHU_Fan','P_AFan',0,100)}
${raw('AHU_Valve','P_AValve',0,100)}
IF Sim_AHU_Filters THEN ${raw('AHU_FilterDp','130.0',0,200)} ELSE ${raw('AHU_FilterDp','50.0',0,200)} END_IF;
I_AHU_Freeze := Sim_AHU_Freeze;
${raw('VAV_Zone','P_VZone',0,50)}
${raw('VAV_Damper','P_VDamper',0,100)}
${raw('RTU_Zone','P_RZone',0,50)}
${raw('RTU_Mix','P_RMix',0,50)}
${raw('RTU_Damper','P_RDamper',0,100)}
I_RTU_Comp_Running := P_RComp >= 20;
I_LDS_Leak := Sim_Leak;`)}
END_IF;`;

export const DEMO={name:'roottrace_demo',tags,types:UDTS,aois:AOIS,programs:[
 {name:'P_Sim',main:'Plant',routines:[{name:'Plant',st:plant}]},
 {name:'P_Control',main:'Main',routines:[
  {name:'Main',rungs:Object.keys(ladder).map(n=>['Run '+n,`JSR(${n},0);`])},
  ...Object.entries(ladder).map(([name,rungs])=>({name,rungs}))]}]};
