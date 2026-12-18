"""Plant program: plays the field equipment for the demonstration PLC, with realistic models.

It reads the PLC's outputs (O_) and the fault injection tags (Sim_), and writes the PLC's inputs (I_),
in place of the PLC's own simple plant model (program P_Sim), which it turns off while it runs.
  - Power: a load flow (pandapower) for transformer loading and which switchboards have voltage,
    and the transformer winding temperature model of IEEE C57.91.
  - Cooling: the chilled water plant and data hall air of Cooling.mo (Modelica Buildings Library),
    run as an FMU. Build it first with plant/build.sh.

  python plant/plant.py           run against the controller set in ignition/.env, until Ctrl+C
  python plant/plant.py --check   no controller: run the models on their own and check their behaviour

Sizes and loads are round demonstration values, not from any site. Voltages are per unit.
It writes only the PLC's input tags and Sim_Enable, and only to the demonstration program.
"""
import csv, math, random, sys, time
from pathlib import Path
import pandapower as pp
from fmpy import extract, read_model_description
from fmpy.fmi2 import FMU2Slave

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DT = 0.2  # s between exchanges with the PLC. The PLC scans every 0.1 s.

# ---------- calibration knobs: round demonstration values ----------
BLOCKS = {'I': dict(tx_mva=1.6, base_mw=0.0),    # data hall: IT load, below
          'M': dict(tx_mva=1.0, base_mw=0.02),   # cooling plant: chiller, pumps and air handler, below
          'B': dict(tx_mva=1.0, base_mw=0.2)}    # building services
IT_MW = 1.0                  # data hall load at full design; the injected surge multiplies it
SURGE = 2.2
PF = 0.95                    # load power factor
PUMP_MW = 0.03               # each pump set
FOUL_S = 1200.0              # s: clogging data hall filters cut the air to FOUL_AIR after this
FOUL_AIR = 0.4
FILTER_DP_CLEAN, FILTER_DP_RISE = 50.0, 55.0   # filter pressure drop, percent of the change limit: clean, and the rise when clogged
STUCK_SPEED = 15.0           # percent: where a stuck secondary pump drive stays
STUCK_VALVE = 15.0           # percent open: where a stuck data hall coil valve stays
PUMP_HEAD = 3.0              # loop pressure at full speed with the valve shut, times the setpoint; as in the PLC's own plant model
LEAK_PCT_S, MAKEUP_PCT_S = 0.4, 0.5   # water loop pressure, percent of fill per second: a leak drains, the make-up pump refills
BATT_MWH = 0.25              # main battery: about 10 minutes for the whole site
UPS_LOCAL = {'UPSM': (0.03, 0.0075), 'UPSS': (0.01, 0.01)}   # small UPS: (load MW, energy MWh)
RECHARGE_PCT_S = 100 / (4 * 3600)   # batteries recharge in about 4 hours
GEN_READY_S = (2.5, 4.0)     # start command to running signal: within the PLC's 5 s crank limit
GEN_FUEL_L, GEN_L_PER_KWH = 2000, 0.25
BREAKER_S = 0.08             # closing or opening time
MOTOR_START_S = {'CHWP': 2, 'CH': 4, 'SECP': 2, 'CDU': 3, 'CAHU': 3, 'FWU': 3, 'AHU': 3, 'RTU': 3, 'MUW': 2}   # within the PLC's 5 s run proof
AIR_SHARE = {'CDU': 0.4, 'CAHU': 0.3, 'FWU': 0.3}   # share of the data hall air each unit moves
# IEEE C57.91 clause 7, oil-immersed transformer, natural cooling: typical values
AMBIENT_C, OIL_RISE, HOT_SPOT_GRADIENT, LOSS_RATIO, N, M = 30.0, 55.0, 25.0, 4.87, 0.8, 0.8
OIL_TAU_S, WINDING_TAU_S = 3 * 3600, 5 * 60
NOISE = {'temp': 0.05, 'volt': 0.2, 'rh': 0.3}   # sensor noise, standard deviation

# ---------- PLC signals, as in plc/src/demo.mjs ----------
BREAKERS = {'UPSTXU_UPSOUT': True, 'UPSIN_UPSOUT': False, 'SWBM_CH': True}   # id -> normally closed
for k in BLOCKS:
    BREAKERS |= {f'RMU{k}_TX{k}': True, f'TX{k}_SWB{k}': True, f'GEN{k}_SWB{k}': False}
