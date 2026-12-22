# Future plan

## Goal
An AI agent that watches a data-center site, proven on simulated data. When something happens, it tells site engineers:

1. What happened, and in what order.
2. The root cause, and the evidence for it.
3. Which part to inspect.
4. How to fix it.
5. How to stop it happening again.

It also explains the event in simple words for non-technical people.

## Rules for every phase
- **Read only.** The agent never writes to a controller or operates equipment. It may propose a fix that a person approves (phase 7).
- **No cheating.** The agent never reads the injected fault tags (`Sim_`) or plant simulation tags (`P_`).
- **Honest answers.** If the evidence is not enough, it says "cause not identified".
- **Simulated data only.** Real site data will not be available (decided 2026-12-11). The emulator, plant models and scoring sets stand in for a site.
- **Private data stays private.** Real project files never go in the repository.
- **A person decides.** The agent advises. Engineers confirm and act.

## Where we are

| Part | Status |
|---|---|
| Simulator (power and cooling) | Working, self-check passes |
| Small PLC test program | Verified in the engineering tool with 0 errors |
| Full PLC program | 93 faults, all passing offline. The last full emulator run (2026-12-07) covered 46 (`plc/test_results.csv`). No emulator run of the building air units (2026-12-18) is recorded yet |
| Emulator connection | Working: program downloaded and running |
| Incident report | Works for the simulator, and on the SCADA Report screen from the emulator's stored alarms. Cause text awaits engineer review |
| SCADA connection | Connected to the emulator: tags, history and screens work. 46 of the 93 faults tested one at a time: each alarm stored and each report naming its cause |
| Plant models | Realistic cooling, power and transformer models replace the PLC's simple one: tested on the emulator |
| Site data | Simulated only: real site data will not be available (2026-12-11). The emulator with the plant models is the site |
| AI agent | A skill (`/analyse-incident`) investigates a stored incident read-only. On the scoring set it found every cause, with no wrong ones (see below). Personal subscription, which is enough for simulated data |

## Next steps

Real site data will not be available, so the simulation is made as close to a real site as we can.

| Step | Status |
|---|---|
| Realistic plant models | Done |
| Room cooling and humidity | Done |
| Water circuit: loop pressure, make-up water, water treatment | Done, tested on the emulator |
| Speed control loop: secondary pump speed holds the data hall temperature | Done, tested on the emulator. Replaced by the valve and pressure control below |
| Scoring set: 6 hard incidents, rules and skill scored | Done (see below) |
| AI experiment: a skill that investigates a stored incident | Done |
| Fixes found by the scoring set: 4 rule gaps, a third data hall sensor | Done, tested on the emulator |
| MCP server: read-only tools for an AI agent | Done (`ignition/mcp.mjs`); the skill uses it, scoring set rerun through it |
| Rules' "followed" list grouped under each cause | Done |
| Scoring set 2: 6 harder incidents, faults clearing one at a time | Done (see below) |
| Skill: close timing is a question, not a link (a causal link needs a path and a mechanism) | Done: reruns of set 2 cases 3 and 5 keep the two causes separate |
| Slow fault: data hall air filters clog over 20 minutes | Done, tested on the emulator: pumps reach 100% with no alarm, then the hall alarm |
| Scoring set 3: slow fault, silent pump, uneven timings, each run twice | Done (see below) |
| Filter pressure drop reading and alarm | Done, tested on the emulator |
| Valve and pressure control: the coil valve holds the hall temperature, pump speed holds the loop pressure | Done, tested on the emulator with clogging filters |
| Building air side: six units with their own sensors, loops and faults, and an Air screen | Built, offline checks pass. Not yet recorded on the emulator |
| GitHub issue for each critical incident, with the agent's analysis | Built, off by default |

In this order:
1. Fixes from set 3:
   - Done: skill: when no stored value separates two explanations (air side or water side), list both and keep confidence low.
   - Done: skill: date a hidden fault from the trend before the first alarm, and say that an idle machine proves nothing about its health.
   - Done: rules: the pumps at full speed are named with the time they reached it, even when that is before the report's window.
   - Done: filter pressure drop `HALL_FilterDp` stored, with a "filters need changing" alarm; tested live 2026-12-11.
   - Done: retest of both filter incidents (2026-12-11): the skill named air and water side both times. It dated the fault 1 to 3 min late (07:30 to 07:33 for 07:29, 08:29 for 08:26), from where the rise became clear. The skill now takes the turning point. The 08:45 run was not in a fresh session.
