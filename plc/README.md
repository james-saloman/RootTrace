# Demonstration PLC program

A Rockwell Logix project that behaves like a small data-center control system, to feed a test system.

**To see how it works**, open `out/walkthrough.html` in a browser. Pick a fault, then step through what each routine did and which rung did it.

**It is built in a production style. It is not approved for production. Never use it to control real equipment** without real input and output mapping, an engineering review, and factory and site acceptance tests.

| Folder or file | What it is |
|---|---|
| `out/roottrace_demo.L5X` | The full program |
| `out/roottrace_smoke.L5X` | A tiny program for testing import and connection |
| `out/walkthrough.html` | Visual page: step through the program's reaction to each fault |
| `out/tags.csv` | Tags with component and kind (input, output, command, value, device) |
| `out/alarms.csv` | Alarm codes with component, class (cause or symptom) and priority |
| `out/faults.csv` | Faults you can inject, and the alarm each one must raise |
| `out/test_sheet.csv` | Checklist for testing every fault by hand, with columns for your results |
| `test_results.csv` | Results of the last full fault test on the emulator |
| `src/blocks.mjs`, `src/demo.mjs` | Source: reusable blocks, and the program |
| `src/build.mjs`, `src/check.mjs` | Builder and check |
| `src/air.mjs` | Building air side, one of each: electrical room air handler, fan coil unit, rooftop unit with its VAV box, outdoor air unit, computer room air conditioner |
| `src/interp.mjs` | Stand-in interpreter used by the check and the walkthrough |
| `src/walkthrough.mjs`, `src/walkthrough.html` | Records every fault and writes the visual page |

The local SCADA and database test setup is in [`../ignition/`](../ignition/README.md).

- `node plc/src/build.mjs` writes `out/`. Edit the sources, not the output.
- `node plc/src/check.mjs` (about 4 min) checks names and syntax, then runs every fault in a small stand-in interpreter and rewrites the walkthrough page. **It is not a Logix compiler.** Only Studio 5000 can prove the program.
- Controller type and revision are at the top of `src/build.mjs`. They come from the test emulator, not from any client document.

## Download it from Studio 5000
Studio 5000 downloads its own project file (`.ACD`), which only Studio 5000 can create. Opening the `.L5X` creates one.

**Match the target first.** The controller type and major revision must match the emulator or controller.

| Target | What to do |
|---|---|
| FactoryTalk Logix Echo | Create an emulated 5580 controller with the same major revision as `CTRL` in `src/build.mjs` |
| Studio 5000 Logix Emulate | It does not run a 5580 type: the controller type must be changed |

1. Copy the `.L5X` file from `out/` to a local Windows folder.
2. In Studio 5000, use **File > Open** and select it. Save it as an `.ACD` project.
3. While offline, use **Logic > Verify > Controller**. Note every error.
4. Use **Communications > Who Active**, select the emulated controller, then **Download**.
5. Go to Run mode. Wait 30 s: alarms are suppressed during start-up.

## Structure
One periodic task, 100 ms.

| Program | Language | Content |
|---|---|---|
| `P_Sim` | Structured Text | Plant simulation. Reads outputs and `Sim_` tags, writes inputs. Replace with real input and output mapping |
| `P_Control` | Ladder | Control logic. Reads only inputs and operator commands |

`P_Control` routines: `Init`, `Signals`, `Breakers`, `Generators`, `Protection`, `Cooling`, `AirWater`, `AirRooftop`, `AirOutdoor`, `AirComputerRoom`, `Alarms`, `Events`, `Housekeeping`.