STUCK = {b for k in BLOCKS for b in (f'TX{k}_SWB{k}', f'GEN{k}_SWB{k}')}
TRIP_INJECT = {'UPSTXU_UPSOUT', 'TXM_SWBM', 'SWBM_CH'}
MOTORS = list(MOTOR_START_S)
SCALE = {'AHU_Sat': 50, 'AHU_Static': 200, 'AHU_Fan': 100, 'AHU_Valve': 100, 'AHU_FilterDp': 200, 'VAV_Zone': 50, 'VAV_Damper': 100, 'RTU_Zone': 50, 'RTU_Mix': 50, 'RTU_Damper': 100,
         'SECP_Speed': 100, 'SECP_Dp': 200, 'HALL_Valve': 100, 'UA_Volt': 120, 'UB_Volt': 120, 'TES_Level': 100, 'CHW_Press': 150, 'CHW_Cond': 200, 'HALL_TempA': 60, 'HALL_TempB': 60, 'HALL_TempC': 60, 'HALL_Load': 300, 'HALL_Rh': 100, 'HALL_FilterDp': 200,
         **{f'{u}_Soc': 100 for u in ('BATT', 'UPSM', 'UPSS')},
         **{n: s for k in BLOCKS for n, s in ((f'TX{k}_Load', 300), (f'TX{k}_Wind', 250), (f'GEN{k}_Fuel', 100))}}
SIMS = [r['fault_tag'] for r in csv.DictReader(open(ROOT / 'plc/out/faults.csv'))]


def raw(name, value):
    """Engineering value -> 4-20 mA, as the field transmitter sends it (scales start at 0)."""
    return min(20.5, max(4.0, 4 + value / SCALE[name] * 16))


class Cooling:
    """The Modelica model of plant/Cooling.mo, stepped in time."""
    def __init__(self):
        path = HERE / 'out/Cooling.fmu'
        if not path.exists():
            sys.exit('plant/out/Cooling.fmu is missing: run plant/build.sh first')
        md = read_model_description(path)
        self.vr = {v.name: v.valueReference for v in md.modelVariables}
        self.fmu = FMU2Slave(guid=md.guid, unzipDirectory=extract(path), modelIdentifier=md.coSimulation.modelIdentifier, instanceName='cooling')
        self.fmu.instantiate(loggingOn=False)
        self.fmu.setupExperiment(startTime=0)
        self.fmu.enterInitializationMode()
        self.fmu.exitInitializationMode()
        self.t = 0.0

    def step(self, dt, **inputs):
        self.fmu.setReal([self.vr[k] for k in inputs], list(inputs.values()))
        self.fmu.doStep(self.t, dt)
        self.t += dt
        return dict(zip(('THall', 'charge', 'PChi'), self.fmu.getReal([self.vr[k] for k in ('THall', 'charge', 'PChi')])))


class Power:
    """One-line load flow: battery UPS output, transformers, switchboards and generators, per unit."""
    def __init__(self):
        n = self.net = pp.create_empty_network()
        bus = lambda name: pp.create_bus(n, vn_kv=1.0, name=name)
        self.ups_bus = bus('UPSOUT')
        self.ups = pp.create_ext_grid(n, self.ups_bus, name='UPS')
        self.sw, self.gen, self.trafo, self.load, self.swb = {}, {}, {}, {}, {}
        for k, b in BLOCKS.items():
            hv, lv, swb, gb = bus(f'TX{k} high'), bus(f'TX{k} low'), bus(f'SWB{k}'), bus(f'GEN{k}')
            self.swb[k] = swb
            self.sw[f'RMU{k}_TX{k}'] = pp.create_switch(n, self.ups_bus, hv, et='b')
            self.trafo[k] = pp.create_transformer_from_parameters(n, hv, lv, sn_mva=b['tx_mva'], vn_hv_kv=1.0, vn_lv_kv=1.0,
                                                                   vkr_percent=1.0, vk_percent=6.0, pfe_kw=1.5 * b['tx_mva'], i0_percent=0.3)
            self.sw[f'TX{k}_SWB{k}'] = pp.create_switch(n, lv, swb, et='b')
            self.sw[f'GEN{k}_SWB{k}'] = pp.create_switch(n, gb, swb, et='b')
            self.gen[k] = pp.create_ext_grid(n, gb, name=f'GEN{k}')
            self.load[k] = pp.create_load(n, swb, p_mw=0)
        self.ch_bus = bus('CH')
        self.sw['SWBM_CH'] = pp.create_switch(n, self.swb['M'], self.ch_bus, et='b')
        self.ch_load = pp.create_load(n, self.ch_bus, p_mw=0)
        self.memo = {}

    def solve(self, closed, ups_on, gens_on, loads_mw, ch_mw):
        key = (tuple(sorted(closed.items())), ups_on, tuple(gens_on.items()), tuple(round(v, 3) for v in loads_mw.values()), round(ch_mw, 3))
        if key in self.memo:
            return self.memo[key]
        n = self.net
        for id_, s in self.sw.items():
            n.switch.at[s, 'closed'] = closed[id_]
        n.ext_grid.at[self.ups, 'in_service'] = ups_on
        for k, on in gens_on.items():
            n.ext_grid.at[self.gen[k], 'in_service'] = on
        q = math.tan(math.acos(PF))
        for k, mw in loads_mw.items():
            n.load.loc[self.load[k], ['p_mw', 'q_mvar']] = mw, mw * q
        n.load.loc[self.ch_load, ['p_mw', 'q_mvar']] = ch_mw, ch_mw * q
        live = lambda b: False
        out = dict(volt={k: False for k in BLOCKS}, ch=False, tx_load={k: 0.0 for k in BLOCKS}, tx_on={k: False for k in BLOCKS},
                   ups_mw=0.0, gen_mw={k: 0.0 for k in BLOCKS})
        if n.ext_grid.in_service.any():
            pp.runpp(n, numba=False)
            vm = n.res_bus.vm_pu
            live = lambda b: not math.isnan(vm.at[b]) and vm.at[b] > 0.85
            out['volt'] = {k: live(self.swb[k]) for k in BLOCKS}
            out['ch'] = live(self.ch_bus)
            for k in BLOCKS:
                hv = n.trafo.at[self.trafo[k], 'hv_bus']
                out['tx_on'][k] = live(hv)
                out['tx_load'][k] = 0.0 if not out['tx_on'][k] else float(n.res_trafo.at[self.trafo[k], 'loading_percent'])
            out['ups_mw'] = float(n.res_ext_grid.p_mw.at[self.ups]) if ups_on else 0.0
            out['gen_mw'] = {k: float(n.res_ext_grid.p_mw.at[self.gen[k]]) if gens_on[k] else 0.0 for k in BLOCKS}
        if len(self.memo) > 5000:
            self.memo.clear()
        self.memo[key] = out
        return out


