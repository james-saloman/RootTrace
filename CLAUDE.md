# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

RootTrace: a simulated data center (power monitoring EPMS, building management BMS) used to develop root-cause analysis. A demonstration PLC program runs simulated equipment, Ignition stores alarms and history, and fixed rules plus an AI agent find the cause and propose fixes that a person approves. The repository is public.

## Rules that override everything else

1. **No client details.** Nothing may identify the client: no names, floor plans, room or system tags, equipment brands or model numbers, exact schedule figures, or references to their documents. Client files never go in the repository; `confidentials/` stays git-ignored.
2. **Generic ratings and terms.** Voltages are only High / Medium / Low / DC. Sizes and loads are round demonstration values. Say battery UPS, main switchboard, main switchgear, building services, not project-specific terms.
3. **Exception for `plc/`, `plant/`, `ignition/`.** They may name the PLC and SCADA products and an emulator controller type, because their files need them. Never take these from client documents. The building air side (`plc/src/air.mjs`) may have the same kinds of sensors, outputs and control loops as real units of its type, but its logic, names and numbers are written from scratch: no client tag names, brands, setpoints, schedules or room names.
4. **One of each component, not real counts.** The user wants to see how each is used, why, and how power and water flow between them. Don't add repeated equipment back.
5. **The agent never sees the answers.** Nothing an agent can read through `ignition/mcp.mjs` may show `Sim_` or `P_` tags, the plant simulation or the fault list. Keep `Sim_` and `P_` tags out of Ignition.
6. **Only an approved fix writes to the controller from Ignition.** See "Approved fixes" below. Don't add another write path.

## Layout

| Folder | Content | Edit | Generated, don't edit |
|---|---|---|---|
| `sim/` | Browser simulator. No build, no installed dependencies | all | |
| `plc/` | Demonstration PLC program | `src/` | `out/` |
| `plant/` | Realistic plant models that play the field equipment | `plant.py`, `Cooling.mo` | `out/` (git-ignored) |
| `ignition/` | Gateway setup, screens, report, agent tools, Docker Compose | `*.mjs`, `styles/`, `project-props/` | `gateway/` |

Each of `plc/`, `plant/` and `ignition/` has a README with setup and usage. `docs/plan.md` is the roadmap and scoring results, `docs/status.md` the current state and open findings, `docs/fix-plan.md` the planned fixes. `.claude/skills/analyse-incident/` is the agent's method.

**Shared code crosses folders**, so a change can break a check elsewhere:
- `sim/data/engine.js` and `componentKnowledge.js` are loaded by the page, `check-sim.mjs`, `report.mjs` and `mcp.mjs`.
- `plc/src/demo.mjs` (with `air.mjs`) is the source of tags, alarms and faults for the PLC build and for `tags.mjs`, `fixes.mjs`, `report.mjs` and `mcp.mjs`.
- `plc/out/faults.csv` is read by `plant.py`.

## Checks

Each must print `ok`. Run the ones your change can affect; CI (`checks.yml`) runs all but the last. It also fails if `plc/out/` or `ignition/gateway/` differ from a fresh build, so commit rebuilt files with their sources.

| Command | Run after changing | Time |
|---|---|---|
| `node sim/tests/check-sim.mjs` | `sim/data/` | 30 s |
| `node plc/src/check.mjs` (rebuilds `plc/out/`) | `plc/src/` | 4 min |
| `node ignition/build.mjs` (rebuilds `gateway/`) | `ignition/` tags, screens, styles or fixes, or `plc/src/` | seconds |
| `python3 ignition/approve_test.py` (after `build.mjs`) | approval handler, fixes | seconds |
| `node ignition/report.mjs --check` | rules in `engine.js` or `report.mjs`, PLC alarms | 1 min |
| `node ignition/mcp.mjs --check` | `mcp.mjs`, `engine.js`, `plc/src/` | seconds |
| `node ignition/github.mjs --check`, `node ignition/analyse-watch.mjs --check` | those files | seconds |
| `.venv/bin/python plant/plant.py --check` | `plant/`, plant simulation or faults in `plc/src/`. Run `plant/build.sh` first if `Cooling.mo` changed | 1 min |

`check-sim.mjs` is one sequential script whose assertions share state: there is no single-test option, and it stops at the first failure. For UI changes in `sim/`, also follow `sim/docs/TEST-CHECKLIST.md` in a browser.

## PLC program (`plc/`)

- `build.mjs` writes the `.L5X` projects and tag lists. `check.mjs` rebuilds them, checks names, types and rungs, runs every fault in a stand-in interpreter (`interp.mjs`), then writes `test_sheet.csv` and `walkthrough.html`. It is not a Logix compiler: only Studio 5000 proves the program.
- The check rejects BOOL operands in compare, math and move instructions, which Studio 5000 refuses.
- `P_Sim` (Structured Text) is the plant simulation and the only program that reads `Sim_` tags. `P_Control` (Ladder) reads only inputs and operator commands.
- `air.mjs` holds the building air side as tables; `demo.mjs` turns them into tags, alarms, faults, rungs and simulation.
- An operator command with `fix:false` (such as manual mode) can't be proposed by the agent.

