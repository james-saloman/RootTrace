# Plant models

`plant.py` plays the field equipment for the demonstration PLC, using realistic models. While it runs, it replaces the PLC's own simple plant model (program `P_Sim`). The control logic, Ignition and the report do not change.

```
plant.py  --reads O_ and Sim_ tags-->  PLC (Logix Echo)  -->  Ignition  -->  report
          <--writes I_ tags----------
```

| Part | Model | Source |
|---|---|---|
| Cooling: chiller, primary and secondary pumps, stratified storage tank, data hall coils, room air and its heat mass | `Cooling.mo`, run as an FMU | Modelica Buildings Library 14, OpenModelica 1.27 |
| Power: which switchboards have voltage, transformer loading | Load flow, per unit | pandapower |
| Transformer winding temperature | Top-oil and hot-spot model, typical constants | IEEE C57.91, clause 7 |
| Building air units: room temperatures, fans, valves, dampers, compressors | Same relations as the PLC's own model (`plc/src/air.mjs`) | `plant.py` |
| Generators, batteries, breakers, machines, sensors | Start times, fuel and battery energy, 4-20 mA with noise | `plant.py` |

Sizes and loads are round demonstration values, not from any site. They are at the top of `plant.py` and `Cooling.mo`.

## Run
You need Docker (to build the model) and Python 3.10 or later. To run against the controller, first set it up as in [ignition/README.md](../ignition/README.md). Run these from the repository root:

```bash
plant/build.sh                                # once, and after changing Cooling.mo: builds plant/out/Cooling.fmu (first build about 2 minutes)
python3 -m venv .venv && .venv/bin/pip install -r plant/requirements.txt
.venv/bin/python plant/plant.py --check       # checks the models, no controller needed
.venv/bin/python plant/plant.py               # runs against the controller in ignition/.env until Ctrl+C
```

- **Inject faults** with the same `Sim_` tags as before, listed in `plc/out/faults.csv`.
- While it runs, `Sim_Enable` is off, so the PLC's own model is idle. **Ctrl+C** turns it back on. If the program is killed instead, set `Sim_Enable` back to `1` by hand.
- It refuses any controller that does not run the demonstration program.

## What is more realistic than the PLC's own model
- **Transformers** heat over hours, as real oil-filled ones do. A load surge raises the alarms at once but takes hours, not minutes, to trip on winding temperature.
- **The data hall** warms at a rate set by its air and heat mass. The storage tank empties at a rate set by its volume and the load.
- **Batteries** drain by the power they supply. Generators start in a few seconds, with some variation.
- **Power and cooling are linked:** transformer loading comes from the load flow, and chiller power follows the cooling it delivers.

These models found a real control fault. When the chillers stopped, the primary pumps kept running and pushed warm water past the storage tank to the data hall. The PLC now stops the primary pumps when no chiller is usable, and holds them while a chiller waits to restart.

## Limits
- Timings fit the PLC's limits: running signals arrive within its 5 s proof time. Some real chillers take longer.
- The secondary pump drive and the data hall coil valve follow the PLC's commands at once, with no ramp.
- Loop pressure and coil water flow come from a simple pump and valve relation shared with the PLC's own model. Pressure rises with the square of pump speed, and falls as the valve opens or water leaks. `Cooling.mo` gets only the resulting coil flow.
- Data hall humidity and water conductivity are fixed values, raised only by their faults.
- Losing one data hall air unit overheats the hall in the PLC's own model, but not in this one.

## Change it
Every `Sim_` tag must act here as it does in the PLC's own model (`plc/src/demo.mjs` and `plc/src/air.mjs`): change both together, then run `--check`.