def hot_spot_ultimate(k_pu, energized):
    """IEEE C57.91 clause 7: ultimate top-oil rise and hot-spot gradient for a load of k_pu."""
    oil = OIL_RISE * ((k_pu ** 2 * LOSS_RATIO + 1) / (LOSS_RATIO + 1)) ** N if energized else 0.0
    return oil, HOT_SPOT_GRADIENT * k_pu ** (2 * M)


class Plant:
    def __init__(self, start=None):
        """start: the PLC's current inputs, so taking over from its own plant model is bumpless."""
        s = start or {}
        self.pos = {b: s.get(f'I_{b}_Closed', nc) for b, nc in BREAKERS.items()}
        self.trip = {b: bool(s.get(f'I_{b}_Trip', False)) for b in BREAKERS}
        self.moving = {b: 0.0 for b in BREAKERS}
        self.gen_run = {k: bool(s.get(f'I_GEN{k}_Running', False)) for k in BLOCKS}
        self.gen_t = {k: 0.0 for k in BLOCKS}
        self.gen_ready = {k: random.uniform(*GEN_READY_S) for k in BLOCKS}
        back = lambda name, default: (s[f'I_{name}_Raw'] - 4) / 16 * SCALE[name] if f'I_{name}_Raw' in s else default
        self.fuel = {k: back(f'GEN{k}_Fuel', 92.0) for k in BLOCKS}
        self.soc = {u: back(f'{u}_Soc', 100.0) for u in ('BATT', 'UPSM', 'UPSS')}
        self.press = back('CHW_Press', 100.0)
        self.foul = 0.0
        # building air side: air handler supply air, VAV zone, rooftop zone, and how long the rooftop compressor has run
        self.air = dict(sat=back('AHU_Sat', 24.0), vz=back('VAV_Zone', 24.0), rz=back('RTU_Zone', 27.0), comp_t=0.0)
        self.motor_t = {m: MOTOR_START_S[m] if s.get(f'I_{m}_Running', True) else 0.0 for m in MOTORS}
        self.oil = {k: None for k in BLOCKS}
        self.grad = {k: None for k in BLOCKS}
        self.beat = {a: int(s.get(f'I_COMM_{a}_Beat', 0)) for a in ('Power', 'Cooling', 'UPS')}
        self.power, self.cooling = Power(), Cooling()
        self.p = None   # last load flow
        self.c = dict(THall=22.0, charge=100.0, PChi=200e3)

    def step(self, dt, o, sim):
        """o: PLC outputs and Op_Reset; sim: fault injection. Returns the PLC inputs to write."""
        reset = o['Op_Reset']
        # breakers: a trip opens and latches until reset; a stuck mechanism does not move
        for b in BREAKERS:
            cause = (b in TRIP_INJECT and sim[f'Sim_{b}_Trip']) or (b.startswith('RMU') and o[f'O_{b}_Trip'])
            if cause:
                self.trip[b] = True
            elif reset:
                self.trip[b] = False
            want = False if self.trip[b] else o[f'O_{b}_Close']
            if want != self.pos[b] and not (b in STUCK and sim[f'Sim_{b}_Stuck']):
                self.moving[b] += dt
                if self.moving[b] >= BREAKER_S or self.trip[b]:
                    self.pos[b], self.moving[b] = want, 0.0
            else:
                self.moving[b] = 0.0
        # generators
        for k in BLOCKS:
            g = f'GEN{k}'
            if not o[f'O_{g}_Start'] or sim[f'Sim_{g}_FailRun'] or sim[f'Sim_{g}_EStop']:
                self.gen_run[k], self.gen_t[k] = False, 0.0
                self.gen_ready[k] = random.uniform(*GEN_READY_S)
            elif not sim[f'Sim_{g}_FailStart'] and not self.gen_run[k]:
                self.gen_t[k] += dt
                self.gen_run[k] = self.gen_t[k] >= self.gen_ready[k]
            if sim[f'Sim_{g}_LowFuel']:
                self.fuel[k] = 10.0
            elif reset:
                self.fuel[k] = 92.0
        # power
        ups_in = not sim['Sim_UA_Loss'] or not sim['Sim_UB_Loss']
        out_bkr = self.pos['UPSTXU_UPSOUT']
        ups_on = (ups_in and (out_bkr or self.pos['UPSIN_UPSOUT'])) or (not ups_in and out_bkr and self.soc['BATT'] > 0)
        running = {m: self.motor_t[m] >= MOTOR_START_S[m] for m in MOTORS}
        factor = SURGE if sim['Sim_Overload'] else 1.0
        it_mw = IT_MW * factor if (self.p or {}).get('volt', {}).get('I', True) else 0.0
        loads = {'I': it_mw, 'M': BLOCKS['M']['base_mw'] + PUMP_MW * running['CHWP'] + 0.02 * running['AHU'], 'B': BLOCKS['B']['base_mw']}
        self.p = p = self.power.solve(self.pos, ups_on, self.gen_run, loads, self.c['PChi'] / 1e6 * running['CH'])
        for k in BLOCKS:
            self.fuel[k] = max(0.0, self.fuel[k] - p['gen_mw'][k] * 1000 * GEN_L_PER_KWH / 3600 / GEN_FUEL_L * 100 * dt)
        # batteries
        on_batt = {'BATT': not ups_in and p['ups_mw'] > 1e-3,
                   'UPSM': not p['volt']['M'] and self.soc['UPSM'] > 0,
                   'UPSS': not p['volt']['B'] and self.soc['UPSS'] > 0}
        for u, on in on_batt.items():
            mw, mwh = (p['ups_mw'], BATT_MWH) if u == 'BATT' else UPS_LOCAL[u]
            self.soc[u] = max(0.0, min(100.0, self.soc[u] + (-mw / mwh / 3600 * 100 if on else RECHARGE_PCT_S) * dt))
        upsm_ok = p['volt']['M'] or on_batt['UPSM']
        # machines: the supply each needs, as in the PLC's own plant model
        supply = {'CHWP': p['volt']['M'], 'CH': p['ch'], 'SECP': upsm_ok, 'CDU': True, 'CAHU': True, 'FWU': True, 'AHU': p['volt']['M'], 'RTU': p['volt']['B'], 'MUW': p['volt']['M']}
        for m in MOTORS:
            if o[f'O_{m}_Run'] and supply[m] and not sim[f'Sim_{m}_Fail'] and not sim[f'Sim_{m}_Overload']:
                self.motor_t[m] = min(MOTOR_START_S[m], self.motor_t[m] + dt)
            else:
                self.motor_t[m] = 0.0
        running = {m: self.motor_t[m] >= MOTOR_START_S[m] for m in MOTORS}
        # water loop pressure
        self.press = max(0.0, min(100.0, self.press + (MAKEUP_PCT_S * running['MUW'] - LEAK_PCT_S * sim['Sim_Leak']) * dt))
        self.foul = min(1.0, self.foul + dt / FOUL_S) if sim['Sim_HALL_Filters'] else 0.0
        # secondary pump drive: follows the PLC's 4-20 mA speed command unless it is stuck
        speed = 0.0 if not running['SECP'] else STUCK_SPEED if sim['Sim_SECP_SpeedStuck'] else (o['O_SECP_Speed_Raw'] - 4) / 16 * 100
        # data hall coil valve: follows the PLC's command unless it is stuck. Opening it lowers the loop pressure; flow is valve times root of pressure
        valve = STUCK_VALVE if sim['Sim_HALL_ValveStuck'] else min(100.0, max(0.0, (o['O_HALL_Valve_Raw'] - 4) / 16 * 100))
        dp = PUMP_HEAD * speed ** 2 / 100 / (1 + (valve / 100) ** 2)
        flow = min(1.0, valve / 100 * math.sqrt(dp / 100))
        # cooling water and data hall air
        q_it = it_mw * 1e6 if p['volt']['I'] else 0.0
        self.c = self.cooling.step(dt, priOn=float(running['CHWP']), chiOn=float(running['CH']), secOn=flow,
                                   airFra=sum(AIR_SHARE[m] for m in AIR_SHARE if running[m]) * (1 - (1 - FOUL_AIR) * self.foul), QIT=q_it)
        # building air side, as in the PLC's own plant model. A stuck damper or valve stays at STUCK_VALVE
        a = self.air
        cmd = lambda name: min(100.0, max(0.0, (o[f'O_{name}_Raw'] - 4) / 16 * 100))
        fan = 0.0 if not running['AHU'] else STUCK_SPEED if sim['Sim_AHU_FanStuck'] else cmd('AHU_Fan')
        static = min(190.0, 100 * (fan / 60) ** 2)   # duct static pressure rises with the square of the speed
        a_valve = STUCK_VALVE if sim['Sim_AHU_ValveStuck'] else cmd('AHU_Valve')
        chilled = running['SECP'] and (self.c['charge'] > 0 or (running['CH'] and running['CHWP']))
        coil = min(1.2, a_valve / 50) if chilled and running['AHU'] else 0.0
        a['sat'] += (26 - 12 * coil - a['sat']) * dt / 30
        v_damper = STUCK_VALVE if sim['Sim_VAV_DamperStuck'] else cmd('VAV_Damper')
        v_cool = min(1.0, max(0.0, v_damper / 100 * (26 - a['sat']) / 12)) if running['AHU'] else 0.0
        a['vz'] += (27 - 6 * v_cool - a['vz']) * dt / 90
        r_damper = STUCK_VALVE if sim['Sim_RTU_DamperStuck'] else cmd('RTU_Damper')
        comp_on = o['O_RTU_Comp_Run'] and running['RTU'] and not sim['Sim_RTU_CompFail']
        a['comp_t'] = min(2.0, a['comp_t'] + dt) if comp_on else 0.0   # 2 s to report running
        r_cool = (r_damper / 100 * 0.5 if running['RTU'] else 0.0) + (0.5 if a['comp_t'] >= 2.0 else 0.0)
        a['rz'] += (28 - 8 * r_cool - a['rz']) * dt / 120
        mix = a['rz'] * (1 - r_damper / 100) + 15 * r_damper / 100   # outside air at 15 C
        # transformer winding hot spot
        wind = {}
        for k in BLOCKS:
            oil_u, grad_u = hot_spot_ultimate(p['tx_load'][k] / 100, p['tx_on'][k])
            if self.oil[k] is None:   # start in steady state
                self.oil[k], self.grad[k] = oil_u, grad_u
            self.oil[k] += (oil_u - self.oil[k]) * dt / OIL_TAU_S
            self.grad[k] += (grad_u - self.grad[k]) * dt / WINDING_TAU_S
            wind[k] = AMBIENT_C + self.oil[k] + self.grad[k]

        noise = lambda kind: random.gauss(0, NOISE[kind])
        power = {f'I_{b}_{x}': v for b in BREAKERS for x, v in (('Closed', self.pos[b]), ('Open', not self.pos[b]), ('Trip', self.trip[b]))}
        for u in ('UA', 'UB'):
            power[f'I_{u}_Volt_Raw'] = 4.0 if sim[f'Sim_{u}_Loss'] else raw(f'{u}_Volt', 100 + noise('volt'))
        for k in BLOCKS:
            g = f'GEN{k}'
            power |= {f'I_TX{k}_Load_Raw': raw(f'TX{k}_Load', p['tx_load'][k]),
                      f'I_TX{k}_Wind_Raw': 0.0 if k == 'I' and sim['Sim_TXI_WindSensor'] else raw(f'TX{k}_Wind', wind[k]),
                      f'I_{g}_Running': self.gen_run[k], f'I_{g}_EStop': sim[f'Sim_{g}_EStop'], f'I_{g}_Fuel_Raw': raw(f'{g}_Fuel', self.fuel[k])}
        ups = {f'I_{u}_OnBattery': on for u, on in on_batt.items()} | {f'I_{u}_Soc_Raw': raw(f'{u}_Soc', self.soc[u]) for u in self.soc}
        ups['I_UPSM_OutputOk'] = upsm_ok
        t = self.c['THall']
        cooling = {f'I_{m}_{x}': v for m in MOTORS for x, v in (('Running', running[m]), ('Fault', sim[f'Sim_{m}_Overload']))}
        cooling |= {'I_TES_Level_Raw': raw('TES_Level', self.c['charge']),
                    'I_SECP_Speed_Raw': raw('SECP_Speed', speed),
                    'I_SECP_Dp_Raw': raw('SECP_Dp', dp + noise('volt') * (dp > 0)),
                    'I_HALL_Valve_Raw': raw('HALL_Valve', valve),
                    'I_CHW_Press_Raw': raw('CHW_Press', self.press + noise('volt')),
                    'I_CHW_Cond_Raw': raw('CHW_Cond', 150.0 if sim['Sim_CHEM_Fail'] else 40.0),
                    'I_HALL_TempA_Raw': 0.0 if sim['Sim_HALL_SensorA'] else raw('HALL_TempA', t + noise('temp')),
                    'I_HALL_TempB_Raw': raw('HALL_TempB', t + noise('temp') + (8.0 if sim['Sim_HALL_DriftB'] else 0.0)),
                    'I_HALL_TempC_Raw': raw('HALL_TempC', t + noise('temp')),
                    'I_HALL_Load_Raw': raw('HALL_Load', q_it / (IT_MW * 1e6) * 100),
                    'I_HALL_FilterDp_Raw': raw('HALL_FilterDp', FILTER_DP_CLEAN + FILTER_DP_RISE * self.foul + noise('volt')),
                    'I_HALL_Rh_Raw': raw('HALL_Rh', (75.0 if sim['Sim_HALL_Humid'] else 45.0) + noise('rh')),
                    'I_AHU_Sat_Raw': raw('AHU_Sat', a['sat'] + noise('temp')),
                    'I_AHU_Static_Raw': raw('AHU_Static', static),
                    'I_AHU_Fan_Raw': raw('AHU_Fan', fan),
                    'I_AHU_Valve_Raw': raw('AHU_Valve', a_valve),
                    'I_AHU_FilterDp_Raw': raw('AHU_FilterDp', (130.0 if sim['Sim_AHU_Filters'] else 50.0) + noise('volt')),
                    'I_AHU_Freeze': sim['Sim_AHU_Freeze'],
                    'I_VAV_Zone_Raw': raw('VAV_Zone', a['vz'] + noise('temp')),
                    'I_VAV_Damper_Raw': raw('VAV_Damper', v_damper),
                    'I_RTU_Zone_Raw': raw('RTU_Zone', a['rz'] + noise('temp')),
                    'I_RTU_Mix_Raw': raw('RTU_Mix', mix + noise('temp')),
                    'I_RTU_Damper_Raw': raw('RTU_Damper', r_damper),
                    'I_RTU_Comp_Running': a['comp_t'] >= 2.0,
                    'I_LDS_Leak': sim['Sim_Leak']}
        # a lost data link freezes that area's signals and its heartbeat
        write = {f'I_SWB{k}_VoltOk': p['volt'][k] for k in BLOCKS}
        for area, signals in (('Power', power), ('UPS', ups), ('Cooling', cooling)):
            if not sim[f'Sim_COMM_{area}']:
                self.beat[area] = (self.beat[area] + 1) % 2_000_000_000
                write |= signals | {f'I_COMM_{area}_Beat': self.beat[area]}
        return write


