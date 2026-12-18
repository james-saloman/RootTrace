// Reusable device blocks (Logix Add-On Instructions). One task scan = 100 ms.
// Parameter: [name, type, usage 'in'|'out', description, {req, init}]. Required ones are the call operands, in this order.

const inp=(name,desc,type='BOOL')=>[name,type,'in',desc,{req:true}];
const outReq=(name,desc,type='BOOL')=>[name,type,'out',desc,{req:true}];
const out=(name,desc,type='BOOL')=>[name,type,'out',desc,{}];
const set=(name,init,desc,type='DINT')=>[name,type,'in',desc,{init}];
const T=n=>[n,'TIMER'];
// copy each preset parameter into its timer, every scan
const presets=pairs=>['Timer presets from parameters',pairs.map(([p,t])=>`MOV(${p},${t}.PRE)`).join('')+';'];
// set while `on` is true, held until reset
const held=(on,bit,reset='Rst')=>`[${on},XIC(${bit})XIO(${reset})]OTE(${bit});`;

const alarm={name:'A_Alarm',desc:'Alarm with on-delay, optional latch, acknowledge and suppression',
 params:[inp('Sig','Alarm condition'),inp('AckCmd','Acknowledge'),inp('Rst','Reset a latched alarm'),inp('Inhibit','Suppress, for example during start-up'),
  set('DelayMs',500,'On-delay, ms'),set('Latch',0,'Hold until reset','BOOL'),
  out('Active','Alarm is active'),out('Unacked','Not yet acknowledged'),out('NewAlm','One scan when the alarm appears')],
 locals:[T('Tmr'),['Os','BOOL']],
 rungs:[presets([['DelayMs','Tmr']]),
  ['On-delay, unless suppressed','XIC(Sig)XIO(Inhibit)TON(Tmr,?,?);'],
  ['Active, and held if latching','[XIC(Tmr.DN),XIC(Latch)XIC(Active)XIO(Rst)]OTE(Active);'],
  ['New alarm pulse','XIC(Active)ONS(Os)OTE(NewAlm);'],
  ['Unacknowledged until the operator acknowledges','[XIC(NewAlm),XIC(Unacked)XIO(AckCmd)]OTE(Unacked);']]};

const analog={name:'A_Analog',desc:'4-20 mA input: scaling, broken sensor detection, limits with deadband',
 params:[inp('Raw','Input current, mA','REAL'),outReq('PV','Scaled value','REAL'),
  set('ScaleLo','0.0','Value at 4 mA','REAL'),set('ScaleHi','100.0','Value at 20 mA','REAL'),
  set('LimHH','100000.0','High-high limit','REAL'),set('LimH','100000.0','High limit','REAL'),set('LimL','-100000.0','Low limit','REAL'),set('LimLL','-100000.0','Low-low limit','REAL'),set('Deadband','1.0','Limit deadband','REAL'),
  out('SensorBad','Signal outside the valid range'),out('AlmHH','Above high-high'),out('AlmH','Above high'),out('AlmL','Below low'),out('AlmLL','Below low-low')],
 locals:[['BadCount','DINT']],
 st:`// the last good value is held while the signal is invalid
IF (Raw < 3.6) OR (Raw > 21.0) THEN
  IF BadCount < 5 THEN BadCount := BadCount + 1; END_IF;
ELSE
  BadCount := 0;
  PV := ScaleLo + (Raw - 4.0) / 16.0 * (ScaleHi - ScaleLo);
END_IF;
SensorBad := BadCount >= 5;
IF SensorBad THEN
  AlmHH := 0; AlmH := 0; AlmL := 0; AlmLL := 0;
ELSE
  IF PV > LimHH THEN AlmHH := 1; ELSIF PV < LimHH - Deadband THEN AlmHH := 0; END_IF;
  IF PV > LimH THEN AlmH := 1; ELSIF PV < LimH - Deadband THEN AlmH := 0; END_IF;
  IF PV < LimL THEN AlmL := 1; ELSIF PV > LimL + Deadband THEN AlmL := 0; END_IF;
  IF PV < LimLL THEN AlmLL := 1; ELSIF PV > LimLL + Deadband THEN AlmLL := 0; END_IF;
END_IF;`};

