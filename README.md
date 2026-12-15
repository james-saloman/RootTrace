# RootTrace

RootTrace is a data center simulation platform for testing and understanding how faults develop, without risking real equipment. A PLC runs the control logic and simulates the behaviour of data center systems, while Ignition screens give operators a live view of equipment status, trends and alarms.

This repository holds a data-center power and cooling simulator, with a demonstration PLC program and a local test setup. Roadmap: [docs/plan.md](docs/plan.md).

## Folders
```
sim/             browser simulator: open sim/index.html
  data/          topology and simulation engine, component descriptions
  styles/        colours, type and UI components
  tests/         automatic self-check
  docs/          design rules, style guide, browser test checklist
plc/             demonstration PLC program (plc/README.md)
  src/           sources and checks
  out/           generated project files and lists
plant/           plant models that play the field equipment (plant/README.md)
ignition/        local SCADA and database test setup in Docker (ignition/README.md)
docs/            roadmap (plan.md) and status
```

## Simulator
Open `sim/index.html` in a browser (internet needed for the Three.js / Tailwind CDNs).

It shows **one of each component** and how they work together. It is not a count of the real equipment.

- **Click a component** (3D, diagram or search): the inspector shows its live state, neighbourhood map and feeds. Open **About**, **If it is lost**, **Troubleshooting** or **What to watch** for the detail; opened sections stay open.
- The inspector opens with a live **Now** sentence, recent events and a mini-map of the component's neighbourhood (click a box to move there, **Expand** for the large view). Events show on it: tripped breakers, generator transfers, overloads and dead areas.
- **If it is lost** is calculated from the present state: what loses power at once and after backups act, and the effect on cooling. **Preview in map** shows it without changing the simulation (Esc or **Exit preview** to leave). **‹** returns to the previous selection.
- **Readings** groups values by what matters for that component, with trend arrows and bars against limits. **Alarms** lists its events, with a likely cause where one is known.
- **Guided tours** (Power, Cooling water): walk through with Back and Next.
- **What if** (left sidebar): lose a utility or both, fail the battery UPS, overload a transformer, lose a switchboard or the chillers, add a leak. An active scenario is highlighted and says what the next click does.
- **EPMS** shows the power path, **BMS** the cooling water.

## Change it
- Check after a change: `node sim/tests/check-sim.mjs`, then the browser steps in `sim/docs/TEST-CHECKLIST.md`.
- Add a component in `TOPOLOGY` (in `sim/data/engine.js`): `nd(id,type,sub,name,x,z,{lvl,load,kva,kw,batt})` plus `ed(from,to)` (`br:'closed'` by default gives a clickable breaker). Give the new `sub` a model in `MODELS` and an entry in `sim/data/componentKnowledge.js`, and add the id to `TOUR`.
- Add a scenario: change `S` (e.g. `S.br[id]='tripped'`), call `solve()`, add a button and wire `onclick`.
- Connect real data: replace `DataProvider.update(S,dt)` so it fills `S.tag[nodeId]` (`'U'|'G'|'B'|undefined`), `S.ed[edgeId]` (`{dir,tag,kw}`), `S.m[nodeId]` (`{kw}`), `S.cwA`, and optionally `S.gen/S.soc/S.xf/S.br`.

## What is simplified or assumed
- Loads, battery runtimes, generator timing, storage and temperature behaviour are demonstration values.
- A generator is shown on all three power blocks. Fitting them in stages is not modelled.
- The battery UPS is one conversion chain with a bypass; parallel units are not modelled.
- Components whose power feed or detail is unconfirmed say so in their note.
- One source per component; priority utility > generator > battery. No automatic overcurrent trip.

## PLC program and test setup
- `node plc/src/build.mjs` builds, `node plc/src/check.mjs` checks.
- Start the test setup from `ignition/`: see [ignition/README.md](ignition/README.md).

## Checks
```
node sim/tests/check-sim.mjs
node plc/src/check.mjs
node ignition/build.mjs
python3 ignition/approve_test.py
node ignition/report.mjs --check
node ignition/mcp.mjs --check
```
Each must print `ok`. They run on every push (`.github/workflows/checks.yml`). The plant model check runs weekly and when `plant/` changes (`.github/workflows/plant.yml`). After editing `plant/`, also run `plant/plant.py --check` (see [plant/README.md](plant/README.md)).