# ---------- the controller ----------
def send(plc, write, sent):
    """Write only the inputs that changed: the emulator takes about 1 ms for each tag. Returns the tags that failed."""
    new = {t: v for t, v in write.items() if sent.get(t) != v}
    if not new:
        return []
    sent.update(new)
    res = plc.write(*new.items())
    return [r.tag for r in (res if isinstance(res, list) else [res]) if r.error]   # one tag comes back on its own


def reconnect(plc, tries=12, wait=5):
    """Connect again after the emulator dropped the link; give up after about a minute."""
    for _ in range(tries):
        time.sleep(wait)
        try:
            plc.close()
        except Exception:
            pass
        try:
            plc.open()
            return
        except Exception:
            pass
    sys.exit('the controller is not answering')


def run():
    from pycomm3 import LogixDriver
    from pycomm3.exceptions import CommError
    env = dict(l.strip().split('=', 1) for l in open(ROOT / 'ignition/.env') if l.startswith('PLC_'))
    with LogixDriver(f"{env['PLC_ADDRESS']}/{env.get('PLC_SLOT', '0')}") as plc:
        if plc.info.get('name') != 'roottrace_demo':
            sys.exit(f"refusing: the controller runs {plc.info.get('name')!r}, not the demonstration program")
        inputs = [t for t in plc.tags if t.startswith('I_')]
        outputs = [t for t in plc.tags if t.startswith('O_')] + ['Op_Reset']
        missing = [t for t in SIMS if t not in plc.tags]
        if missing:
            sys.exit(f'the controller has no {missing}: download plc/out/roottrace_demo.L5X again')
        plant = Plant({r.tag: r.value for r in plc.read(*inputs)})
        if not plc.write(('Sim_Enable', False)):
            sys.exit('cannot turn off the PLC plant model')
        print('running: the PLC plant model is off until this stops (Ctrl+C)', flush=True)
        sent, late, last, next_at = {}, 0, time.monotonic(), time.monotonic()
        try:
            while True:
                try:
                    values = {r.tag: r.value for r in plc.read(*outputs, *SIMS)}
                    now = time.monotonic()
                    write = plant.step(min(now - last, 1.0), values, values)
                    last = now
                    bad = send(plc, write, sent)
                except CommError:
                    print('connection lost: connecting again', flush=True)
                    reconnect(plc)
                    sent.clear()   # a write may not have arrived: send every input again
                    print('connected again', flush=True)
                    next_at = time.monotonic()
                    continue
                if bad:
                    sys.exit(f'write failed: {bad[:5]}')
                next_at += DT
                if next_at < time.monotonic():
                    late += 1
                    next_at = time.monotonic()
                    if late % 50 == 1:
                        print(f'warning: an exchange took longer than {DT} s ({late} so far)', flush=True)
                time.sleep(max(0.0, next_at - time.monotonic()))
        except KeyboardInterrupt:
            pass
        finally:
            try:
                plc.write(('Sim_Enable', True))
            except CommError:
                reconnect(plc, tries=3)   # never leave the controller without a plant model
                plc.write(('Sim_Enable', True))
            print('stopped: the PLC plant model is back on', flush=True)


