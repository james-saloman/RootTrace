# Plant models

A program that plays the field equipment for the demonstration PLC, with realistic models. It replaces the PLC's own simple plant model (program `P_Sim`) while it runs. The control logic, Ignition and the report do not change.

```
plant.py  --reads O_ and Sim_ tags-->  PLC (Logix Echo)  -->  Ignition  -->  report
          <--writes I_ tags--------
```

| Part | Model | Source |
|---|---|---|
| Cooling: chiller, primary and secondary pumps, stratified storage tank, data hall coils, room air and its heat mass | `Cooling.mo`, run as an FMU | Modelica Buildings Library 14, OpenModelica 1.27 |
| Power: which switchboards have voltage, transformer loading | Load flow, per unit | pandapower |
| Transformer winding temperature | Top-oil and hot-spot model, typical constants | IEEE C57.91, clause 7 |
| Generators, batteries, breakers, machines, sensors | Start times, fuel and battery energy, 4-20 mA with noise | `plant.py` |

Sizes and loads are round demonstration values, not from any site. They are at the top of `plant.py` and `Cooling.mo`.

## Run
Needs Docker (to build the model) and Python 3.10 or later.
```bash
plant/build.sh                                # once: builds plant/out/Cooling.fmu (first build about 2 minutes)
python3 -m venv .venv && .venv/bin/pip install -r plant/requirements.txt
.venv/bin/python plant/plant.py --check       # no controller: checks the models
.venv/bin/python plant/plant.py               # runs against the controller in ignition/.env until Ctrl+C
```
While it runs, `Sim_Enable` is off, so the PLC's own model is idle. Stopping puts it back on. Inject faults with the same `Sim_` tags as before (`plc/out/faults.csv`). It refuses any controller that does not run the demonstration program.

## What is more realistic than the PLC's own model
- Transformers heat over hours, as real oil-filled ones do. A load surge raises the alarms at once but takes hours to trip on winding temperature, not minutes.
- The data hall warms at a rate set by its air and heat mass, and the storage tank empties at a rate set by its volume and the load.
- Batteries drain by the power they supply. Generators start in a few seconds, with some variation.
- Transformer loading comes from the load flow. Chiller power follows the cooling it delivers, so cooling and power are linked.

## Found by the models
- When the chillers stopped, the primary pumps kept running and pushed warm water past the storage tank to the data hall. The PLC's own model hid this. The PLC now stops the primary pumps when no chiller is usable, and holds them while a chiller waits to restart.

## Limits
- Timings are chosen to fit the PLC's limits: running signals within its 5 s proof time. Some real chillers take longer to report running.
- The secondary pump drive and the data hall coil valve follow the PLC's commands at once, with no ramp.
- Loop pressure and coil water flow come from a simple pump and valve relation in `plant.py`, shared with the PLC's own plant model: the pressure rises with the square of pump speed and falls as the valve opens. `Cooling.mo` gets only the resulting coil flow.
- Humidity is a fixed value, raised by its fault. Water conductivity too.
- Loop pressure is a simple balance of leak against make-up, not part of the Modelica model.
- If the program is killed instead of stopped with Ctrl+C, set `Sim_Enable` back to 1 by hand.