const breaker={name:'A_Breaker',desc:'Circuit breaker: interlocked close command, feedback checking, trip latch',
 params:[inp('Cmd','Close request'),inp('Permit','Interlock permits closing'),inp('FbClosed','Closed contact'),inp('FbOpen','Open contact'),inp('FbTrip','Protection trip contact'),inp('Rst','Reset faults'),outReq('CloseOut','Close output'),
  set('TravelMs',1000,'Longest allowed travel time, ms'),
  out('IsClosed','Proven closed'),out('IsOpen','Proven open'),out('Tripped','Tripped, until reset'),out('FailClose','Did not close in time'),out('FailOpen','Did not open in time'),out('Discrepancy','Both contacts agree: impossible'),out('Healthy','No fault')],
 locals:[T('CloseTmr'),T('OpenTmr'),T('DiscTmr')],
 rungs:[presets([['TravelMs','CloseTmr'],['TravelMs','OpenTmr'],['TravelMs','DiscTmr']]),
  ['Trip latch',held('XIC(FbTrip)','Tripped')],
  ['Close only when requested, permitted and healthy','XIC(Cmd)XIC(Permit)XIO(Tripped)XIO(FailClose)OTE(CloseOut);'],
  ['Commanded closed but not closed','XIC(CloseOut)XIO(FbClosed)TON(CloseTmr,?,?);'],['Fail to close',held('XIC(CloseTmr.DN)','FailClose')],
  ['Commanded open but not open','XIO(CloseOut)XIO(FbOpen)XIO(Tripped)TON(OpenTmr,?,?);'],['Fail to open',held('XIC(OpenTmr.DN)','FailOpen')],
  ['Contacts must disagree with each other','[XIC(FbClosed)XIC(FbOpen),XIO(FbClosed)XIO(FbOpen)]TON(DiscTmr,?,?);'],
  ['Discrepancy','XIC(DiscTmr.DN)OTE(Discrepancy);'],
  ['Proven closed','XIC(FbClosed)XIO(FbOpen)OTE(IsClosed);'],['Proven open','XIC(FbOpen)XIO(FbClosed)OTE(IsOpen);'],
  ['Healthy','XIO(Tripped)XIO(FailClose)XIO(FailOpen)XIO(Discrepancy)OTE(Healthy);']]};

const motor={name:'A_Motor',desc:'Motor or chiller: run command, run proving, failure latches, restart delay',
 params:[inp('Request','Run request'),inp('Permit','Power and interlocks healthy'),inp('FbRun','Running feedback'),inp('FbFault','Starter or machine fault'),inp('Rst','Reset faults'),outReq('RunOut','Run output'),
  set('ProveMs',5000,'Time allowed to prove running, ms'),set('LossMs',500,'Feedback loss delay, ms'),set('RestartMs',10000,'Minimum off time, ms'),
  out('Running','Proven running'),out('FailStart','Did not start'),out('FailRun','Stopped while commanded'),out('Faulted','Locked out until reset'),out('Waiting','Restart delay active')],
 locals:[T('StartTmr'),T('LossTmr'),T('RestartTmr'),['HasRun','BOOL'],['Proven','BOOL']],
 rungs:[presets([['ProveMs','StartTmr'],['LossMs','LossTmr'],['RestartMs','RestartTmr']]),
  ['Remember that it ran','XIC(RunOut)OTL(HasRun);'],['Restart delay after stopping','XIO(RunOut)XIC(HasRun)TON(RestartTmr,?,?);'],
  ['Delay over','XIC(RestartTmr.DN)OTU(HasRun);'],['Waiting to restart','XIC(HasRun)XIO(RunOut)OTE(Waiting);'],
  ['Run command','XIC(Request)XIC(Permit)XIO(Faulted)XIO(Waiting)OTE(RunOut);'],
  ['Running has been proven for this start','[XIC(FbRun),XIC(Proven)]XIC(RunOut)OTE(Proven);'],
  ['Start proving','XIC(RunOut)XIO(Proven)TON(StartTmr,?,?);'],['Fail to start',held('XIC(StartTmr.DN)','FailStart')],
  ['Lost while running','XIC(RunOut)XIC(Proven)XIO(FbRun)TON(LossTmr,?,?);'],['Fail to run',held('XIC(LossTmr.DN)','FailRun')],
  ['Any fault locks out','[XIC(FailStart),XIC(FailRun),XIC(FbFault),XIC(Faulted)XIO(Rst)]OTE(Faulted);'],
  ['Proven running','XIC(RunOut)XIC(FbRun)OTE(Running);']]};

