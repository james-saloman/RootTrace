within ;
model Cooling "Chilled water plant and data hall air: one of each, round demonstration sizes, from the Modelica Buildings Library"
  package Water = Buildings.Media.Water;
  package Air = Buildings.Media.Air;

  // round demonstration values, not from any site
  parameter Modelica.Units.SI.HeatFlowRate QIT_nominal = 1e6 "Data hall heat at full load";
  parameter Modelica.Units.SI.HeatFlowRate QChi_nominal = 1.2e6 "Chiller capacity";
  parameter Modelica.Units.SI.Temperature TSup = 280.15 "Chilled water supply, 7 C";
  parameter Modelica.Units.SI.Temperature TRet = 286.15 "Chilled water design return, 13 C";
  parameter Modelica.Units.SI.MassFlowRate mSec = QIT_nominal/4186/(TRet - TSup) "Secondary water flow";
  parameter Modelica.Units.SI.MassFlowRate mPri = 1.2*mSec "Primary water flow";
  parameter Modelica.Units.SI.MassFlowRate mAir = QIT_nominal/1006/12 "Hall air flow, 12 K across the coil";
  parameter Modelica.Units.SI.Volume VTan = 20 "Storage tank: about 8 minutes at full load";
  parameter Real COP = 5 "Chiller coefficient of performance";

  // from the plant program: equipment states (1 on, 0 off) and the data hall load
  input Real priOn(start=1) "Primary pumps running";
  input Real chiOn(start=1) "Chillers running";
  input Real secOn(start=1) "Secondary pump flow, 0 (stopped) to 1 (full speed)";
  input Real airFra(start=1) "Share of data hall air units running, 0 to 1";
  input Real QIT(start=QIT_nominal, unit="W") "Data hall heat";

  output Real THall(unit="degC") = vol.T - 273.15 "Data hall air temperature";
  output Real TChw(unit="degC") = tan.heaPorVol[nSeg].T - 273.15 "Water at the tank bottom";
  output Real charge = max(0, min(100, 100*sum((TRet - tan.heaPorVol[i].T)/(TRet - TSup) for i in 1:nSeg)/nSeg)) "Stored cold, percent";
  output Real PChi(unit="W") = -coo.Q_flow/COP "Chiller electric power";

  parameter Integer nSeg = 10;
  Buildings.Fluid.Storage.Stratified tan(redeclare package Medium = Water, m_flow_nominal = mPri, VTan = VTan, hTan = 4, dIns = 0.2, nSeg = nSeg, T_start = TSup);
  Buildings.Fluid.Movers.BaseClasses.IdealSource pri(redeclare package Medium = Water, m_flow_small = 1e-4*mPri, control_m_flow = true) "Ideal flow source: flow only, no pump curve";
  Buildings.Fluid.Movers.BaseClasses.IdealSource sec(redeclare package Medium = Water, m_flow_small = 1e-4*mSec, control_m_flow = true) "Ideal flow source: flow only, no pump curve";
  Buildings.Fluid.HeatExchangers.SensibleCooler_T coo(redeclare package Medium = Water, m_flow_nominal = mPri, dp_nominal = 3e4, QMin_flow = -QChi_nominal, tau = 60) "Chiller evaporator";
  Buildings.Fluid.HeatExchangers.DryCoilEffectivenessNTU coi(redeclare package Medium1 = Air, redeclare package Medium2 = Water, m1_flow_nominal = mAir, m2_flow_nominal = mSec, dp1_nominal = 200, dp2_nominal = 2e4,
    configuration = Buildings.Fluid.Types.HeatExchangerConfiguration.CounterFlow, use_Q_flow_nominal = true, Q_flow_nominal = -QIT_nominal, T_a1_nominal = 295.15, T_a2_nominal = TSup) "Data hall cooling coils: less water flow, less heat taken";
  Buildings.Fluid.Movers.BaseClasses.IdealSource fan(redeclare package Medium = Air, m_flow_small = 1e-4*mAir, control_m_flow = true) "Ideal flow source: flow only, no pump curve";
  Buildings.Fluid.MixingVolumes.MixingVolume vol(redeclare package Medium = Air, V = 4000, m_flow_nominal = mAir, nPorts = 3, T_start = 295.15, energyDynamics = Modelica.Fluid.Types.Dynamics.FixedInitial, massDynamics = Modelica.Fluid.Types.Dynamics.SteadyState) "Data hall air";
  Buildings.Fluid.Sources.Boundary_pT watRef(redeclare package Medium = Water, nPorts = 1) "Expansion vessel";
  Buildings.Fluid.Sources.Boundary_pT airRef(redeclare package Medium = Air, nPorts = 1);
  Modelica.Thermal.HeatTransfer.Sources.PrescribedHeatFlow it "Heat from the IT racks";
  Modelica.Thermal.HeatTransfer.Components.HeatCapacitor mass(C = 1e8, T(start = 295.15, fixed = true)) "Racks, floor and walls";
  Modelica.Thermal.HeatTransfer.Components.ThermalConductor toMass(G = 1e5);
equation
  // pumps and fans run at a fixed flow when on; a tiny flow keeps the equations well posed when off
  pri.m_flow_in = mPri*max(priOn, 1e-4);
  sec.m_flow_in = mSec*max(secOn, 1e-4);
  fan.m_flow_in = mAir*max(airFra, 1e-4);
  coo.TSet = if chiOn > 0.5 then TSup else 313.15;
  it.Q_flow = QIT;
  // primary: tank top -> pump -> chiller -> tank bottom. Secondary: tank bottom -> pump -> coils -> tank top
  connect(tan.port_a, pri.port_a);
  connect(pri.port_b, coo.port_a);
  connect(coo.port_b, tan.port_b);
  connect(tan.port_b, sec.port_a);
  connect(sec.port_b, coi.port_a2);
  connect(coi.port_b2, tan.port_a);
  connect(watRef.ports[1], tan.port_a);
  // air: hall -> fans -> coils -> hall
  connect(vol.ports[1], fan.port_a);
  connect(fan.port_b, coi.port_a1);
  connect(coi.port_b1, vol.ports[2]);
  connect(airRef.ports[1], vol.ports[3]);
  connect(it.port, vol.heatPort);
  connect(vol.heatPort, toMass.port_a);
  connect(toMass.port_b, mass.port);
end Cooling;