2. Done: valve and pressure control. Tested on the emulator. Next: a scoring rerun of the filter case, where the valve position now separates air side from water side.

The AI model and agent:
- Claude, on a personal Pro subscription. It shares its usage limits with other work, so turn model training off.
- Only simulated data goes to it.
- No agent framework is chosen. Hermes Agent was suggested but is not decided: it can run commands and writes its own skills, which would need locking down.

The MCP server:
- Tools: list incidents, read one incident's events, read a trend, what feeds a component, equipment notes, the control logic behind an alarm.
- Read only: a database login that can only read, and no connection to the controller.
- The agent must never see the answers: no `Sim_` or `P_` tags, no plant simulation logic and no fault list.

Still worth asking for: an engineer's review of the cause text and of the demonstration limits and rates.

## Scoring set results

Six hard incidents were run on the emulator with the plant models, each with its correct causes written down beforehand. The answers are kept outside the repository, so the agent cannot read them. Each incident was then analysed by the skill in a fresh session, and compared with the fixed rules.

| # | Incident | Skill | Fixed rules (before the fixes) |
|---|---|---|---|
| 1 | Two unrelated faults at once (coolant unit, transformer sensor) | Both, kept separate | Both, kept separate |
| 2 | Leak, then the make-up pump fails | Both, full chain, pump stop seen as protection | Both; 2 recovery events not explained |
| 3 | Chiller fails during a cooling data link loss | Both; pump speed alarm seen as a link effect | Both, plus a false cause: blamed the pump drive |
| 4 | Hall sensor reads high, then the pump drive sticks | Both; found the hot alarms were false | Both |
| 5 | Pump drive sticks during a utility loss | All 3; hot hall tied to the drive | All 3, but the hot hall was not tied to the drive |
| 6 | Generator fails to start during a utility loss | All 3 | All 3 |

| | Causes found | False causes | Effects on a wrong or unclear cause | Events not explained |
|---|---|---|---|---|
| Skill | 14 of 14 | 0 | 0 | 0 |
| Fixed rules | 14 of 14 | 1 | 1 | 2 |

What it led to:
- Four rule gaps fixed; the rules now give the right answer on all six.
- The PLC controlled on the higher of two hall sensors, so one sensor reading high ran the pumps flat out and raised false hot alarms. A third sensor now outvotes it (tested on the emulator).
- The skill saw part of the fault definitions once, through a search of the PLC source. It now reads only the control routines.
- Two of the written answers were wrong and one incomplete; the skill's evidence corrected them.

Run 2, through the MCP (Model Context Protocol) server: again 14 of 14 causes and no false ones. It never saw the answers and needed no permission prompts. Two wrong readings, both caused by the tools and both fixed: stored values had no meanings, so a renamed temperature was misread, and thinning dropped a step that then held for minutes. Lessons: describe every value; never thin away a held value; restart the session after changing the server (`/clear` keeps it running); the tools show only the current PLC program, so an older incident can be read against newer logic. The agent also noticed two test artefacts: the step when the plant models take over, and faults all clearing at once. The next scoring set should avoid both.

Limits: six incidents, each analysed once per run. The faults were chosen by someone who knew the design. The skill always stopped before its last step, the comparison with the rules, to ask permission, so that comparison was done by hand. This is evidence that the approach works, not proof.

Set 2: six harder incidents, with faults clearing one at a time and utilities returning apart. Through the MCP server, with the grouped rules.

| # | Incident | Skill | Fixed rules |
|---|---|---|---|
| 1 | Hall sensor breaks, then the room air handler stops | Both, kept separate; saw control ignore the broken sensor | Both |
| 2 | Cooling generator runs but its breaker will not close, in a utility loss | All 3; generator shown healthy. Missed that cooling stayed dead after power returned (failed transfer locks out until reset) | All 3 |
| 3 | Primary pumps stop during a cooling data link loss | Both; dated the hidden pump stop from the storage trend to within seconds, but leaned to the link causing it | Both, kept separate |
| 4 | Two unrelated cooling faults overlap | Both, kept separate | Both |
| 5 | Load surge, then the battery UPS output trips | Both, but leaned to the surge causing the trip (exactly 60 s later) | Both, kept separate |
| 6 | Services generator stops while running, in a utility loss | All 3; two misreadings, corrected from the grouped rules | All 3 |

