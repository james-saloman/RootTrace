// Building air side, one of each: electrical room air handler (AHU), fan coil unit (FCU), rooftop unit (RTU) with the VAV box
// it feeds, outdoor air unit (DOAS) and computer room air conditioner (CRAC). General practice, round demonstration values.
// demo.mjs turns these tables into tags, alarms, faults, control rungs and plant simulation. plant/plant.py mirrors `plant`.

// comp: the equipment a motor belongs to, when it is one part of it. standby: not running is no alarm. after: the fault that makes it run
export const MOTORS=[
 {id:'AHU',what:'Electrical room air handler fan wall'},{id:'FCU',what:'Fan coil unit fan'},{id:'RTU',what:'Rooftop unit supply fan'},{id:'DOAS',what:'Outdoor air unit supply fan'},
 {id:'RTU_C1',comp:'RTU',what:'Rooftop unit compressor 1',standby:true},{id:'RTU_C2',comp:'RTU',what:'Rooftop unit compressor 2',standby:true,after:'Sim_RTU_C1_Fail'},
 {id:'DOAS_C1',comp:'DOAS',what:'Outdoor air unit compressor',standby:true},
 {id:'CRAC_F1',comp:'CRAC',what:'Computer room air conditioner fan 1',standby:true},{id:'CRAC_F2',comp:'CRAC',what:'Computer room air conditioner fan 2',standby:true,after:'Sim_CRAC_F1_Fail'},
 {id:'CRAC_C1',comp:'CRAC',what:'Computer room air conditioner compressor',standby:true}];
export const POWER={AHU:'I_SWBM_VoltOk'};   // switchboard that feeds each motor; all others: building services
const supply=id=>POWER[id]??'I_SWBB_VoltOk';

const temp=(name,comp,desc)=>[name,comp,desc+', degrees C',0,60,{},name+'C'],pct=(name,comp,desc,hi=100,lim={})=>[name,comp,desc,0,hi,lim,name+'Pct'];
const waterUnit=(u,what,room)=>[temp(u+'_Room',u,`${what} ${room} temperature`),temp(u+'_Sat',u,what+' supply air temperature'),
 pct(u+'_Fan',u,what+' fan speed, percent'),pct(u+'_Valve',u,what+' chilled water valve position, percent open')];
export const ANALOG=[
 temp('OA_Temp','WSS','Outside air temperature'),pct('OA_Rh','WSS','Outside air relative humidity, percent'),
 ...waterUnit('AHU','Electrical room air handler','room'),temp('AHU_Ret','AHU','Electrical room air handler return air temperature'),
 temp('AHU_Cws','AHU','Electrical room air handler water supply temperature'),temp('AHU_Cwr','AHU','Electrical room air handler water return temperature'),
 pct('AHU_Flow','AHU','Electrical room air handler water flow, percent of design'),pct('AHU_Dp','AHU','Electrical room air handler supply differential pressure, percent of design',300),
 pct('AHU_FilterDp','AHU','Electrical room air handler filter pressure drop, percent of change limit',200,{LimH:100}),
 ...waterUnit('FCU','Fan coil unit','room'),
 temp('RTU_Sat','RTU','Rooftop unit supply air temperature'),temp('RTU_Mat','RTU','Rooftop unit mixed air temperature'),temp('RTU_Rat','RTU','Rooftop unit return air temperature'),
 pct('RTU_Static','RTU','Rooftop unit duct static pressure, percent of setpoint',500),pct('RTU_Fan','RTU','Rooftop unit supply fan speed, percent'),
 pct('RTU_OaDamper','RTU','Rooftop unit outside air damper position, percent open'),pct('RTU_RaDamper','RTU','Rooftop unit return air damper position, percent open'),
 pct('RTU_EaDamper','RTU','Rooftop unit exhaust air damper position, percent open'),
 ...[1,2].map(n=>pct(`RTU_C${n}_Suct`,'RTU',`Rooftop unit circuit ${n} suction pressure, percent of normal`,200,{LimL:60})),
 temp('VAV_Zone','VAV','VAV box zone temperature'),temp('VAV_Sat','VAV','VAV box supply air temperature'),pct('VAV_Flow','VAV','VAV box airflow, percent of design',200),
 pct('VAV_Damper','VAV','VAV box damper position, percent open'),
 temp('DOAS_Coil','DOAS','Outdoor air unit cooling coil leaving air temperature'),temp('DOAS_Sat','DOAS','Outdoor air unit supply air temperature'),
 pct('DOAS_RoomDp','DOAS','Outdoor air unit room pressure, percent of setpoint',500),pct('DOAS_Fan','DOAS','Outdoor air unit supply fan speed, percent'),
 pct('DOAS_FilterDp','DOAS','Outdoor air unit filter pressure drop, percent of change limit',200,{LimH:100}),
 temp('CRAC_Ret','CRAC','Computer room air conditioner return air temperature'),temp('CRAC_Sat','CRAC','Computer room air conditioner supply air temperature'),
 pct('CRAC_C1_Suct','CRAC','Computer room air conditioner suction pressure, percent of normal',200,{LimL:60})];

