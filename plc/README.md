# Demonstration PLC program

A Rockwell Logix project that behaves like a small data center control system. It gives the SCADA setup and the root-cause agent realistic alarms to work with.

**It is written in a production style but not approved for production. Never use it to control real equipment** without real input and output mapping, an engineering review, and factory and site acceptance tests.

**To see how it works**, open `out/walkthrough.html` in a browser. Pick a fault, then step through what each routine did and which rung did it.

## Build and check
```bash
node plc/src/build.mjs     # writes out/
node plc/src/check.mjs     # rebuilds out/ and runs every fault, about 4 minutes
```
The check tests names, types and rungs, then runs every fault in a small stand-in interpreter. It also writes the test sheet and the walkthrough page. **It is not a Logix compiler:** only Studio 5000 can prove the program.

Edit `src/`, never `out/`.

| File in `out/` | What it is |
|---|---|
| `roottrace_demo.L5X` | The full program |
| `roottrace_smoke.L5X` | A tiny program for testing import and connection |
| `walkthrough.html` | Step through the program's reaction to each fault |
| `faults.csv` | The 93 faults you can inject, and the alarm each one must raise |
| `alarms.csv` | The 233 alarms with component, class (cause or symptom) and priority |
| `tags.csv` | Tags with component and kind (input, output, command, value, device) |
| `test_sheet.csv` | Checklist for testing every fault by hand, with columns for your results |

