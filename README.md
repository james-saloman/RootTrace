# RootTrace

RootTrace shows how a fault in a data center spreads, and finds its root cause, without risking real equipment.

A demonstration PLC program controls simulated power and cooling equipment. Ignition stores its alarms and history and shows them to operators. Fixed rules and an AI agent then work out what went wrong. If an operator command can help, the agent proposes it and a person approves it.

Everything here is simulated. Loads, timings and names are demonstration values, not from any real site.

## How it fits together

```mermaid
flowchart LR
  plant["Plant models<br/>plant/"] <-->|inputs and outputs| plc["PLC program<br/>plc/"]
  plc -->|tags, alarms| ign["Ignition gateway<br/>ignition/"]
  ign -->|alarm journal, history| db[(Postgres)]
  db --> rules["Fixed rules<br/>report.mjs"]
  db --> agent["AI agent<br/>mcp.mjs"]
  rules --> screen["Report screen"]
  agent -->|proposed fix| screen
  screen -->|approved by a person| ign
  ign -->|one operator command| plc
```

The browser simulator (`sim/`) runs on its own. Its diagnosis rules and equipment descriptions are also used by the report and the agent.

| Folder | What it holds | Guide |
|---|---|---|
| `sim/` | Browser simulator: 3D scene, flow diagrams, component inspector, incident report | below |
| `plc/` | PLC program: sources, generated Studio 5000 project, fault and alarm lists | [plc/README.md](plc/README.md) |
| `plant/` | Realistic cooling and power models that play the field equipment | [plant/README.md](plant/README.md) |
| `ignition/` | Gateway, operator screens, database, incident report, AI agent tools | [ignition/README.md](ignition/README.md) |
| `docs/` | [Roadmap and scoring results](docs/plan.md), [current status](docs/status.md), presentation pages | |

## Where to start

| You want to | Do this | You need |
|---|---|---|
| Explore the simulator | Open `sim/index.html` | A browser and internet (Three.js and Tailwind load from a CDN) |
| See how the PLC reacts to each fault | Open `plc/out/walkthrough.html` | A browser |
| Run the operator screens | Follow [ignition/README.md](ignition/README.md) | Docker, and Logix Echo for live values |
| Use the realistic plant models | Follow [plant/README.md](plant/README.md) | The above, Docker and Python 3.10 or later |

## The simulator

It shows **one of each component** and how they work together, not real equipment counts. **EPMS** mode shows the power path. **BMS** mode shows the cooling water.

- **Select a component** in the 3D view, the diagram or the search (Ctrl+K). The inspector shows its present state, recent events, neighbours, feeds, readings and alarms.
- **If it is lost** calculates what loses power at once, what is still down after the backups act, and the effect on cooling. **Preview in map** shows this without changing the simulation.
- **Guided tours** follow the power or the cooling water, one component at a time.
- **Scenarios** in the left sidebar cause a fault: utility loss, battery UPS fault, transformer overload, cooling outages, a leak, a generator, breaker, pump or sensor failure, or a lost data link. A slider sets the data hall coil valve. **Reset to normal** clears them all.
- **Incident report** names the causes, what followed from each, what to inspect, how to fix it and how to prevent it.

### Simplified or assumed
- Loads, battery runtimes, generator timing, storage and temperatures are demonstration values.
- Each component has one source at a time: utility first, then generator, then battery.
- There is no automatic overcurrent trip. Only transformer over-temperature trips by itself.
- A generator is shown on all three power blocks. Fitting them in stages is not modelled.
- The battery UPS is one conversion chain with a bypass, with no parallel units.
- A component's note says when its power feed or detail is unconfirmed.

### Change it
- **Add a component:** add it to `TOPOLOGY` in `sim/data/engine.js` with `nd(...)` and `ed(...)`, and to `TOUR`. Give its type a model in `MODELS` (`sim/index.html`) and a text entry in `sim/data/componentKnowledge.js`.
- **Add a scenario:** change the state `S` in a function in `engine.js`, then add its button in `index.html`.
- **Connect a real feed:** replace `DataProvider.update`. The comment above the simulation section in `engine.js` lists what it must fill.

Then run the check below and the browser steps in [sim/docs/TEST-CHECKLIST.md](sim/docs/TEST-CHECKLIST.md). Read [sim/docs/DESIGN.md](sim/docs/DESIGN.md) before changing the look.

## Checks

Run these from the repository root with Node.js 22 and Python 3. They need no controller, gateway or database. Each prints a line starting with `ok`.

```bash
node sim/tests/check-sim.mjs            # simulator and diagnosis rules, about 30 s
node plc/src/check.mjs                  # rebuilds plc/out and runs every fault, about 4 min
node ignition/build.mjs                 # rebuilds and checks ignition/gateway
python3 ignition/approve_test.py        # approval script; run after build.mjs
node ignition/report.mjs --check        # every fault gets the right cause, about 1 min
node ignition/github.mjs --check
node ignition/mcp.mjs --check
node ignition/analyse-watch.mjs --check
```

| Workflow | When it runs | What it does |
|---|---|---|
| `checks.yml` | Every push and pull request | The checks above. Also fails if generated files differ from the committed ones |
| `plant.yml` | Weekly, and when `plant/` or the fault list changes | Checks the plant models |
| `deploy-smoke.yml` | Pull requests that change `ignition/`, only if the variable `ACCEPT_IGNITION_EULA` is `Y` | Starts a temporary gateway, deploys to it and compares it with the repository |
| `critical-incident.yml` | When the report service sends a critical incident | Opens a GitHub issue. Off by default |

`plc/out/` and `ignition/gateway/` are generated. Edit their sources, rebuild, and commit both.

## License
[MIT](LICENSE)