## Plant models (`plant/`)

`plant.py` replaces `P_Sim` while it runs: it turns `Sim_Enable` off and writes the `I_` tags. It handles every `Sim_` tag in `faults.csv`. **Keep it in step** with `P_Sim` in `demo.mjs` and `plant` in `air.mjs`.

## Ignition (`ignition/`)

### Screens and gateway
- `screens.mjs` and `tags.mjs` generate the views and tags; `build.mjs` writes and checks `gateway/`; `setup.sh` copies it into the gateway.
- Every style class lives in `styles/styles.css` and every colour in `styles/theme.mjs`. Views set `classes` only, never inline style. Read `ignition/docs/DESIGN.md` before changing a screen.
- `project-props/` (identity provider) is binary, saved from the Designer. Don't generate it.
- `deploy.mjs` pushes the project over the REST API (token `deploy`, from `IGNITION_API_KEY` in `.env`). It refuses a non-local gateway without `--remote`. `drift.mjs` (read only) compares a gateway with the repo.
- Tags and the controller device have no read endpoint in the API, so `setup.sh` is their only path and `drift.mjs` can't check them.
- `demo-data.mjs` gives a preview gateway made-up values when there is no controller.
- The controller address and slot live only in `ignition/.env` (private).

### Incident report
- `report.mjs` runs the rules of `engine.js` on the stored alarms. The `report` service runs it with `--watch` to fill the Report screen's table. Restart that service after changing `report.mjs`, `github.mjs`, `sim/data/` or `plc/out/`.
- `RULES` maps each PLC alarm to a simulator component and event kind. Two data-link alarms must not share a component.
- `STATES` are events from tag history, not alarms: changeovers, generator starts and the coil valve fully open. The open valve is recorded only while the hall temperature alarm is on.
- Critical incidents (a priority 1 cause alarm) go through `github.mjs` as a `repository_dispatch` event, and `critical-incident.yml` opens the issue. Off unless `GITHUB_ISSUES=on`.

### Agent
- `mcp.mjs` is the MCP server (registered in `.mcp.json`) used by the `analyse-incident` skill. Its tools are read-only except `propose_fix`, which only stores a row in `rca_fixes`.
- It never connects to the controller. Its database login `agent` (created by `report.mjs --watch`) can only read and add a proposal.
- `analyse-watch.mjs` runs the skill headless on new incidents and stores the answer in `rca_analysis`.
- Restart Claude Code after changing `mcp.mjs`: `/clear` keeps the old server running.

### Approved fixes
- `fixes.mjs` lists the only commands an agent may propose. A proposal expires after 5 minutes.
- A person approves it on the Report screen by typing the user name and password of a user with the approver role (`APPROVER_ROLE`). The session itself can belong to any signed-in user: every page needs one, and those accounts have no role. They are made by hand on the gateway.
- The tag provider refuses every tag write from a session. The gateway message handler `approveFix` (`HANDLER` in `screens.mjs`) is the only thing that writes a tag, after it checks the password, role, fix and alarms. A new write goes through that handler, never a screen or session script.
- `report.mjs --watch` then records whether the expected alarm cleared. It never retries.

## Simulator (`sim/`)

`index.html` is the markup plus one module script (scene, UI, loop). `data/engine.js` holds the topology and simulation. `data/componentKnowledge.js` holds all inspector text. `styles/` and `docs/` are the design system. The page must open straight from disk, so the two data files stay classic scripts: no ES modules, no TypeScript.

**The engine must load without a page.** Node supplies only `toast`, `refresh` and `globalThis.KNOWLEDGE`, so `engine.js` must not touch the DOM or Three.js when it loads or when a tested function runs. To test a new function, add it to the `return{...}` list in `check-sim.mjs`.

### Topology
- `TOPOLOGY` is the only place components and positions live: `nd(id,type,sub,name,x,z,o)`, `ed(from,to,o)`; the comment above it lists the options. An edge has a breaker unless it is a `tap`. `WATER` lists who sends water to whom; `TOUR.power` and `TOUR.water` are the guided walks.
- Adding a component touches: `nd` + `ed`, a knowledge entry for its `sub`, a model in `MODELS`, a `TOUR` stop, and `PB` / `WB` if it belongs in a flow diagram.
- The engine names some ids directly (`UA`, `UB`, `HALL`, `CH`, `CHWP`, `CHM`, `SECP`, `BOUTIN`, `BYPASS`, `MECHIN`, `CHFEED`). Each generator is assumed to feed one switchboard that has one other feeder (`BLOCK`).
- Knowledge is keyed by `sub||type`, with per-id `instances` overrides and a `generic` fallback. Checked writing rules: at most 20 words a sentence, acronyms spelled out before use. The `note` field says what is unconfirmed.