// on/off inputs: [name, component, description]
export const INPUTS=[
 ['AHU_FanFail','AHU','Electrical room air handler: one fan of the fan wall failed'],['AHU_Pan','AHU','Electrical room air handler condensate pan overflow'],['AHU_Leak','AHU','Electrical room air handler leak sensor'],
 ['FCU_Pan','FCU','Fan coil unit condensate pan overflow'],['FCU_Leak','FCU','Fan coil unit leak sensor'],['RTU_Filter','RTU','Rooftop unit dirty filter switch'],
 ['DOAS_Iso_Open','DOAS','Outdoor air unit isolation damper open contact'],
 ['CRAC_WaterFlow','CRAC','Computer room air conditioner water flow switch'],['CRAC_Smoke','CRAC','Computer room air conditioner return air smoke detector'],
 ['CRAC_Gas','CRAC','Computer room air conditioner refrigerant gas detector'],['CRAC_Flood','CRAC','Computer room air conditioner flood detector'],['CRAC_Filter','CRAC','Computer room air conditioner dirty filter switch']];
export const OUTPUTS=[['RTU_Heat_Run','RTU','Rooftop unit electric heater run output'],['VAV_Heat_Run','VAV','VAV box heating coil run output'],
 ['DOAS_Iso_Open','DOAS','Outdoor air unit isolation damper open output'],['CRAC_Water_Open','CRAC','Computer room air conditioner condenser water valve open output']];
// on/off values the screens show, then the program's own bits
export const STATES=[['RTU_Econ','RTU','Rooftop unit free cooling allowed'],['CRAC_FanOn','CRAC','Computer room air conditioner: a fan is running']];
export const FLAGS=['RTU_C1_Call','RTU_C2_Call','DOAS_C1_Call','CRAC_C1_Call','CRAC_F2_Call'],REALS=['RTU_Free'],TIMERS=[['RTU_StageTmr',15000]];

// loops: the output `name` holds `pv`. fb: the output has a position or speed feedback of the same name, checked against the command
const wall=(u,what)=>[
 {name:u+'_Fan',comp:u,what:what+' fan speed',holds:'the room temperature',pv:u+'_RoomC',bad:u+'_Room',run:u,fb:'Speed',set:{SP:24,Kp:10,Ki:.1,Lo:30,Off:0}},
 {name:u+'_Valve',comp:u,what:what+' chilled water valve',holds:'the supply air temperature',pv:u+'_SatC',bad:u+'_Sat',run:u,fb:'Valve',set:{SP:18,Kp:3,Ki:.1,Lo:0,Off:0}}];
