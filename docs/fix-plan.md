# Plan: fix the open findings

Order is by risk first, then by how cheap the fix is. Each item ends with its check. Items marked **ask** touch the shared stack or the controller, so confirm before running them. Findings are from `docs/status.md`; the soak items are from run 3 (2026-12-15).

## 1. Security and approval (do first)

**1.1 A logged-in session can write any tag.**
- Why: the approver role is held for the whole session, so any script on that screen can write a tag.
- Fix: write tags only from the gateway fix runner (`ignition/fixes.mjs`), after the password check. Give screens and scripts no tag-write path. Remove the approver role from the browser session, and let the popup sign each fix on its own.
- Done in code 2026-12-16: tag provider write role is one nobody has; the approval runs in the gateway message handler `approveFix`. Check still open: on the preview, a direct tag write from a session is refused and an approved fix still writes and clears.

**1.2 The popup sometimes loses the typed user name.**
- Cause (read in the Perspective client code): the user text field sends its text only on blur or Enter; the password field sends every key. Fix: `deferUpdates:false` on the user field, with a `build.mjs` check. Done in code 2026-12-16.
- Check passed live on the preview (2026-12-16, by the user).

## 2. Rule gaps from the soak run (soak run 3)

**2.1 `Sim_COMM_Power` (episodes 11 and 30, both failed).**
- Symptom: the report names the controls only as an effect ("data link lost") and adds an extra cause.
- Fix: in `RULES` (`ignition/report.mjs:25`), `COMM_Power_Lost` points at `CTRL`. Check that `CTRL` is the component the scorer expects ("BMS and EPMS controls"), and that the link-lost event is a cause (`CAUSES`) in `engine.js`, with no second `comm_lost` for the same component.
- Check: `node ignition/report.mjs --check` prints `ok`. Re-run the scenario twice.

**2.2 `Sim_CAHU_Overload` (episode 25) and `Sim_MUW_Fail` next to `Sim_HALL_ValveStuck` (episode 28).**
- Fix: read the stored alarms of those two episodes, then see which alarm lacks a rule or which rule gives two components the same event. Add the missing mapping. Do not add a new alarm just to score.
- Check: both episodes pass on a re-run. Add each as a case in the report check.

**2.3 Five episodes with nothing stored (12, 21 to 24).**
- Cause: the gateway trial expired. This is not a rules fault.
- Fix: in `soak.py`, stop and wait when nothing is stored, and do not count the episode. It already retries every 5 minutes. Make it stop the run on a second expiry and print one line.
- Check: a run through an expiry shows "not scorable", not "missed".

## 3. Agent quality (skill and MCP)

**3.1 The agent dates a hidden fault only roughly.**
- Fix: add a `trend` read tool to `ignition/mcp.mjs` (value, window, step) over stored history, with no `Sim_` or `P_` tags. In the skill, date from the turning point of the trend, not from the first alarm.
- Check: `mcp.mjs --check` prints `ok`. Re-run `filters_slow`; the date is within 2 minutes.

**3.2 The agent trusts the rules over the data.**
- Fix: in the skill, require one read of the cause component's own values before a cause is named. Add it to the written steps, not as a suggestion.
- Check: a case where the rules are wrong on purpose (a rule edited in a scratch copy). The agent must contradict it.

**3.3 The rules say "high confidence" without a stored mechanism.**
- Fix: in `diagnose()` (`sim/data/engine.js`), cap confidence at medium when no event in the records shows how the cause reaches the effect. Keep `diagnose` reading only the records and the topology.
- Check: `node sim/tests/check-sim.mjs` prints `ok`. The UPS trip in set 2 case 5 reads medium.

**3.4 `control_logic` shows only the current PLC program.**
- Fix: store the program's hash and text in a table each time `report.mjs --watch` starts. Let `control_logic` take an incident time and return the version live then.
- Check: change a rung, restart, and read an older incident. It shows the old logic.

## 4. Plant and PLC

**4.1 Chiller alarm latches after handover to the plant model (not reproduced).**
- Fix: do not guess. Run `handover_log.py watch` beside the next two soak runs. If it shows up, hold the primary pump feedback for 5 seconds on handover so the flow timer does not reset. Until it is seen, only make `Op_Reset` clear both the alarm and the stopped state.
- Check: 20 handovers with no chiller or pump fault.

**4.2 Model mismatch: losing one hall air unit.**
- Fix: take the air-side data from the plant model (`plant/Cooling.mo`) and make the PLC's own model match it (about 24.8 °C), in `plc/src/demo.mjs`. Keep `P_Sim` and the plant's `Sim_` handling in step.
- Check: `node plc/src/check.mjs` and `plant/plant.py --check` print `ok`. Both models give about 24.8 °C.

## 5. Record keeping

- Add soak run 3 to `docs/plan.md` and `../epms-scoring/scores.md` (28 scored, 24 right).
- Move each fixed item from Open findings to Done in `docs/status.md`.
- Re-run all offline checks before each commit: simulator, PLC, plant, report, MCP, gateway.

## Order of work

1. 1.1, then 1.2 (one PR).
2. 2.1 to 2.3 (one PR), then a soak run of 2 hours.
3. 3.1 to 3.4 (one PR each), each followed by a scoring re-run.
4. 4.1 and 4.2 last: 4.1 needs soak data, 4.2 needs a plant rebuild.

## Not planned

- Scoring baselines from sets 1 to 3 used the old pump control. Do not re-score them; compare only new runs.