### Simulation
- `S` is the single state object the UI reads. `solve()` floods from sources in priority order utility → running generators → batteries (main battery first), producing `S.tag`, `S.ed`, `S.demand`, `S.m`.
- Each node has one source tag, and non-tree edges render as dead (such as the main switchgear tie).
- `simulate()` is the 1 s tick: generators and changeover, cooling water (`S.cwA`, constants `CW`), hall temperature, batteries, transformer temperature (the only automatic trip). `S.valve` is the coil valve slider.
- Equipment faults are `S.fault[id]`, toggled by `scenFault(id)`; the component's type sets the effect. While the cooling data link (`CHM`) is lost, `alarm()` freezes the kinds in `COOLING`, but the screen still shows true values.
- `DataProvider.update` is the swap point for a real feed.
- `impact(id)` ("If it is lost") is a dry run on a clone of `S`: `S.gone` removes a node, and a breaker is tripped instead. It reports immediate and after-30-s results. Critical is judged after the backups act; any immediate interruption is at least Partial. **Any new side effect in the engine must respect `S.dry`.**
- Inspector helpers, all read-only and tested: `now(id)` (one-sentence state; first match of fault > transfer > backup > battery > warning > dead > normal; `WARN` = 85% of rating), `feeds`, `eventsFor`, `hood` (memoized), `readings` (a bar only where the model has a limit), `hint` (from `alarmHints`: `[pattern, failureModes index]`).

### Diagnosis
- `record(id,kind,on)` appends to `S.rec` and is level-triggered. `diagnose(rec)` and `report(rec)` read only those records and the topology, never `S`, so the PLC alarms can supply them too.
- A new event kind needs a `K.events` name. A cause also needs `CAUSES` and `K.causes` text; an effect needs a rule in `explain()`.
- Record a cause before its effects within a tick. This is why transformers are simulated before cooling.

### Scene
Models are part lists (`MODELS`) merged per material, built from `rep`, `posts`, `skid`, `ladder`, `cabs`; `buildNode` adds the plinth and outlines. Water pipes are `pipe()` / `animateChw`. `paint()` recolours from `S` and must run after state changes.

### UI
- `refresh()` repaints everything. Controls that change state must call it, so the change shows while paused.
- Selection is `{kind:'node'|'edge', id}`; `select()` switches mode if the node is hidden and keeps a back history.
- `renderPanel()` is patched in place by `morph()` while selection and tab are unchanged, so always emit every top-level block. A changed `data-key` or `flash` class replaces a node to replay its animation; `data-row` keeps event rows' identity.
- The Role tab shows live information on the surface. Written text goes inside a `fold()` (closed until opened, remembered in `openFolds`).
- Preview mode swaps `impact().view` in through `asView()` only around drawing; panel text stays real.
- A new sidebar scenario needs a `.scen` button, its `onclick`, a row in the active-state table in `refresh()`, and an icon in the id → `ICO` map above the `bTourP` handler. The button name never changes; its small text says it is active and what the next click does.
- BMS mode (`bms`, `applyMode()`) hides power cables and breakers, shows the water side including `bmsonly` nodes (no modelled power), and swaps ring colours (`bmsCol`), diagram and legend.
- Camera: selecting uses `focusOn()`; other presets are top views (`topCam()`) oriented so power reads left → right, then down. Angle controls follow Blender (Z up).
- Accessibility: `setHtml()` writes live regions only on change, `announce()` speaks the Now sentence on a state change, `setInert()` blocks the page behind modals and the closed panel.
- Logic ticks accumulate `dt*S.speed`; rendering runs at the animation-frame rate.

### Design system (read `sim/docs/DESIGN.md` before touching UI)
- **No hardcoded hex** in `index.html` or `ui.css`. CSS uses `var(--token)`; Tailwind (CDN, inline config) maps names to the same variables; JS uses `getToken()` / `tokHex()`. Tokens that JS reads stay 6-digit hex.
- **Colour means state.** 3D bodies are matte slate; only rings, discs, cables, meters, breakers and flow dots use source or state tokens. Keep ambient plus one key light and no tone mapping, so token colours render true.
- **Every state = colour + icon + text** (`status()`, `.alarm-row sev-*`). For source-coloured text use `tcss(tag)` and the `-text` tokens.
- Reuse the component classes in `ui.css`. Confirm control actions with `await ask(...)`, never `confirm()`.
- `setTheme()` must re-colour Three.js, which caches colours: create token-coloured materials with `M('--token')`, not `M(tokHex(..))`, so they are registered in `REG`.
- Under 1024px the diagram is hidden, the sidebar is a ☰ overlay and the inspector is a bottom sheet. `REDUCED` motion freezes flow dots.