export const LOOPS=[...wall('AHU','Electrical room air handler'),...wall('FCU','Fan coil unit'),
 {name:'RTU_Fan',comp:'RTU',what:'Rooftop unit supply fan speed',holds:'the duct static pressure',pv:'RTU_StaticPct',bad:'RTU_Static',run:'RTU',fb:'Speed',set:{SP:100,Dir:-1,Kp:.05,Ki:.1,Lo:30,Off:0}},
 {name:'RTU_OaDamper',comp:'RTU',what:'Rooftop unit outside air damper',holds:'the mixed air temperature',pv:'RTU_MatC',bad:'RTU_Mat',run:'RTU',fb:'Damper',set:{SP:14,Kp:3,Ki:.1,Lo:20,Hi:20,Off:0}},
 {name:'VAV_Flow',comp:'VAV',what:'VAV box airflow setpoint',holds:'the zone temperature',pv:'VAV_ZoneC',bad:'VAV_Zone',run:'RTU',set:{SP:22,Kp:10,Ki:.1,Lo:20,Off:20}},
 {name:'VAV_Damper',comp:'VAV',what:'VAV box damper',holds:'the airflow setpoint',pv:'VAV_FlowPct',bad:'VAV_Flow',run:'RTU',fb:'Damper',set:{SP:20,Dir:-1,Kp:.2,Ki:.3,Lo:5,Off:0}},
 {name:'DOAS_Fan',comp:'DOAS',what:'Outdoor air unit supply fan speed',holds:'the room pressure',pv:'DOAS_RoomDpPct',bad:'DOAS_RoomDp',run:'DOAS',fb:'Speed',set:{SP:100,Dir:-1,Kp:.05,Ki:.1,Lo:30,Off:0}}];
export const SETTINGS={...Object.fromEntries(LOOPS.map(l=>['LOOP_'+l.name,l.set])),...Object.fromEntries(['RTU_C1','RTU_C2','DOAS_C1','CRAC_C1'].map(c=>['MTR_'+c,{RestartMs:60000}]))};

// injected faults besides the motors': [name, description, alarm it must raise]
export const SIMS=[
 ...[['AHU','electrical room air handler'],['FCU','fan coil unit']].flatMap(([u,w])=>[[u+'_FanStuck',w+' fan drive sticks at low speed',u+'_SpeedFail'],[u+'_ValveStuck',w+' chilled water valve sticks nearly closed',u+'_ValveFail'],
  [u+'_Pan',w+' condensate pan overflows',u+'_Pan'],[u+'_Leak',w+' leaks water',u+'_Leak']]),
 ['AHU_FanFail','one fan of the electrical room fan wall fails','AHU_FanFail'],['AHU_Filters','electrical room air handler filters are blocked','AHU_FiltersDirty'],
 ['RTU_FanStuck','rooftop unit fan drive sticks at low speed','RTU_SpeedFail'],['RTU_DamperStuck','rooftop unit outside air damper sticks half open','RTU_DamperFail'],
 ['RTU_C1_LowCharge','rooftop unit circuit 1 loses refrigerant','RTU_C1_LowCharge'],['RTU_Filters','rooftop unit filters are blocked','RTU_FiltersDirty'],
 ['VAV_DamperStuck','VAV box damper sticks nearly closed','VAV_DamperFail'],
 ['DOAS_FanStuck','outdoor air unit fan drive sticks at low speed','DOAS_SpeedFail'],['DOAS_DamperStuck','outdoor air unit isolation damper closes and sticks','DOAS_DamperFail'],['DOAS_Filters','outdoor air unit filters are blocked','DOAS_FiltersDirty'],
 ['CRAC_WaterStuck','computer room air conditioner water valve sticks closed','CRAC_WaterFail'],['CRAC_Smoke','computer room air conditioner smoke detector trips','CRAC_Smoke'],
 ['CRAC_Gas','computer room air conditioner leaks refrigerant','CRAC_GasLeak'],['CRAC_Flood','computer room air conditioner flood detector trips','CRAC_Flood'],['CRAC_Filters','computer room air conditioner filters are blocked','CRAC_FiltersDirty']];

