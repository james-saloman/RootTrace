# Status and next steps

Where the work stands, to pick up in a new session. The roadmap and the scoring results are in `plan.md`; this file is the short list.

## Done

- **Rules' report:** the "followed" text is grouped under the cause each effect follows from.
- **Scoring set 2:** six harder incidents, faults clearing one at a time. Skill 15/15 causes, rules 15/15. Results in `plan.md`.
- **MCP server (`ignition/mcp.mjs`):**
  - Reports any stretch of a minute or more with nothing stored (gateway trial expired).
  - `connections` names each water source and its own sources (so loop pressure under `ET` can be found).
- **Skill (`analyse-incident`):** three rules added after set 2:
  - A causal link needs a path.
  - A trip or stop needs a mechanism.
  - Values behind a lost data link are frozen.
  Reruns of set 2 cases 3 and 5 now keep the two causes separate.
- **Slow fault `Sim_HALL_Filters`:** the data hall air filters clog over 20 minutes, cutting the air to 40%. It has no alarm of its own: the pumps speed up first, then the hall passes 27 °C. The rules report the hot hall as unexplained. All checks pass (PLC, plant, report, MCP, gateway, simulator).

- **Live test of the slow fault (2026-12-10), passed** on the emulator with the plant model. Script: `../epms-scoring/tools/foul_live.py`, run from that folder with `.venv/bin/python -u foul_live.py`.
  - The pumps went from 55% to 100% in 14.5 minutes with no alarm.
  - `HALL_TempHigh` came at 19.5 minutes, the first alarm, with the hall at 27.3 °C.
  - Pass check: a rise of more than 5 points before any alarm, then `HALL_TempHigh` first. The old check at 5 minutes was too early: the clog starts gently, and the pumps were still settling.
  - The script now resets alarms 30 s into settling (see open findings).
- **Scoring set 3 (2026-12-10):** three cases, each run twice. Skill 10/12 causes, rules 10/12; both miss the clogged filters. Results in `plan.md`.
- **Set 3 fixes:**
  - Skill: keep apart places the data cannot separate (air and water side), date a hidden fault from the trend, and treat an idle machine as unproven.
  - Rules: name the time the pumps reached full speed, also when that is before the report's window.
  - Rules: "at full speed, yet the hall cooling still falls short" replaces the label that read as blaming the pumps. Retest of both filter incidents: 2/2 pass.
- **Filter pressure drop reading `HALL_FilterDp`** and cause alarm `HALL_FiltersDirty` ("filters need changing", priority 4). Clean filters read 50% of the change limit, fully clogged 105%; the alarm is at 100%. The rules trace a later hot hall to it, at high confidence. All checks pass. Deployed and tested live 2026-12-11 (see Next, item 2).
  - In the PLC's own simpler model the hall overheats about 7 min into the clog, before the filter alarm; the realistic plant model overheats at about 19.5 min, after it (see the model mismatch finding).
  - The Report service was restarted to load them. It had run rules from before 12:02 UTC, so set 3's rules answers predate the full-speed rule.
  - `filters_slow`: the filters clog. The first alarm comes about 19 minutes after the fault, so the trend before it is the evidence.
  - `silent_pump_then_leak`: the make-up pump fails while idle, with no alarm then. A leak 3 minutes later drains the loop. The "missing alarm" case is this delayed alarm: a broken transformer sensor hides nothing, because a load surge reaches only 116 °C in 15 minutes, below the 130 °C limit.
  - `uneven_three`: three unrelated faults at 0, 41 and 298 s, clearing at uneven times.
  - Runner fixes:
    - It reads a tag every 20 s while waiting, because the controller drops a connection idle for 23 minutes. That idle drop cost two passes.
    - It reconnects and repeats a call after a dropped connection.
  - A gateway restart does not give a fresh trial: it keeps the time left. The trial expired mid-case once, so that case was rerun. Reset the trial on the gateway web page before every long run.

- **Building air side (2026-12-18), offline checks pass:** six units in the PLC, `plant/` and the rules, with an Air screen. The fault list is now 93. No emulator run is recorded yet.
- **Critical incidents to GitHub (2026-12-18):** one issue per critical incident, with the agent's analysis and proposed fix. Off by default.

## Next

**First: a full fault run on the emulator.** `plc/test_results.csv` (2026-12-07) covers 46 of the 93 faults. The other 47 are the building air units and the later water, valve and filter faults. Download the current program, work through `plc/out/test_sheet.csv`, and save the results there.

Approving a fix asks for a password. Tested live on the preview (2026-12-14): a wrong password, an inactive alarm refused, and one approved write marked cleared after 2 minutes. Since 2026-12-16 no session can write a tag at all (see Open findings). The main stack needs `docker compose restart report` once, to create the agent's database login. The engine now lives in `sim/data/engine.js`.