| Source | What it is |
|---|---|
| `src/demo.mjs` | The program: tags, routines, alarms, faults and plant simulation |
| `src/air.mjs` | Building air side, one of each unit (see [Structure](#structure)) |
| `src/blocks.mjs` | Reusable blocks (Add-On Instructions) |
| `src/build.mjs`, `src/check.mjs` | Builder and check. The controller type and revision are at the top of `build.mjs`; they come from the test emulator |
| `src/interp.mjs` | Stand-in interpreter |
| `src/walkthrough.mjs`, `src/walkthrough.html` | Records every fault and writes the walkthrough page |

`test_results.csv` holds the last full fault test on the emulator. It covers 46 faults, from before the building air units and some later faults were added.

## Download it to the emulator
Studio 5000 downloads its own project file (`.ACD`), which it creates when you open the `.L5X`.

**Match the controller first.** Its type and major revision must match `CTRL` in `src/build.mjs`. In FactoryTalk Logix Echo, create an emulated 5580 controller with that major revision. Studio 5000 Logix Emulate does not run a 5580, so it needs a different controller type.

1. Copy the `.L5X` file from `out/` to a local Windows folder.
2. In Studio 5000, use **File > Open** and select it. Save it as an `.ACD` project.
3. While offline, use **Logic > Verify > Controller**. Note every error.
4. Use **Communications > Who Active**, select the emulated controller, then **Download**.
5. Go to Run mode. Wait 30 s: alarms are suppressed during start-up.

To connect Ignition, continue with [`../ignition/README.md`](../ignition/README.md).

## Test the faults
Work through `out/test_sheet.csv` from top to bottom.

1. In **Controller Tags > Monitor Tags**, set one `Sim_` tag from `out/faults.csv` to `1`.
2. If `needs_utility_loss` is `yes`, also set `Sim_UA_Loss` and `Sim_UB_Loss`. For a generator that stops while running, set these two first and wait 30 s.
3. Watch `FO_Code` (first cause; look it up in `out/alarms.csv`) and `SOE` (last 100 alarms with time).

| Try | Expect |
|---|---|
| `Sim_UA_Loss` and `Sim_UB_Loss` | Batteries carry the load, generators take over in about 15 s, and utility power returns 30 s after supply is back |
| `Sim_GENI_FailStart` with both utilities lost | Three crank attempts, then an alarm. That switchboard stays dead |
| `Sim_TXM_SWBM_Trip` | No transfer onto the tripped incomer. Storage discharges, then the hall overheats |
| `Sim_CHWP_Fail` | Pumps fail, chillers stop, storage discharges |
| `Sim_CH_Fail` | Chillers fail, primary pumps stop, storage discharges |
| `Sim_Overload` | Transformer heats and trips its feeder, and the generator takes over |

**Reset after each fault:**
1. Set the `Sim_` tags back to `0`, then set `Op_Reset` to `1` (it clears itself). A tripped transformer resets only once its winding has cooled.
2. Wait for recovery, then reset once more to clear the first cause.
3. **Wait until the generators have stopped**, about a minute after supply returns. No alarm shows this. A "does not start" or "stuck breaker" fault cannot appear while a generator is already running.

## Structure
One periodic task runs every 100 ms.

| Program | Language | Content |
|---|---|---|
| `P_Sim` | Structured Text | Plant simulation. Reads outputs and `Sim_` tags, writes inputs. A real site would replace it with input and output mapping. [`plant/`](../plant/README.md) can take over from it with realistic models |
| `P_Control` | Ladder | Control logic. Reads only inputs and operator commands |

`P_Control` routines: `Main` calls `Init`, `Signals`, `Breakers`, `Generators`, `Protection`, `Cooling`, `AirWater`, `AirRooftop`, `AirOutdoor`, `AirComputerRoom`, `Alarms`, `Events` and `Housekeeping`.

The building air side has six units: electrical room air handler, fan coil unit, rooftop unit, the VAV box it feeds, outdoor air unit and computer room air conditioner.

| Block (Add-On Instruction) | What it does |
|---|---|
| `A_Alarm` | On-delay, latch, acknowledge, suppression |
| `A_Analog` | 4-20 mA scaling, broken sensor detection, limits with deadband |
| `A_Breaker` | Interlock, closed and open feedback, trip, fail to close or open |
| `A_Motor` | Run proving, fail to start or run, restart delay |
| `A_Loop` | PI control with setpoint, direction (`Dir`), output limits and manual mode. Goes to full output when there is no measurement |
| `A_Generator` | Start delay, three crank attempts, warm-up, cooldown |
| `A_Transfer` | Open-transition changeover with step time limits and lockout |
| `A_Watchdog` | Communication loss from a stopped heartbeat |

The coil valve loop holds the data hall temperature. The secondary pump speed loop holds the loop pressure. The air units use loops for fans, valves and dampers.

| Tag prefix | Meaning |
|---|---|
| `I_`, `O_` | Input, output |
| `Op_` | Operator command |
| `BKR_`, `MTR_`, `GEN_`, `ATS_`, `AI_`, `WD_`, `LOOP_` | Device block |
| `AL_` | Alarm |
| `Sim_`, `P_` | Fault injection, plant simulation |

**Operator commands:** `Op_Ack`, `Op_Reset`, `Op_Gen_Auto`, `Op_Bypass_Close`, `Op_GEN*_ManualStart`, `Op_GEN*_Inhibit`. Each control loop also has a manual mode (`Op_…Manual`) and a manual output in percent (`Op_…Set`), for example `Op_HALL_ValveManual` and `Op_HALL_ValveSet`.

### Timings
Block settings are written once after a download, then kept. Change them online in the device tag. Some are **shorter than on a real site** so that tests finish quickly.

| Setting | Value |
|---|---|
| Supply loss confirmed | 1 s |
| Supply stable before return | 30 s |
| Generator start delay, crank, rest, warm-up, cooldown | 3, 5, 5, 5, 30 s (3 attempts) |
| Breaker travel limit | 1 s |
| Changeover step limit | 5 s |
| Generator wait limit | 60 s |
| Motor run proof | 5 s |
| Motor restart delay | 10 s (chillers 60 s) |
| Communication loss | 3 s |

## For Ignition and the agent
- Leave the `Sim_` and `P_` tags out of Ignition. They are the answers.
- Alarm on each `AL_….Active` bit, with its class and priority from `out/alarms.csv`.
- `SOE[n].Time` and `FO_Time` are the controller clock in microseconds. Set the controller clock before testing.

## Simplified compared with a real site
- About half of the simulator's components are modelled: those the fault cases need. The main switchgear tie and building loads are left out.
- The water loop is one pressure value. There are no expansion tank or air separator faults, and the buffer tank and air separator have no signals.
- There are no real input and output modules, redundancy, safety controller or operator security. Only the control loops have a manual mode.
- If communication is lost, signals freeze and the logic keeps using the last values.
- Loads, drain rates and heating are round demonstration values.