// alarms: [id, component, priority, text, condition, delay ms]
export const CAUSES=[
 ...LOOPS.filter(l=>l.fb).map(l=>[`${l.comp}_${l.fb}Fail`,l.comp,2,l.what+' does not follow its command',`XIC(MTR_${l.run}.Running)XIO(AI_${l.name}.SensorBad)GRT(${l.name}Dev,10.0)`,5000]),
 ['AHU_FanFail','AHU',2,'Electrical room air handler: one fan failed, the others speed up','XIC(I_AHU_FanFail)',1000],
 ...[['AHU','Electrical room air handler'],['FCU','Fan coil unit']].flatMap(([u,w])=>[[u+'_Pan',u,2,w+' condensate pan overflow, unit stopped',`XIC(I_${u}_Pan)`,500],[u+'_Leak',u,1,w+' water leak, unit stopped',`XIC(I_${u}_Leak)`,500]]),
 ['AHU_FiltersDirty','AHU',4,'Electrical room air handler filters need changing','XIC(AI_AHU_FilterDp.AlmH)',5000],['RTU_FiltersDirty','RTU',4,'Rooftop unit filters need changing','XIC(I_RTU_Filter)',5000],
 ['DOAS_FiltersDirty','DOAS',4,'Outdoor air unit filters need changing','XIC(AI_DOAS_FilterDp.AlmH)',5000],['CRAC_FiltersDirty','CRAC',4,'Computer room air conditioner filters need changing','XIC(I_CRAC_Filter)',5000],
 ...[['RTU',1,'Rooftop unit circuit 1'],['RTU',2,'Rooftop unit circuit 2'],['CRAC',1,'Computer room air conditioner']].map(([u,n,w])=>[`${u}_C${n}_LowCharge`,u,2,w+' refrigerant charge low',`XIC(MTR_${u}_C${n}.Running)XIC(AI_${u}_C${n}_Suct.AlmL)`,5000]),
 ['DOAS_DamperFail','DOAS',1,'Outdoor air unit isolation damper did not open','XIC(O_DOAS_Iso_Open)XIO(I_DOAS_Iso_Open)',3000],
 ['CRAC_WaterFail','CRAC',1,'Computer room air conditioner has no condenser water flow','XIC(O_CRAC_Water_Open)XIO(I_CRAC_WaterFlow)',3000],
 ['CRAC_Smoke','CRAC',1,'Computer room air conditioner smoke detected, unit stopped','XIC(I_CRAC_Smoke)',100],['CRAC_GasLeak','CRAC',1,'Computer room air conditioner refrigerant leak, compressor stopped','XIC(I_CRAC_Gas)',500],
 ['CRAC_Flood','CRAC',1,'Computer room air conditioner flood detected, water valve closed','XIC(I_CRAC_Flood)',500]];
export const SYMPTOMS=[['CRAC_Stopped','CRAC',2,'Computer room air conditioner fans not running','XIO(CRAC_FanOn)',5000],
 ...[['AHU','Electrical room','AHU_RoomC'],['FCU','Fan coil unit room','FCU_RoomC'],['VAV','VAV box zone','VAV_ZoneC'],['CRAC','Computer room','CRAC_RetC']].map(([u,w,pv])=>[u+'_Hot',u,2,w+' above 27 degrees C',`GRT(${pv},27.0)`,10000])];

