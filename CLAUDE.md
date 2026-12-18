# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Rules that override everything else

- **No client details.** Nothing in the repository may identify the client: no names, floor plans, room or system tags, equipment brands or model numbers, exact schedule figures or references to their documents. No specific ratings (voltages are only High / Medium / Low / DC; sizes and loads are round demonstration values) and no project-specific terms (say battery UPS, main switchboard, main switchgear, building services). Client files never go in the repository; `confidentials/` stays git-ignored.
- **`plc/`, `plant/` and `ignition/` exception.** That demonstration PLC project, its plant models (`plant/`) and the local test setup (`ignition/`) name the PLC and SCADA products and an emulator controller type, because their files need them. These must never come from client documents, with one exception: the building air side (`plc/src/air.mjs`) may have the same kinds of sensors, outputs and control loops as real units of its type. Its logic, names and numbers are written from scratch; client tag names, brands, setpoints, schedules and room names stay out. `node plc/src/build.mjs` writes `plc/out/`; `node plc/src/check.mjs` rebuilds and checks them, and also writes `plc/out/test_sheet.csv` (hand test checklist) and `plc/out/walkthrough.html` (step-through page, from `plc/src/walkthrough.mjs`). The check rejects BOOL operands in compare, math or move instructions, which Studio 5000 refuses. `node ignition/build.mjs` writes and checks `ignition/gateway/` (gateway setup, tags, operator screens). Every screen style class lives in `ignition/styles/styles.css` (the project stylesheet) and every colour in `ignition/styles/theme.mjs`; views set `classes` only, never inline style. `node ignition/report.mjs` runs the diagnosis rules of `sim/data/engine.js` on the stored alarms; its `--check` must print `ok` after changing those rules or the PLC alarms. The compose service `report` runs it with `--watch` to fill the table behind the Report screen. `ignition/deploy.mjs` pushes the project to a gateway over the REST API (token `deploy`, from `IGNITION_API_KEY` in `.env`; refuses non-local gateways without `--remote`), and `ignition/drift.mjs` (read only) compares the project files and the config resources the API can read (tag provider, database, alarm journal, historian, security properties, theme) with the repo; tags and the controller device have no read endpoint, so `setup.sh` stays their only path. `ignition/mcp.mjs` is the MCP server an AI agent investigates with (registered in `.mcp.json`, used by the `analyse-incident` skill); its `--check` must print `ok`, and its tools must never show `Sim_` or `P_` tags, the plant simulation or the fault list. Its tools are read-only except `propose_fix`, which only stores a row in `rca_fixes`. Fixes (`ignition/fixes.mjs`) are the only controller writes: operator commands an agent may propose, which a person approves on the Report screen within 5 minutes with their user name, password and the approver role, from any signed-in session (every page needs a signed-in user; the tag provider refuses every tag write from a session, so the gateway message handler `approveFix`, generated from `HANDLER` in `ignition/screens.mjs`, is the only thing that writes a tag, after it checks the password and role itself; a new write goes through that handler, never a screen or session script; viewers and approvers are accounts with no role, made by hand on the gateway; the project's identity provider is in `ignition/project-props/`, saved from the Designer); the gateway then writes the tag and `report.mjs --watch` records whether the expected alarm cleared, never retrying. The agent itself never connects to the controller, and its database login `agent` (created by `report.mjs --watch`) can only read and add a proposal. Critical incidents (a priority 1 cause alarm) are sent by `report.mjs --watch` through `ignition/github.mjs` as a GitHub `repository_dispatch` event; `.github/workflows/critical-incident.yml` opens the issue (off unless `GITHUB_ISSUES=on`; `node ignition/github.mjs --check` must print `ok`). The `RULES` table in `report.mjs` maps each PLC alarm to a simulator component and event kind (changeovers, generator starts and the coil valve fully open come from tag history, in `STATES`; the open valve is recorded only while the hall temperature alarm is on); two data-link alarms must not share a component. Controller address and slot live only in `ignition/.env` (private). Edit the sources, not these outputs.
- **`plant/` models.** `plant/plant.py --check` must print `ok` after editing it or `plant/Cooling.mo`; rebuild the model with `plant/build.sh` first. It handles every `Sim_` tag in `plc/out/faults.csv` like `P_Sim` in `plc/src/demo.mjs` (its air side: `plant` in `plc/src/air.mjs`): keep the two in step.
- **One of each component, not real counts.** The user wants to see how each is used, why, and how power and water flow between them. Don't add repeated equipment back.

## What this is

Datacenter Simulator: a browser-based data-center power monitoring (EPMS) and building management (BMS) simulator with a 3D scene, flow diagrams and a component inspector. One page, no build, no dependencies to install. The repository is public on GitHub, so the client rule above applies to every commit.

| Folder | Content |
|---|---|
| `sim/` | The browser simulator. Paths in the simulator sections below are relative to it |
| `plc/` | Demonstration PLC program: sources in `src/`, generated files in `out/` (see `plc/README.md`) |
| `plant/` | Realistic plant models that play the field equipment for the PLC (see `plant/README.md`) |
| `ignition/` | Local test setup: SCADA gateway with operator screens, and database, for the emulated controller (see `ignition/README.md`) |

`docs/plan.md` is the roadmap towards the root-cause agent. `.github/workflows/checks.yml` runs the offline checks on each push and fails if rebuilt files differ from the committed ones.

## Commands

- Run: open `sim/index.html` in a browser, straight from disk (internet needed for the CDN scripts).
- Check: `node sim/tests/check-sim.mjs` must print `ok`. Run it after editing `sim/data/`. It is one sequential script of assertions that share state, so there is no single-test option; it stops at the first failure.
- UI changes: follow the browser steps in `sim/docs/TEST-CHECKLIST.md`.

## Architecture

- `index.html`: markup plus one `<script type="module">` holding sections 3–5 (below). It also holds the source colours (`COL`, `css`, `tcss`).
- `data/engine.js`: sections 1–2, the topology and the simulation engine. A classic script, so the page still opens from disk. `ignition/report.mjs` and `ignition/mcp.mjs` load it too.
- `data/componentKnowledge.js`: all inspector text, keyed by `sub||type` with per-id `instances` overrides and a `generic` fallback. A classic script setting `globalThis.KNOWLEDGE`, so the page still opens from disk (no TS or ES modules). Checked writing rules: 20 words per sentence at most, spell out acronyms before use.
- `styles/` (`tokens.css`, `ui.css`) and `docs/` (`DESIGN.md`, `design-system.html` live style guide): the design system.

### The engine must load without a page

`tests/check-sim.mjs`, `report.mjs` and `mcp.mjs` evaluate `data/engine.js` in Node, with only `toast`, `refresh` and `globalThis.KNOWLEDGE` supplied. So it must not touch the DOM or Three.js when it loads or when a tested function runs. A new function to be tested must be added to the `return{...}` list in the check.

### 1. Topology

`TOPOLOGY` is the only place components and positions live: `nd(id,type,sub,name,x,z,o)`, `ed(from,to,o)`; the comment above it lists the options. An edge has a breaker unless it is a `tap`. `WATER` lists who sends water to whom; `TOUR.power` / `TOUR.water` are the guided walks.

Adding a component touches: `nd` + `ed`, a knowledge entry for its `sub`, a model in `MODELS`, a `TOUR` stop, and `PB` / `WB` if it belongs in a flow diagram. The knowledge `note` field says what the source drawings don't confirm.

The engine also names some ids directly (`UA`, `UB`, `HALL`, `CH`, `CHWP`, `CHM`, `SECP`, `BOUTIN`, `BYPASS`, `MECHIN`, `CHFEED`), and each generator is assumed to feed one switchboard that has one other feeder (`BLOCK`).

### 2. Simulation

- `S` is the single state object the UI reads. `solve()` floods from sources in priority order utility → running generators → batteries (main battery first), producing `S.tag`, `S.ed`, `S.demand`, `S.m`.
- `simulate()` is the 1 s tick: generator start and changeover, cooling water (`S.cwA`, constants `CW`), hall temperature, batteries, transformer temperature (the only automatic trip; there is no overcurrent trip).
- Equipment faults: `S.fault[id]`, toggled by `scenFault(id)`. The component's type sets the effect (generator fails to start, breaker stuck, machine stopped, transformer sensor blind, `CHM` data link lost). `faultOf(id)` is what the screen shows. While the data link is lost, `alarm()` freezes the kinds in `COOLING`, but the screen still shows true values.
- `DataProvider.update` is the swap point for a real feed.
- Incident report: `record(id,kind,on)` appends to `S.rec`, level-triggered. `diagnose(rec)` and `report(rec)` read only those records and the topology, never `S`, so a real feed can supply them. A new event kind needs a `K.events` name and, if it is a cause, `CAUSES` plus `K.causes` text; an effect needs a rule in `explain()`. Record a cause before its effects within a tick (this is why transformers are simulated before cooling).
- Each node has one source tag and non-tree edges render as dead (e.g. the main switchgear tie).
- Read-only helpers for the inspector, all tested: `now(id)` (one-sentence state; first match of fault > transfer > backup > battery > warning > dead > normal; `WARN` = 85% of rating), `feeds`, `eventsFor` (includes the component's breakers), `hood` (memoized mini-map layout), `readings` (most relevant group first; a bar only where the model has a limit), `hint` (likely cause, from `alarmHints` as `[pattern, failureModes index]`).
- `impact(id)` ("If it is lost") is a dry run: `dryRun()` runs `solve()` / `simulate()` on a clone of `S`, with `S.gone` removing a node (a breaker is tripped instead). It reports immediate and after-30-s results; severity is Critical based on the after-backups result, and any immediate interruption is at least Partial. **Any new side effect in the engine must respect `S.dry`.**
- Controls that change state call `refresh()` so the change shows while paused.

### 3. Scene

Models are part lists (`MODELS`) merged per material, built from the helpers `rep`, `posts`, `skid`, `ladder`, `cabs`; `buildNode` adds the plinth and outlines. BMS water pipes are `pipe()` / `animateChw`. `paint()` recolours from `S` and must run after state changes.

### 4. UI

- `refresh()` repaints everything. Selection is `{kind:'node'|'edge', id}`; `select()` switches mode if the node is hidden and keeps a back history.
- `renderPanel()` is patched in place by `morph()` while selection and tab are unchanged, so keep every top-level block emitted. A changed `data-key` or `flash` class replaces a node to replay its animation; `data-row` keeps event rows' identity.
- The Role tab shows live information on the surface; written text goes inside a `fold()` section (closed until opened, remembered in `openFolds`).
- Preview mode swaps `impact().view` in through `asView()` only around drawing; panel text stays real.
- Accessibility: `setHtml()` writes live regions only on change, `announce()` speaks the Now sentence on state change, `setInert()` blocks the page behind modals and the closed panel.
- A new sidebar scenario needs: a `.scen` button, its `onclick`, a row in the active-state table in `refresh()`, and an icon in the id → `ICO` map above the `bTourP` handler. The button name never changes; its small text says it is active and what the next click does.
- BMS mode (`bms` flag, `applyMode()`) hides power cables and breakers, shows the water side including `bmsonly` nodes (no modelled power), and swaps ring colours (`bmsCol`), diagram and legend.
- Camera: selecting uses `focusOn()` (iso view in the free area); other presets are top views (`topCam()`) oriented so power reads left → right, then down. Angle controls follow Blender (gizmo labels with Z up).

### 5. Loop

Logic ticks accumulate `dt*S.speed`; rendering runs at the animation-frame rate.

## Design system (read `sim/docs/DESIGN.md` before touching UI)

- **No hardcoded hex** in `index.html` or `ui.css`. CSS uses `var(--token)`; Tailwind (CDN, `preflight:false`, inline `tailwind.config`) maps names to the same variables; JS uses `getToken()` / `tokHex()`. Tokens that JS reads stay 6-digit hex.
- **Colour means state.** 3D bodies are matte slate; only rings, discs, cables, meters, breakers and flow dots use source or state tokens. Lighting stays ambient + one key light with no tone mapping, so token colours render true.
- **Every state = colour + icon + text** (`status()`, `.alarm-row sev-*`). For source-coloured text use `tcss(tag)` and the `-text` token variants.
- Reuse the component classes in `ui.css`. Confirm control actions with `await ask(...)`, never `confirm()`.
- Themes: `setTheme()` must re-colour Three.js, which caches colours. Create token-coloured materials with `M('--token')`, not `M(tokHex(..))`, so they are registered in `REG`.
- Under 1024px the diagram is hidden, the sidebar is a ☰ overlay and the inspector (`#panel.open`) is a bottom sheet. `REDUCED` motion freezes flow dots.