| Block (Add-On Instruction) | What it does |
|---|---|
| `A_Alarm` | On-delay, latch, acknowledge, suppression |
| `A_Analog` | 4-20 mA scaling, broken sensor detection, limits with deadband |
| `A_Breaker` | Interlock, closed and open feedback, trip, fail to close or open |
| `A_Motor` | Run proving, fail to start or run, restart delay |
| `A_Loop` | PI control with setpoint, direction (`Dir`), output limits and full output when there is no measurement. The coil valve holds the hall temperature, the pump speed holds the loop pressure, and the air units use it for fans, valves and dampers. Every loop has a manual mode |
| `A_Generator` | Start delay, three crank attempts, warm-up, cooldown |
| `A_Transfer` | Open-transition changeover with step time limits and lockout |
| `A_Watchdog` | Communication loss from a stopped heartbeat |

Tag prefixes: `I_` input, `O_` output, `Op_` operator command, `BKR_` `MTR_` `GEN_` `ATS_` `AI_` `WD_` device, `AL_` alarm, `Sim_` fault injection.

## Timings
Block settings are written once after a download, then kept. Change them online in the device tag. Some are **shorter than on a real site** so tests finish quickly.

| Setting | Value |
|---|---|
| Supply loss confirmed / stable before return | 1 s / 30 s |
| Generator start delay, crank, rest, warm-up, cooldown | 3, 5, 5, 5, 30 s (3 attempts) |
| Breaker travel limit / changeover step limit / generator wait limit | 1, 5, 60 s |
| Motor run proof / restart delay (chillers) | 5 s / 10 s (60 s) |
| Communication loss | 3 s |

## Test the faults
Work through `out/test_sheet.csv` from top to bottom. The check writes it after trying each row in the stand-in interpreter.

1. Set one `Sim_` tag from `out/faults.csv` to `1` in **Controller Tags > Monitor Tags**.
2. If `needs_utility_loss` is `yes`, also set `Sim_UA_Loss` and `Sim_UB_Loss`. For a generator that stops while running, set these first and wait 30 s.
3. Watch `FO_Code` (first cause, look it up in `out/alarms.csv`) and `SOE` (last 100 alarms with time).

| Try | Expect |
|---|---|
| `Sim_UA_Loss` and `Sim_UB_Loss` | Battery bridges, generators take over in about 15 s, return 30 s after supply is back |
| `Sim_GENI_FailStart` with both utilities lost | Three crank attempts, then alarm. That switchboard stays dead |
| `Sim_TXM_SWBM_Trip` | No transfer onto the tripped incomer. Storage discharges, then the hall overheats |
| `Sim_CHWP_Fail` | Pumps fail, chillers stop, storage discharges |
| `Sim_CH_Fail` | Chillers fail, primary pumps stop, storage discharges |
| `Sim_Overload` | Transformer heats, trips its feeder, generator takes over |

**Reset:** set the `Sim_` tags back to `0`, then set `Op_Reset` to `1` (it clears itself). A tripped transformer resets only once its winding has cooled. Wait for recovery, then reset once more to clear the first-out. **Before the next fault, wait until the generators have stopped** (about a minute after the supply returns). No alarm shows this, and a "does not start" or "stuck breaker" fault cannot appear while a generator is already running.

**Operator commands:** `Op_Ack`, `Op_Reset`, `Op_Gen_Auto`, `Op_Bypass_Close`, `Op_GEN*_ManualStart`, `Op_GEN*_Inhibit`.

## For Ignition and the agent
- Leave the `Sim_` and `P_` tags out of Ignition. They are the answers.
- Use `out/alarms.csv`: alarm on each `AL_..Active` bit, with its class and priority.
- `SOE[n].Time` and `FO_Time` are the controller clock in microseconds. Set the controller clock before testing.

## Simplified compared with a real site
- About a third of the simulator's components are modelled: those the fault cases need. The main switchgear tie and building loads are left out. The water loop is one pressure value: no expansion tank or air separator faults, and the buffer tank and air separator have no signals.
- No real input and output modules, redundancy, safety controller, operator security or hand/auto mode per device.
- If communication is lost, signals freeze and the logic keeps using the last values.
- Loads, drain rates and heating are round demonstration values.
