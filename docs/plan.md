# Future plan

## Goal
An AI agent that watches a data-center site. When something happens, it tells site engineers:

1. What happened, and in what order.
2. The root cause, and the evidence for it.
3. Which part to inspect.
4. How to fix it.
5. How to stop it happening again.

It also explains the event in simple words for non-technical people.

## Rules for every phase
- **Read only.** The agent never writes to a controller or operates equipment.
- **No cheating.** The agent never reads the injected fault tags (`Sim_`) or plant simulation tags (`P_`).
- **Honest answers.** If the evidence is not enough, it says "cause not identified".
- **Private data stays private.** Real project files go only in `confidentials/`, with written approval.
- **A person decides.** The agent advises. Engineers confirm and act.

## Where we are

| Part | Status |
|---|---|
| Simulator (power and cooling) | Working, self-check passes |
| Small PLC test program | Verified in the engineering tool with 0 errors |
| Full PLC program | Running on the emulator. All 46 faults raise their expected alarm (`plc/test_results.csv`) |
| Emulator connection | Working: program downloaded and running |
| Incident report | Works for the simulator, and on the SCADA Report screen from the emulator's stored alarms. Cause text awaits engineer review |
| SCADA connection | Connected to the emulator: tags, history and screens work. All 46 faults tested one at a time: each alarm stored and each report naming its cause |
| Plant models | Realistic cooling, power and transformer models replace the PLC's simple one: tested on the emulator. All 46 faults: each alarm stored and each report naming its cause. |
| Real site data | Not received |
| AI agent | Not started, no AI access yet |

## Phases

| Phase | What | Needs first |
|---|---|---|
| 1 | Prove the PLC program on the emulator | Fault test results |
| 2 | Incident report using fixed rules | Nothing: can start now |
| 3 | Connect the SCADA platform | Phase 1 |
| 4 | Use real site data | Written approval and exports |
| 5 | Add the AI agent | AI access, phase 2 |
| 6 | Trial on a real site | Phases 3 to 5, site approval |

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

### Phase 4: real site data
- [ ] Get written approval to use the data.
- [ ] Synchronise every device clock to one time source, and check it before trusting event order.
- [ ] Collect: PLC program export, alarm and history export, tag and input/output lists, data from protection relays and monitoring devices through the OPC server.
- [ ] Map real tags to components and connections: what feeds what.
- [ ] Replay past incidents and compare our result with what engineers found.

**Done when:** engineers agree with the cause on a reviewed set of past incidents.

### Phase 5: AI agent
- [ ] Get AI access, and approval before any real data leaves the site.
- [ ] Give the agent read-only tools: alarms, history, connections, PLC logic, equipment notes.
- [ ] The rules from phase 2 find the facts. The AI reasons over them and writes the explanation.
- [ ] Every claim in a report points to evidence.
- [ ] Score it on all injected faults and on past incidents.

**Done when:** it scores better than the rules alone, with no invented evidence.

### Phase 6: site trial
- [ ] Run beside the existing system, read only.
- [ ] Engineers mark each report right or wrong.
- [ ] Agree who gets reports, how fast, and through which channel.
- [ ] Complete a security review.

**Done when:** the site agrees the reports are useful and trusted.

## Main risks

| Risk | How we handle it |
|---|---|
| The agent names a wrong cause | Show evidence and confidence. Engineers confirm |
| Clocks differ between devices | Check time synchronisation before trusting event order |
| Real data is missing or poor | Report "cause not identified" and list the missing data |
| Client does not allow cloud AI | Decide early. Rules-only reports still work on site |
| Test program differs from the real site | Treat simulator results as practice. Prove on real past incidents |

## Known limits
- Alarms stored less than about 0.25 s apart can arrive in any order. The report puts causes first within 0.75 s.
- Two failed sensors on the same component show as one cause in the report. Both stay in the timeline.
- Report times are UTC. An incident that spans midnight shows wrapped times.
- With the plant models, the emulator takes about 1 ms for each tag read or written, so the plant writes only the inputs that changed. An exchange takes about 0.1 s of its 0.2 s; adding many tags would use up the rest.
- The PLC models 28 of the simulator's 68 components: mostly power, with the cooling plant, the room cooling units, humidity and the water circuit (loop pressure, make-up water, water treatment). Control loops are a later step.
- Water circuit tested on the emulator with the plant models: its faults, the leak and the data link faults (7 of 49) were stored and each report named the cause. The other 42 have not been rerun on this program.
- Room cooling units only run, stop and fail. The browser simulator cannot fail them yet, and a failed electrical room air handler heats no room.

## Open questions
1. Can real data go to a cloud AI, or must everything stay on site?
2. Who receives reports: control room screen, email or phone?
3. Which real data can we get first?
4. How fast must a report arrive after an event?