const perm=(id,more='')=>`XIC(${supply(id)})${more}OTE(Perm_${id});`;
const held=(u,n,run,on,off)=>`${run}XIO(AI_${u}.SensorBad)[GRT(${u}C,${on}.0),XIC(${n})GRT(${u}C,${off}.0)]OTE(${n});`;   // on above one limit, off below a lower one
// motor(id, request) -> the rung of its motor block. Keys are the routine names
export const rungs=motor=>{
 const loop=name=>{const l=LOOPS.find(l=>l.name===name),man=`Op_${name}Manual,Op_${name}Set`;
  return[[`${l.what} holds ${l.holds}`,`A_Loop(LOOP_${name},${l.pv},MTR_${l.run}.Running,AI_${l.bad}.SensorBad,${man},O_${name}_Raw);`],
   ...(l.fb?[[`${l.what}: difference from its command`,`SUB(${name}Pct,LOOP_${name}.OutPct,${name}Dev)ABS(${name}Dev,${name}Dev);`]]:[])]};
 const waterUnit=(u,what)=>[[what+' needs its switchboard. Water in the pan or on the floor stops it, and its water valve closes',perm(u,`XIO(I_${u}_Pan)XIO(I_${u}_Leak)`)],motor(u,'Perm_'+u),...loop(u+'_Fan'),...loop(u+'_Valve')];
 return{
 AirWater:[...waterUnit('AHU','The electrical room air handler'),...waterUnit('FCU','The fan coil unit')],
 AirRooftop:[
  ['The rooftop unit needs the building services switchboard',perm('RTU')],motor('RTU','Perm_RTU'),...loop('RTU_Fan'),
  ['Free cooling is allowed while the outside air is at least 2 degrees colder than the return air','SUB(RTU_RatC,OA_TempC,RTU_Free)XIO(AI_OA_Temp.SensorBad)XIO(AI_RTU_Rat.SensorBad)GRT(RTU_Free,2.0)OTE(RTU_Econ);'],
  ['Free cooling: the outside air damper may open fully','XIC(RTU_Econ)MOV(100.0,LOOP_RTU_OaDamper.Hi);'],['Otherwise it stays at the minimum fresh air','XIO(RTU_Econ)MOV(20.0,LOOP_RTU_OaDamper.Hi);'],...loop('RTU_OaDamper'),
  ['The return damper closes as the outside air damper opens (4 mA against 20 mA)','SUB(24.0,O_RTU_OaDamper_Raw,O_RTU_RaDamper_Raw);'],['The exhaust damper follows the outside air damper','MOV(O_RTU_OaDamper_Raw,O_RTU_EaDamper_Raw);'],
  ['Electric heat starts with return air below 19 degrees C and runs up to 21, only with the fan running','XIC(MTR_RTU.Running)XIO(AI_RTU_Rat.SensorBad)[LES(RTU_RatC,19.0),XIC(O_RTU_Heat_Run)LES(RTU_RatC,21.0)]OTE(O_RTU_Heat_Run);'],
  ['Circuit 1 cools with supply air above 16 degrees C, down to 12, never together with the heater',held('RTU_Sat','RTU_C1_Call','XIC(MTR_RTU.Running)XIO(O_RTU_Heat_Run)',16,12)],
  ['Circuit 1 is not enough: supply air above 18 degrees C for 15 s','XIC(RTU_C1_Call)GRT(RTU_SatC,18.0)TON(RTU_StageTmr,?,?);'],
  ['Circuit 2 joins, and leaves below 14 degrees C unless it carries the load alone','XIC(RTU_C1_Call)[XIC(RTU_StageTmr.DN),XIC(RTU_C2_Call)[GRT(RTU_SatC,14.0),XIO(MTR_RTU_C1.Running)]]OTE(RTU_C2_Call);'],
  ...['RTU_C1','RTU_C2'].flatMap(c=>[[c+' needs power and the supply fan, so its coil never freezes',perm(c,'XIC(MTR_RTU.Running)')],motor(c,c+'_Call')]),
  ['An occupied zone is held at 22 degrees C','XIC(Op_VAV_Occupied)MOV(22.0,LOOP_VAV_Flow.SP);'],['An empty one may warm to 26','XIO(Op_VAV_Occupied)MOV(26.0,LOOP_VAV_Flow.SP);'],
  ...loop('VAV_Flow'),['The airflow setpoint goes to the damper loop','MOV(LOOP_VAV_Flow.OutPct,LOOP_VAV_Damper.SP);'],...loop('VAV_Damper'),
  ['The heating coil starts below 20 degrees C and runs up to 21, only with airflow','XIC(MTR_RTU.Running)GRT(VAV_FlowPct,10.0)XIO(AI_VAV_Zone.SensorBad)[LES(VAV_ZoneC,20.0),XIC(O_VAV_Heat_Run)LES(VAV_ZoneC,21.0)]OTE(O_VAV_Heat_Run);']],
 AirOutdoor:[
  ['The isolation damper opens while there is power','XIC(I_SWBB_VoltOk)OTE(O_DOAS_Iso_Open);'],['The supply fan waits for the proven open damper',perm('DOAS','XIC(I_DOAS_Iso_Open)')],motor('DOAS','Perm_DOAS'),...loop('DOAS_Fan'),
  ['The compressor dries the outside air: coil leaving air above 14 degrees C, down to 10',held('DOAS_Coil','DOAS_C1_Call','XIC(MTR_DOAS.Running)',14,10)],
  ['It needs power and the supply fan',perm('DOAS_C1','XIC(MTR_DOAS.Running)')],motor('DOAS_C1','DOAS_C1_Call')],
 AirComputerRoom:[
  ...['CRAC_F1','CRAC_F2'].map(f=>[f+' needs power and no smoke',perm(f,'XIO(I_CRAC_Smoke)')]),motor('CRAC_F1','Perm_CRAC_F1'),['Fan 2 takes over when fan 1 has failed','XIC(MTR_CRAC_F1.Faulted)OTE(CRAC_F2_Call);'],motor('CRAC_F2','CRAC_F2_Call'),
  ['A fan is running','[XIC(MTR_CRAC_F1.Running),XIC(MTR_CRAC_F2.Running)]OTE(CRAC_FanOn);'],
  ['Condenser water valve: open, unless water is on the floor','XIC(I_SWBB_VoltOk)XIO(I_CRAC_Flood)OTE(O_CRAC_Water_Open);'],
  ['The compressor cools with return air above 25 degrees C, down to 21',held('CRAC_Ret','CRAC_C1_Call','XIC(CRAC_FanOn)',25,21)],
  ['It needs power, a fan, proven water flow and no refrigerant in the air',perm('CRAC_C1','XIC(CRAC_FanOn)XIC(I_CRAC_WaterFlow)XIO(I_CRAC_Gas)')],motor('CRAC_C1','CRAC_C1_Call')]}};