const generator={name:'A_Generator',desc:'Engine sequence. State: 0 stopped, 1 start delay, 2 cranking, 3 crank rest, 4 warm-up, 5 ready, 6 cooldown',
 params:[inp('Demand','Run request'),inp('EStop','Emergency stop active'),inp('FbRun','Engine running'),inp('Rst','Reset failures'),outReq('StartOut','Start and run output'),
  set('DelayMs',3000,'Start delay, ms'),set('CrankMs',5000,'Crank time, ms'),set('RestMs',5000,'Rest between cranks, ms'),set('WarmMs',5000,'Warm-up, ms'),set('CoolMs',30000,'Cooldown, ms'),set('LossMs',500,'Running signal loss delay, ms'),set('MaxTries',3,'Crank attempts'),
  out('State','Sequence state','DINT'),out('Tries','Failed crank attempts','DINT'),out('Ready','Ready to take load'),out('FailStart','Did not start'),out('FailRun','Stopped while running')],
 locals:[T('DelayTmr'),T('CrankTmr'),T('RestTmr'),T('WarmTmr'),T('CoolTmr'),T('LossTmr')],
 rungs:[presets([['DelayMs','DelayTmr'],['CrankMs','CrankTmr'],['RestMs','RestTmr'],['WarmMs','WarmTmr'],['CoolMs','CoolTmr'],['LossMs','LossTmr']]),
  ['Operator reset','XIC(Rst)OTU(FailStart)OTU(FailRun);'],
  ['Emergency stop','XIC(EStop)MOV(0,State);'],
  ['0 Stopped: begin when demanded','EQU(State,0)XIC(Demand)XIO(EStop)XIO(FailStart)XIO(FailRun)CLR(Tries)MOV(1,State);'],
  ['1 Start delay timer','EQU(State,1)TON(DelayTmr,?,?);'],['1 Demand removed','EQU(State,1)XIO(Demand)MOV(0,State);'],['1 Start cranking','EQU(State,1)XIC(DelayTmr.DN)MOV(2,State);'],
  ['2 Crank timer','EQU(State,2)TON(CrankTmr,?,?);'],['2 Engine started','EQU(State,2)XIC(FbRun)MOV(4,State);'],['2 Attempt failed','EQU(State,2)XIC(CrankTmr.DN)ADD(Tries,1,Tries)MOV(3,State);'],
  ['3 Rest timer','EQU(State,3)TON(RestTmr,?,?);'],['3 No attempts left','EQU(State,3)GEQ(Tries,MaxTries)OTL(FailStart)MOV(0,State);'],['3 Try again','EQU(State,3)XIC(RestTmr.DN)MOV(2,State);'],
  ['4 Warm-up timer','EQU(State,4)TON(WarmTmr,?,?);'],['4 Warm','EQU(State,4)XIC(WarmTmr.DN)MOV(5,State);'],
  ['5 Ready: cool down when no longer demanded','EQU(State,5)XIO(Demand)MOV(6,State);'],
  ['6 Cooldown timer','EQU(State,6)TON(CoolTmr,?,?);'],['6 Demanded again','EQU(State,6)XIC(Demand)MOV(5,State);'],['6 Stop','EQU(State,6)XIC(CoolTmr.DN)MOV(0,State);'],
  ['Engine lost while it should run','GEQ(State,4)XIO(FbRun)TON(LossTmr,?,?);'],['Fail to run','XIC(LossTmr.DN)OTL(FailRun)MOV(0,State);'],
  ['Start output','[EQU(State,2),GEQ(State,4)]XIO(EStop)OTE(StartOut);'],
  ['Ready for load','EQU(State,5)XIC(FbRun)OTE(Ready);']]};