1. **Retest of the set 3 fixes (2026-12-11), passed with a late date:** both filter incidents (07:48:06, 08:45:25) named the air side as well as the water side. The fault was dated 1 to 3 min late (07:30 to 07:33 for 07:29, 08:29 for 08:26): the rise was dated where it became clear. The skill now dates from the turning point. The 08:45 run followed the 07:48 run in the same session, so it is not a clean score.
2. **Filter pressure drop reading deployed (2026-12-11), passed** on the main stack (8080). Live `filters_slow` run at 05:18:39: `HALL_FiltersDirty` at 05:36:48 (18.1 min), then `HALL_TempHigh` at 05:37:43. The Report screen names "air filters need changing" at high confidence, with the hot hall following from it. The preview stack (8081) was started before the tags existed and does not have them yet.
3. **Phase 7 tested live (2026-12-11), passed** on the main stack (8080) and the preview: approve popup passes the fix id, a generator inhibit fix and a latched `CHWP_FailRun` reset were each proposed by the agent, approved by a person, written and marked cleared. The latch reset needs `cause_alarm` equal to `clears`.
4. **Valve and pressure control (2026-12-11), passed live** on the emulator with the plant model (`../epms-scoring/tools/valve_live.py`, log `valve_live.log`). Clogging filters from 10:41:51: the valve went from 53% to fully open at 10:56, with no alarm. Pressure held within 0.8% of setpoint, and pumps went from 65% to 82%. `HALL_FiltersDirty` came at 11:00:03, then `HALL_TempHigh` at 11:01:06. The Report screen names the filters at high confidence. The data hall coil valve now holds the hall at 24 °C. Secondary pump speed holds the loop pressure at its setpoint (`LOOP_SECP` with `Dir` -1).
   - New readings: `HALL_ValvePct` and `SECP_DpPct`. New fault `Sim_HALL_ValveStuck`, with its alarm `HALL_ValveFail`.
   - "Cooling at full output" (`cooling_maxed`) now means the coil valve is fully open (`HALL_ValveOpen` in `report.mjs`), not the pumps at full speed.
   - Normal running in the PLC's own model: valve about 61%, pumps about 68%, pressure 100%. A stuck pump drive now sits at 15%.
   - All checks pass: PLC, plant, report, gateway, MCP and simulator.
   - **Stuck valve and stuck drive, passed live (2026-12-11)** with the plant model (`../epms-scoring/tools/stuck_live.py`, log `stuck_live.log`). Results were read from the preview gateway, because the main gateway's trial expired at 11:18:39.
     - Valve stuck at 15%, from 11:18:00: `HALL_ValveFail` came first at 11:18:06, then `HALL_TempHigh` at 11:19:00. The pressure held at 100% and the pumps settled at 58%.
     - Drive stuck at 15%, from 11:31:48: `SECP_SpeedFail` came first at 11:31:54, then `HALL_TempHigh` at 11:32:38. The pressure fell to 3% and the valve opened fully.
     - Each report names its fault at high confidence, with the hot hall following from it.
   - Scoring baselines from sets 1 to 3 used the old control, so pump speed findings there no longer match.

## Open findings

- **Session tag writes closed (2026-12-16, tested live on the preview by the user: passed).** The tag provider now refuses every session write (role `ControllerWrite`, which no user has). The popup sends the typed user, password and fix to the gateway message handler `approveFix` (`HANDLER` in `ignition/screens.mjs`), which checks the password and role, the fix and the alarms, then writes once. Offline checks pass. Main stack recreated with it the same day.
- **Popup user name not received: fixed (2026-12-16), tested live on the preview by the user: passed.** A Perspective text field sends its text only on blur or Enter (`deferUpdates`, on by default); the password field sends every key. Confirm pressed right after typing the user name saw it empty. The user field now sets `deferUpdates:false`, and `build.mjs` fails if it does not.
- **A chiller alarm latches when the plant model takes over** from the PLC's own model (`CH_FailStart` or `CH_FailRun`). The chiller also stays stopped when control goes back to the PLC's model until an `Op_Reset`. A reset clears both.
  - Not reproduced: two logged handovers on 2026-12-10 were clean, one plain and one with 3 minutes of clogging filters plus a reset. The plant model's log shows no dropped connection in the failing run.
  - Likely chain at the end of the run: the primary pump feedback drops briefly, the flow timer resets and the chiller stops. Its 60 s restart delay then blocks the primary pump permit.
  - Not seen in scoring set 3 either: a watcher logged about 10 handovers with no chiller or pump fault. Run `../epms-scoring/tools/handover_log.py watch` beside any long run to catch it.
- **Model mismatch:** losing one data hall air unit overheats the hall in the PLC's own model, but not in the plant model (about 24.8 °C).
- **The agent dates a hidden fault only roughly:** it named the window, but did not narrow it from the storage trend.
- **The agent trusts the rules over the data at times:** it accepted the generator starts from the rules without reading the generator values.
- **The rules say "high confidence" without a stored mechanism** (for example, the UPS trip in set 2 case 5).
- **`control_logic` shows only the current PLC program,** so an older incident can be read against newer logic.

## Where things are

- **Scoring answers and scores:** `../epms-scoring/`, outside the repository. The analysing session must never read it.
  - Answers: `answers.json` (set 1), `answers2.json` (set 2), `set3_pass1.json`, `set3_pass2.json` and `set3_pass2b.json` (set 3; the `uneven_three` run in pass 2 was cut and rerun in `2b`). Give the skill the incident start (first alarm), not the case start.
  - Scores: `scores.md`.
- **Test scripts:** `../epms-scoring/tools/`.
  - `scoring_run3.py` and `scoring_all3.sh`: run a scoring set (set 2: `scoring_run2.py`, `scoring_all2.sh`).
  - `restore.py`: clears every fault and switches the PLC's own model back on.
  - `foul_live.py`: the live test of the slow fault.
  - `handover_log.py`: logs chiller and pump tags through a handover, or with `watch`, beside another run.
  - They use the repository's `.venv` (see `plant/README.md`).
- **Running an agent test:**
  - Restart Claude Code first (`/clear` keeps the old MCP server).
  - Use a fresh session for each case: `/analyse-incident <start time UTC>`.
  - Paste the conclusion back for scoring.
- **If the controller does not answer:** check that the VM is running and that its network adapter is on the address in `ignition/.env`. If it shows as faulted, clear the major fault and download again.