/* ---------- plant simulation (Structured Text) ---------- */
export const PLANT_VARS=[['OaTemp',30],['OaRh',40],['Cws',14],...['AHU','FCU'].flatMap(u=>[[u+'_Spd',0],[u+'_Air',0],[u+'_Vlv',0],[u+'_Coil',0],[u+'_Sat',20],[u+'_Room',24]]),
 ['RTU_Spd',0],['RTU_Static',0],['RTU_Oa',0],['RTU_Ra',100],['RTU_Ea',0],['RTU_Mat',22],['RTU_Cool',0],['RTU_Sat',20],['VAV_Dmp',0],['VAV_Flow',0],['VAV_Sat',20],['VAV_Zone',23],
 ['DOAS_Iso',0],['DOAS_Spd',0],['DOAS_Dp',0],['DOAS_Cool',0],['DOAS_Coil',20],['CRAC_Air',0],['CRAC_Cool',0],['CRAC_Room',25.5]];
const cmd=(name,to)=>`P_${to} := (O_${name}_Raw - 4.0) / 0.16;`;
export const plant=clamp=>{
 const drive=(u,to=u+'_Spd')=>`IF P_${u}_Run < 20 THEN P_${to} := 0.0; ELSIF Sim_${u}_FanStuck THEN P_${to} := 15.0; ELSE ${cmd(u+'_Fan',to)} END_IF;\n${clamp('P_'+to)}`;
 // the valve sets how much of the gap between room air and cold water the coil uses; the fan carries it to a room that would settle at 36 degrees
 const unit=(u,air)=>`${drive(u)}
P_${u}_Air := P_${u}_Spd / 100.0;
${air}IF Sim_${u}_ValveStuck THEN P_${u}_Vlv := 15.0; ELSE ${cmd(u+'_Valve',u+'_Vlv')} END_IF;
${clamp(`P_${u}_Vlv`)}
IF (P_Cool > 0.0) AND (P_${u}_Run >= 20) THEN P_${u}_Coil := P_${u}_Vlv / 70.0; ELSE P_${u}_Coil := 0.0; END_IF;
${clamp(`P_${u}_Coil`,'0.0','1.0')}
P_${u}_Sat := P_${u}_Sat + (P_${u}_Room - (P_${u}_Room - P_Cws - 1.0) * P_${u}_Coil - P_${u}_Sat) * 0.1 / 20.0;
P_${u}_Room := P_${u}_Room + (0.3 * (36.0 - P_${u}_Room) - P_${u}_Air * (P_${u}_Room - P_${u}_Sat)) * 0.1 / 60.0;`;
 return`// building air side
IF P_Cool > 0.0 THEN P_Cws := P_Cws + (14.0 - P_Cws) * 0.1 / 30.0; ELSE P_Cws := P_Cws + (24.0 - P_Cws) * 0.1 / 60.0; END_IF;
${unit('AHU','IF Sim_AHU_FanFail THEN P_AHU_Air := P_AHU_Air * 0.75; END_IF;\nIF Sim_AHU_Filters THEN P_AHU_Air := P_AHU_Air * 0.7; END_IF;\n')}
${unit('FCU','')}
// rooftop unit: an open VAV damper lowers the duct pressure
${drive('RTU')}
P_RTU_Static := 100.0 * (P_RTU_Spd / 60.0) * (P_RTU_Spd / 60.0) * (1.5 - P_VAV_Dmp / 100.0);
IF Sim_RTU_DamperStuck THEN P_RTU_Oa := 60.0; ELSE ${cmd('RTU_OaDamper','RTU_Oa')} END_IF;
${cmd('RTU_RaDamper','RTU_Ra')}
${cmd('RTU_EaDamper','RTU_Ea')}
${clamp('P_RTU_Oa')}
P_RTU_Mat := P_VAV_Zone + (P_OaTemp - P_VAV_Zone) * P_RTU_Oa / 100.0;
P_RTU_Cool := 0.0;
IF (P_RTU_C1_Run >= 20) AND Sim_RTU_C1_LowCharge THEN P_RTU_Cool := 4.0; ELSIF P_RTU_C1_Run >= 20 THEN P_RTU_Cool := 10.0; END_IF;
IF P_RTU_C2_Run >= 20 THEN P_RTU_Cool := P_RTU_Cool + 10.0; END_IF;
IF O_RTU_Heat_Run THEN P_RTU_Cool := P_RTU_Cool - 10.0; END_IF;
P_RTU_Sat := P_RTU_Sat + (P_RTU_Mat - P_RTU_Cool - P_RTU_Sat) * 0.1 / 30.0;
// VAV box: airflow follows its damper and the duct pressure; the heating coil warms the air
IF Sim_VAV_DamperStuck THEN P_VAV_Dmp := 10.0; ELSE ${cmd('VAV_Damper','VAV_Dmp')} END_IF;
${clamp('P_VAV_Dmp')}
P_VAV_Flow := P_VAV_Dmp * P_RTU_Static / 100.0;
${clamp('P_VAV_Flow','0.0','150.0')}
IF O_VAV_Heat_Run THEN P_VAV_Sat := P_RTU_Sat + 12.0; ELSE P_VAV_Sat := P_RTU_Sat; END_IF;
P_VAV_Zone := P_VAV_Zone + (0.3 * (32.0 - P_VAV_Zone) - P_VAV_Flow / 100.0 * (P_VAV_Zone - P_VAV_Sat)) * 0.1 / 60.0;
// outdoor air unit: isolation damper (1 s of travel), fan, drying coil
IF Sim_DOAS_DamperStuck OR NOT O_DOAS_Iso_Open THEN P_DOAS_Iso := 0.0; ELSIF P_DOAS_Iso < 10.0 THEN P_DOAS_Iso := P_DOAS_Iso + 1.0; END_IF;
${drive('DOAS')}
P_DOAS_Dp := 100.0 * (P_DOAS_Spd / 60.0) * (P_DOAS_Spd / 60.0);
IF Sim_DOAS_Filters THEN P_DOAS_Dp := P_DOAS_Dp * 0.6; END_IF;
IF P_DOAS_C1_Run >= 20 THEN P_DOAS_Cool := 18.0; ELSE P_DOAS_Cool := 0.0; END_IF;
P_DOAS_Coil := P_DOAS_Coil + (P_OaTemp - P_DOAS_Cool - P_DOAS_Coil) * 0.1 / 30.0;
// computer room air conditioner: either fan moves the full airflow
IF (P_CRAC_F1_Run >= 20) OR (P_CRAC_F2_Run >= 20) THEN P_CRAC_Air := 0.25; ELSE P_CRAC_Air := 0.0; END_IF;
IF P_CRAC_C1_Run >= 20 THEN P_CRAC_Cool := 12.0; ELSE P_CRAC_Cool := 0.0; END_IF;
P_CRAC_Room := P_CRAC_Room + (0.3 * (34.0 - P_CRAC_Room) - P_CRAC_Air * P_CRAC_Cool) * 0.1 / 120.0;
`};
// the signals, in the cooling controller's area (they freeze with its data link)
export const signals=raw=>{
 const suct=(c,fault)=>`IF ${fault} AND (P_${c}_Run >= 20) THEN ${raw(c+'_Suct','40.0',0,200)} ELSE ${raw(c+'_Suct','100.0',0,200)} END_IF;`;
 const filter=u=>`IF Sim_${u}_Filters THEN ${raw(u+'_FilterDp','130.0',0,200)} ELSE ${raw(u+'_FilterDp','50.0',0,200)} END_IF;`;
 const R=(name,value,hi)=>raw(name,value,0,hi);
 return[R('OA_Temp','P_OaTemp',60),R('OA_Rh','P_OaRh',100),
 ...['AHU','FCU'].flatMap(u=>[R(u+'_Room',`P_${u}_Room`,60),R(u+'_Sat',`P_${u}_Sat`,60),R(u+'_Fan',`P_${u}_Spd`,100),R(u+'_Valve',`P_${u}_Vlv`,100),`I_${u}_Pan := Sim_${u}_Pan;`,`I_${u}_Leak := Sim_${u}_Leak;`]),
 R('AHU_Ret','(P_AHU_Room + 1.0)',60),R('AHU_Cws','P_Cws',60),R('AHU_Cwr','(P_Cws + 8.0 * P_AHU_Coil)',60),R('AHU_Flow','(P_AHU_Coil * 70.0)',100),
 R('AHU_Dp','(100.0 * (P_AHU_Spd / 60.0) * (P_AHU_Spd / 60.0))',300),filter('AHU'),'I_AHU_FanFail := Sim_AHU_FanFail;',
 R('RTU_Sat','P_RTU_Sat',60),R('RTU_Mat','P_RTU_Mat',60),R('RTU_Rat','P_VAV_Zone',60),R('RTU_Static','P_RTU_Static',500),R('RTU_Fan','P_RTU_Spd',100),
 R('RTU_OaDamper','P_RTU_Oa',100),R('RTU_RaDamper','P_RTU_Ra',100),R('RTU_EaDamper','P_RTU_Ea',100),suct('RTU_C1','Sim_RTU_C1_LowCharge'),R('RTU_C2_Suct','100.0',200),'I_RTU_Filter := Sim_RTU_Filters;',
 R('VAV_Zone','P_VAV_Zone',60),R('VAV_Sat','P_VAV_Sat',60),R('VAV_Flow','P_VAV_Flow',200),R('VAV_Damper','P_VAV_Dmp',100),
 'I_DOAS_Iso_Open := P_DOAS_Iso >= 10.0;',R('DOAS_Coil','P_DOAS_Coil',60),R('DOAS_Sat','(P_DOAS_Coil + 6.0)',60),R('DOAS_RoomDp','P_DOAS_Dp',500),R('DOAS_Fan','P_DOAS_Spd',100),filter('DOAS'),
 'I_CRAC_WaterFlow := O_CRAC_Water_Open AND NOT Sim_CRAC_WaterStuck;','I_CRAC_Smoke := Sim_CRAC_Smoke;','I_CRAC_Gas := Sim_CRAC_Gas;','I_CRAC_Flood := Sim_CRAC_Flood;','I_CRAC_Filter := Sim_CRAC_Filters;',
 R('CRAC_Ret','P_CRAC_Room',60),R('CRAC_Sat','(P_CRAC_Room - P_CRAC_Cool * P_CRAC_Air * 4.0)',60),suct('CRAC_C1','Sim_CRAC_Gas')].join('\n')};