const transfer={name:'A_Transfer',desc:'Open-transition changeover. Step: 0 utility, 10 wait generator, 20 open incomer, 30 close generator, 40 on generator, 45 drop generator, 50 open generator, 60 close incomer, 90 locked out',
 params:[inp('GridOk','Utility supply available'),inp('AutoMode','Automatic transfer enabled'),inp('GenReady','Generator ready'),inp('GenOk','Generator available'),inp('MainClosed','Incomer proven closed'),inp('MainOpen','Incomer proven open'),inp('MainTrip','Incomer protection trip'),inp('MainOk','Incomer breaker healthy'),
  inp('GenClosed','Generator breaker proven closed'),inp('GenOpen','Generator breaker proven open'),inp('GenBkrOk','Generator breaker healthy'),inp('Rst','Reset lockout'),outReq('CmdMain','Close incomer request'),outReq('CmdGen','Close generator breaker request'),outReq('GenDemand','Generator demand'),
  set('LossMs',1000,'Supply loss confirmation, ms'),set('ReturnMs',30000,'Supply stable before return, ms'),set('StepMs',5000,'Breaker step time limit, ms'),set('WaitMs',60000,'Generator wait limit, ms'),
  out('SeqStep','Sequence step','DINT'),out('BlockReason','Why not transferred: 0 none, 1 auto off, 2 waiting, 3 incomer trip, 4 breaker failed, 5 generator unavailable','DINT'),out('StepFail','A breaker step failed'),out('WaitFail','Generator took too long')],
 locals:[T('LossTmr'),T('ReturnTmr'),T('StepTmr'),T('WaitTmr')],
 rungs:[presets([['LossMs','LossTmr'],['ReturnMs','ReturnTmr'],['StepMs','StepTmr'],['WaitMs','WaitTmr']]),
  ['Confirm supply loss, ride through short dips','XIO(GridOk)TON(LossTmr,?,?);'],['Supply stable','XIC(GridOk)TON(ReturnTmr,?,?);'],
  ['Operator reset','XIC(Rst)OTU(StepFail);'],
  ['Reset leaves the lockout only when the incomer trip is cleared','EQU(SeqStep,90)XIC(Rst)XIO(MainTrip)MOV(0,SeqStep);'],
  ['0 Utility: start transfer','EQU(SeqStep,0)XIC(AutoMode)XIC(LossTmr.DN)MOV(10,SeqStep);'],
  ['10 Supply came back','EQU(SeqStep,10)XIC(GridOk)MOV(0,SeqStep);'],['10 Generator ready','EQU(SeqStep,10)XIC(GenReady)XIC(GenOk)XIO(GridOk)MOV(20,SeqStep);'],
  ['20 Incomer open','EQU(SeqStep,20)XIC(MainOpen)MOV(30,SeqStep);'],['30 Generator connected','EQU(SeqStep,30)XIC(GenClosed)MOV(40,SeqStep);'],
  ['40 Generator lost','EQU(SeqStep,40)XIO(GenReady)MOV(45,SeqStep);'],['40 Supply stable: return','EQU(SeqStep,40)XIC(ReturnTmr.DN)MOV(50,SeqStep);'],
  ['45 Disconnected from failed generator','EQU(SeqStep,45)XIC(GenOpen)MOV(0,SeqStep);'],
  ['50 Generator disconnected','EQU(SeqStep,50)XIC(GenOpen)MOV(60,SeqStep);'],['60 Back on utility','EQU(SeqStep,60)XIC(MainClosed)MOV(0,SeqStep);'],
  ['Time limit for breaker steps','[EQU(SeqStep,20),EQU(SeqStep,30),EQU(SeqStep,45),EQU(SeqStep,50),EQU(SeqStep,60)]TON(StepTmr,?,?);'],
  ['Breaker step failed','[XIC(StepTmr.DN),EQU(SeqStep,20)XIO(MainOk),EQU(SeqStep,60)XIO(MainOk),EQU(SeqStep,30)XIO(GenBkrOk),EQU(SeqStep,45)XIO(GenBkrOk),EQU(SeqStep,50)XIO(GenBkrOk)]OTL(StepFail);'],
  ['Lock out on failure','XIC(StepFail)MOV(90,SeqStep);'],['Never transfer onto a tripped incomer','XIC(MainTrip)MOV(90,SeqStep);'],
  ['Generator wait limit','EQU(SeqStep,10)TON(WaitTmr,?,?);'],['Wait failed','XIC(WaitTmr.DN)OTE(WaitFail);'],
  ['Incomer request, interlocked with the generator breaker','[EQU(SeqStep,0),EQU(SeqStep,10),EQU(SeqStep,60)]XIC(GenOpen)OTE(CmdMain);'],
  ['Generator breaker request, interlocked with the incomer','[EQU(SeqStep,30),EQU(SeqStep,40)]XIC(MainOpen)OTE(CmdGen);'],
  ['Generator demand','GEQ(SeqStep,10)LEQ(SeqStep,50)OTE(GenDemand);'],
  ['Reason: none','CLR(BlockReason);'],['Reason: automatic off','XIO(AutoMode)XIO(GridOk)MOV(1,BlockReason);'],['Reason: waiting for generator','EQU(SeqStep,10)MOV(2,BlockReason);'],
  ['Reason: generator unavailable','[EQU(SeqStep,10),EQU(SeqStep,45)]XIO(GenOk)MOV(5,BlockReason);'],['Reason: breaker failed','XIC(StepFail)MOV(4,BlockReason);'],['Reason: incomer tripped','XIC(MainTrip)MOV(3,BlockReason);']]};