# ---------- check: the models on their own, with a stand-in for the PLC's outputs ----------
def check():
    normal = {f'O_{b}_Close': nc for b, nc in BREAKERS.items()} | {f'O_GEN{k}_Start': False for k in BLOCKS} \
        | {f'O_RMU{k}_TX{k}_Trip': False for k in BLOCKS} | {f'O_{m}_Run': True for m in MOTORS} | {'O_SECP_Speed_Raw': 20.0, 'O_HALL_Valve_Raw': 20.0, 'O_AHU_Fan_Raw': 14.0, 'O_AHU_Valve_Raw': 12.0, 'O_VAV_Damper_Raw': 17.0, 'O_RTU_Damper_Raw': 14.0, 'O_RTU_Comp_Run': False, 'Op_Reset': False}
    def scenario(minutes, faults=(), outputs=None, watch=lambda pl, w: None):
        random.seed(1)   # the same sensor noise in every run, so runs can be compared
        pl = Plant()
        sim = {s: s in faults for s in SIMS}
        o = normal | (outputs or {})
        w = pl.step(1.0, normal, {s: False for s in SIMS})   # start in normal running, as when taking over from the PLC
        for i in range(int(minutes * 60)):
            w = pl.step(1.0, o, sim)
            watch(pl, w)
        return pl, w
    val = lambda w, name: (w[f'I_{name}_Raw'] - 4) / 16 * SCALE[name]

    class FakePlc:   # answers like pycomm3: a list, or one result for one tag
        def write(self, *tags):
            self.got = dict(tags)
            res = [type('R', (), dict(tag=t, error=None)) for t in self.got]
            return res if len(res) > 1 else res[0]
    plc, sent = FakePlc(), {}
    assert send(plc, {'a': 1, 'b': 2}, sent) == [] and plc.got == {'a': 1, 'b': 2}
    assert send(plc, {'a': 1, 'b': 3}, sent) == [] and plc.got == {'b': 3}
    assert send(plc, {'a': 1, 'b': 3}, sent) == [] and plc.got == {'b': 3}   # nothing changed: nothing written

    class Flaky:   # the emulator refuses twice, then answers
        n = 0
        def close(self): pass
        def open(self):
            self.n += 1
            if self.n < 3:
                raise OSError('refused')
    reconnect(f := Flaky(), wait=0)
    assert f.n == 3
    try:
        reconnect(Flaky(), tries=2, wait=0)
        raise AssertionError('gave up too late')
    except SystemExit:
        pass

    pl, w = scenario(10)
    loads = [round(val(w, f'TX{k}_Load')) for k in BLOCKS]
    print('normal: transformer loads %', loads, ' hall', round(val(w, 'HALL_TempA'), 1), 'C  storage', round(val(w, 'TES_Level')), '%  winding',
          [round(val(w, f'TX{k}_Wind')) for k in BLOCKS], 'C')
    assert 55 <= loads[0] <= 75 and 15 <= loads[1] <= 40 and 15 <= loads[2] <= 30, loads
    assert 20 <= val(w, 'HALL_TempA') <= 24 and val(w, 'TES_Level') > 95
    assert all(w[f'I_SWB{k}_VoltOk'] for k in BLOCKS) and not any(w[f'I_GEN{k}_Running'] for k in BLOCKS)
    assert all(val(w, f'TX{k}_Wind') < 110 for k in BLOCKS)

    pl, w = scenario(3, {'Sim_UA_Loss', 'Sim_UB_Loss'})
    soc = val(w, 'BATT_Soc')
    print(f'both utilities lost, nothing switched: battery {soc:.0f}% after 3 min')
    assert w['I_BATT_OnBattery'] and all(w[f'I_SWB{k}_VoltOk'] for k in BLOCKS) and 55 < soc < 85

    times = []
    def first(pl, w):
        if w['I_GENI_Running'] and not times:
            times.append(pl.cooling.t)
    scenario(0.2, outputs={'O_GENI_Start': True}, watch=first)
    print(f'generator start: running after {times[0]:.0f} s')
    assert times and GEN_READY_S[0] <= times[0] <= GEN_READY_S[1] + 1
    for f in ('Sim_GENI_FailStart', 'Sim_GENI_EStop'):
        assert not scenario(0.2, {f}, {'O_GENI_Start': True})[1]['I_GENI_Running'], f

    pl, w = scenario(10, {'Sim_Overload'})
    print(f"load surge: data hall transformer {val(w, 'TXI_Load'):.0f}%, winding {val(w, 'TXI_Wind'):.0f} C after 10 min, hall {val(w, 'HALL_TempA'):.1f} C")
    assert val(w, 'TXI_Load') > 140 and 80 < val(w, 'TXI_Wind') < 150   # an oil-filled transformer takes hours, not minutes, to trip

    pl, w = scenario(10, {'Sim_CH_Fail'})
    print(f"chiller failed: hall {val(w, 'HALL_TempA'):.1f} C, storage {val(w, 'TES_Level'):.0f}% after 10 min")
    assert not w['I_CH_Running'] and val(w, 'HALL_TempA') > 27

    pl, w = scenario(0.1, {'Sim_TXI_SWBI_Stuck'}, {'O_TXI_SWBI_Close': False})
    assert w['I_TXI_SWBI_Closed'], 'a stuck breaker must not open'
    pl, w = scenario(0.1, {'Sim_SWBM_CH_Trip'})
    assert w['I_SWBM_CH_Trip'] and w['I_SWBM_CH_Open'] and not w['I_CH_Running']

    pl, w = scenario(3, {'Sim_Leak', 'Sim_MUW_Fail'})
    print(f"leak with the make-up pump failed: loop pressure {val(w, 'CHW_Press'):.0f}% after 3 min")
    assert not w['I_MUW_Running'] and val(w, 'CHW_Press') < 40
    assert val(scenario(3, {'Sim_Leak'})[1], 'CHW_Press') > 95, 'the make-up pump must cover a leak'

    # less water through the coils leaves the hall warmer: what the PLC's valve control relies on. The pumps hold the pressure at its setpoint
    held = lambda pct: {'O_HALL_Valve_Raw': 4 + pct * 0.16, 'O_SECP_Speed_Raw': 4 + 0.16 * 100 * math.sqrt((1 + (pct / 100) ** 2) / PUMP_HEAD)}
    pl, w = scenario(0.1, outputs=held(60))
    assert abs(val(w, 'SECP_Dp') - 100) < 2, val(w, 'SECP_Dp')
    hall = {pct: val(scenario(30, outputs=held(pct))[1], 'HALL_TempA') for pct in (100, 60, 40)}
    stuck = val(scenario(30, {'Sim_SECP_SpeedStuck'})[1], 'HALL_TempA')
    shut = val(scenario(30, {'Sim_HALL_ValveStuck'})[1], 'HALL_TempA')
    print('hall after 30 min at valve', {k: round(v, 1) for k, v in hall.items()}, f' drive stuck low {stuck:.1f} C  valve stuck {shut:.1f} C')
    assert hall[100] < 23 < 25 < hall[40] and hall[100] < hall[60] < hall[40] and stuck > 27 and shut > 27
    # clogged hall filters overheat the hall even with the pumps flat out, so the slow fault ends in an alarm
    clog = val(scenario(30, {'Sim_HALL_Filters'})[1], 'HALL_TempA')
    print(f'hall after 30 min of clogging filters at full speed {clog:.1f} C')
    assert clog > 27
    # the filters' pressure drop passes the change limit before the hall overheats
    dp_at = next(m for m in range(1, 31) if val(scenario(m, {'Sim_HALL_Filters'})[1], 'HALL_FilterDp') > 100)
    print(f'filter pressure drop passes its limit after {dp_at} min')
    assert 15 <= dp_at <= 20

    # every fault the PLC can inject changes what the plant reports
    base = scenario(0.5)[1]
    for f in SIMS:
        o = {'O_GENI_Start': True, 'O_GENM_Start': True, 'O_GENB_Start': True} if 'Fail' in f and 'GEN' in f else {}
        if f == 'Sim_RTU_CompFail':   # shows only when the compressor is told to run
            o = {'O_RTU_Comp_Run': True}
        if f.endswith('_Stuck') and f[4:-6] in BREAKERS:   # shows only when the breaker is told to move
            bkr = f[4:-6]
            o = {f'O_{bkr}_Close': not BREAKERS[bkr]}
        if 'FailRun' in f:   # a generator must be running before it can stop
            random.seed(1); pl = Plant(); sim = {s: False for s in SIMS}
            for _ in range(10): pl.step(1.0, normal | o, sim)
            sim[f] = True
            w = pl.step(1.0, normal | o, sim)
            assert not w[f"I_{f.split('_')[1]}_Running"], f
            continue
        ref = scenario(0.5, outputs=o)[1] if o else base
        assert scenario(0.5, {f}, o)[1] != ref, f'{f} has no effect'
    print(f'ok: plant models behave as expected, {len(SIMS)} faults all have an effect')


if __name__ == '__main__':
    check() if '--check' in sys.argv else run()