| | Causes found | Kept separate | False causes | Wrong readings |
|---|---|---|---|---|
| Skill | 15 of 15 | 4 of 6 | 0 | 2, corrected by the comparison |
| Fixed rules | 15 of 15 | 6 of 6 | 0 | 0 |

What it showed:
- The skill's weakness is linking faults by timing; the rules keep them apart. Its strength is timing: it can date a fault the alarms hid, which the rules cannot.
- The grouped "followed" list worked: the skill corrected its own chain from it.
- The gateway trial expired during one incident and nothing was stored for 10 minutes; the skill read the gap as "no change". The MCP tools now report any stretch with nothing stored.
- Test artefacts: the test runner reset everything once at the end of each case, and a round 60 s gap looked like a protection delay.

Set 3: three cases, each run twice, so 6 analyses. The runner resets latched alarms 23 s after each fault clears, as an operator would.

| Case | Skill, run 1 | Skill, run 2 | Fixed rules |
|---|---|---|---|
| Hall air filters clog over 20 min; the first alarm comes 19 min after the fault | Missed: blamed the water side, at medium confidence | Missed the part: placed it "after storage" (true), but named water-side parts, with low confidence | Cause not identified |
| Make-up pump fails while idle, then a leak 3 min later | Both, kept separate | Both, kept separate; advised a periodic test run | Both |
| Three unrelated faults at 0, 41 and 298 s | All 3, kept separate; missed the operator reset | All 3, kept separate; inferred the reset | All 3 |

| | Causes found | Kept separate | False causes |
|---|---|---|---|
| Skill | 10 of 12 | 4 of 4 | 0 (the filters runs named a wrong side, not a false fault) |
| Fixed rules | 10 of 12 | 4 of 4 | 0 |

What it showed:
- The timing rule from set 2 holds: two faults 41 s apart were not linked, in either run. Each link was checked for a path.
- A hidden air-side fault is out of reach: nothing stored can tell it from the water side, and the skill never raised the air side.
- The skill still does not date a hidden fault from the trend before the first alarm. It never said that the make-up pump may have failed while idle.
- No case needed a fix, and none was proposed. The fix proposals (phase 7) are still untested.

## Phases

| Phase | What | Needs first |
|---|---|---|
| 1 | Prove the PLC program on the emulator | Fault test results |
| 2 | Incident report using fixed rules | Nothing: can start now |
| 3 | Connect the SCADA platform | Phase 1 |
| 4 | Simulated site data | Phase 3 |
| 5 | Add the AI agent | Phase 2 |
| 6 | Soak trial on the test setup | Phases 3 to 5 |
| 7 | Fixes proposed by the agent, approved by a person | Phase 5 |

### Phase 1: prove the PLC program
- [x] Verify the full program in the engineering tool and fix all errors.
- [x] Fix the emulator connection, download and run.
- [x] Test every fault in `plc/out/test_sheet.csv` and record the results in `plc/test_results.csv`.

**Done when:** every fault raises its expected alarm on the emulator.

### Phase 2: incident report in the simulator
- [x] Turn events into one common record: time, component, kind. Any data source can then feed it.
- [x] Write the diagnosis rules: first cause, separate causes, effects, timeline.
- [x] Write cause, fix and prevention text for each cause.
- [x] Add a report button and a report window, with a plain-language summary.
- [x] Add the faults that only the PLC has: generator start failure, stuck breaker, pump or chiller failure, bad sensor, communication loss.

**Done when:** the self-check shows the correct cause for every scenario, including two faults at once.

### Phase 3: SCADA connection
- [x] Start the local test setup and complete one full cycle: emulator, SCADA, database.
- [x] Connect the SCADA platform to the emulator.
- [x] Prove the alarms and history that `ignition/build.mjs` generates. History records; see the stored trend item below.
- [x] Order events by one clock: the gateway stamps alarms and history (`ignition/README.md`, "Clocks").
- [x] Record changeovers as events (read from tag history), so effects of changing to and from the generator are explained.
- [x] Give the six unused alarms (changeover failed, breakers closed together) a meaning in the rules.
- [x] Fix the stored trend that keeps an old value after a single change: history now stores every change.
- [x] Send alarm records to the diagnosis rules (`node ignition/report.mjs`).
- [x] Show the reports on a SCADA screen with no manual steps (`report` service and Report screen).
- [x] Report screen: links from each event to its equipment, and engineers' feedback (`ignition/docs/DESIGN.md` 8).