const watchdog={name:'A_Watchdog',desc:'Communication check: the heartbeat counter must keep changing',
 params:[inp('Beat','Heartbeat from the device','DINT'),set('TimeoutMs',3000,'Longest time without a change, ms'),out('Lost','Communication lost')],
 locals:[T('Tmr'),['LastBeat','DINT']],
 rungs:[presets([['TimeoutMs','Tmr']]),['No change','EQU(Beat,LastBeat)TON(Tmr,?,?);'],['Lost','XIC(Tmr.DN)OTE(Lost);'],['Remember','MOV(Beat,LastBeat);']]};

const loop={name:'A_Loop',desc:'PI control with a manual mode: output rises when the measured value is above the setpoint, or below it when Dir is -1',
 params:[inp('PV','Measured value','REAL'),inp('Run','The drive is running'),inp('PvBad','No usable measurement'),inp('Man','Manual mode: hold the output at ManPct'),inp('ManPct','Manual output, percent','REAL'),outReq('OutRaw','Output command, 4-20 mA','REAL'),
  set('SP','24.0','Setpoint','REAL'),set('Dir','1.0','1: output rises above the setpoint, -1: below it','REAL'),set('Kp','5.0','Percent output for each unit of error','REAL'),set('Ki','0.05','Percent output each second for each unit of error','REAL'),
  set('Lo','40.0','Lowest output, percent','REAL'),set('Hi','100.0','Highest output, percent','REAL'),set('Off','100.0','Output while not running, percent','REAL'),
  out('OutPct','Output command, percent','REAL'),out('ActiveSP','Setpoint in use','REAL')],
 locals:[['Sum','REAL'],['Err','REAL']],
 st:`ActiveSP := SP;
IF NOT Run THEN
  OutPct := Off;
  Sum := Off;
  IF Sum < Lo THEN Sum := Lo; END_IF;
ELSIF PvBad THEN
  // run blind at full output: too much cooling is the safe side
  Sum := Hi; OutPct := Hi;
ELSIF Man THEN
  // manual: the output follows ManPct, even below Lo; the integral term tracks it, so going back to automatic is bumpless
  OutPct := ManPct;
  IF OutPct > 100.0 THEN OutPct := 100.0; END_IF;
  IF OutPct < 0.0 THEN OutPct := 0.0; END_IF;
  Sum := OutPct;
  IF Sum > Hi THEN Sum := Hi; END_IF;
  IF Sum < Lo THEN Sum := Lo; END_IF;
ELSE
  Err := (PV - SP) * Dir;
  Sum := Sum + Ki * Err * 0.1;
  IF Sum > Hi THEN Sum := Hi; END_IF;
  IF Sum < Lo THEN Sum := Lo; END_IF;
  OutPct := Sum + Kp * Err;
  IF OutPct > Hi THEN OutPct := Hi; END_IF;
  IF OutPct < Lo THEN OutPct := Lo; END_IF;
END_IF;
OutRaw := 4.0 + OutPct * 0.16;`};

export const AOIS=[alarm,analog,breaker,motor,generator,transfer,watchdog,loop];
export const UDTS=[{name:'U_Event',desc:'One entry of the sequence of events',members:[['Code','DINT','Alarm code'],['Priority','DINT','1 critical to 4 low'],['Time','LINT','Controller time, microseconds']]}];