**Done when:** a fault on the emulator produces a correct report with no manual steps.

### Phase 4: simulated site data
Real site data will not be available (decided 2026-12-11). The plant models play the site instead.
- [x] Realistic plant models drive the emulator in place of the PLC's own model.
- [x] Map tags to components and connections: what feeds what.
- [x] Scoring sets with known answers stand in for past incidents.

**Done when:** the rules and the agent name the right cause on every scoring set.

### Phase 5: AI agent
- [x] AI access: personal subscription, simulated data only.
- [x] Give the agent read-only tools: alarms, history, connections, PLC logic, equipment notes.
- [x] The AI investigates the facts itself, then compares with the rules from phase 2.
- [ ] Every claim in a report points to evidence.
- [ ] Score it on all injected faults and on the scoring sets. Started: the scoring sets above.

**Done when:** it scores better than the rules alone, with no invented evidence.

### Phase 6: soak trial on the test setup
- [ ] Run the emulator and plant models for days, with faults injected at random times by a script the agent cannot see.
- [ ] Each report is scored right or wrong against the script's log.
- [ ] Decide who gets reports, how fast, and through which channel.

**Done when:** the reports stay right over the whole run, with no invented evidence.

### Phase 7: approved fixes
The agent stays read-only. It may only propose a fix; a person approves each one. Test on the emulator first.
- [x] The agent proposes a fix as a report: the named cause, the exact write (tag and value), the expected result, and how to undo it.
- [x] Fixes come from a short allowed list (for example `Op_Reset` after the cause has cleared). Anything else is refused.
- [x] A person approves each fix on the SCADA screen. No approval, no write. Approval covers one fix and expires after a few minutes.
- [x] A separate write tool applies only an approved fix. The read-only tools in phase 5 stay unchanged.
- [x] Log every proposal, approval, write and result.
- [x] After the write, check that the alarm cleared. If not, report it and do not retry.
- [x] Never propose a fix while the cause is still active, or when the report's confidence is low.

**Done when:** on the emulator, every approved fix clears its alarm, every refused or unapproved fix writes nothing, and the log shows each step.

Built on 2026-12-10 (`ignition/fixes.mjs`, `propose_fix` in `mcp.mjs`, the Report screen panel, the check in `report.mjs --watch`). Passed live on the emulator on 2026-12-11. Passed again on 2026-12-14 on the preview, with the approver sign-in and the role needed for tag writes: refused without Log in, written and cleared after it.

## Main risks

| Risk | How we handle it |
|---|---|
| The agent names a wrong cause | Show evidence and confidence. Engineers confirm |
| Clocks differ between devices | Check time synchronisation before trusting event order |
| Stored data is missing or poor | Report "cause not identified" and list the missing data |
| A wrong fix is written to the controller | Allowed list, one person approval per fix, undo step, log. Never automatic |
| Simulation differs from a real site | Plant models as realistic as we can make them; state this limit in every result |

## Known limits
- Alarms stored less than about 0.25 s apart can arrive in any order. The report puts causes first within 0.75 s.
- Report times are UTC. An incident that spans midnight shows wrapped times.
- With the plant models, the emulator takes about 1 ms for each tag read or written, so the plant writes only the inputs that changed. An exchange takes about 0.1 s of its 0.2 s; adding many tags would use up the rest.
- The PLC models 34 of the simulator's 69 components: mostly power, with the cooling plant, the room cooling units, the building air units, humidity and the water circuit (loop pressure, make-up water, water treatment). Two control loops serve the data hall: the data hall coil valve holds the hall temperature, and secondary pump speed holds the loop pressure. The valve's opening is the cooling margin, so a fully open valve shows the cooling at its limit.
- Water circuit tested on the emulator with the plant models: its faults, the leak and the data link faults (7 of the 49 faults at that time) were stored and each report named the cause. The full fault list has not been rerun on the emulator since.
- The earlier speed control was tested on the emulator: it held the hall at 24 degrees C, and 5 related faults were stored with each report naming the cause. Control uses the middle of three hall sensors; with only two working it takes the higher, so a sensor reading high would then overcool.
- The data hall's own cooling units only run, stop and fail. The building air units (`plc/src/air.mjs`) have sensors, loops and faults in the PLC and `plant/`. The browser simulator shows them only as simple loads.

## Open questions
1. Who receives reports: control room screen, email or phone?
2. How fast must a report arrive after an event?
