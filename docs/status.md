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

## Next

1. **Scoring set 3:**
   - Cases: the slow fault, a missing alarm, uneven fault timings, each case run twice.
   - Reset the gateway trial first. It lasts 2 hours, so check the time before starting.
   - The runner already resets latched alarms 23 s after each fault clears.
   - It must also reset alarms after the plant model starts (see open findings).
2. **Then:** valve and pressure control, and plan phase 7 (fixes proposed by the agent and approved by a person).

## Open findings

- **A chiller alarm latches when the plant model takes over** from the PLC's own model (`CH_FailStart` or `CH_FailRun`). The chiller also stays stopped when control goes back to the PLC's model until an `Op_Reset`. A reset clears both.
  - Not reproduced: two logged handovers on 2026-12-10 were clean, one plain and one with 3 minutes of clogging filters plus a reset. The plant model's log shows no dropped connection in the failing run.
  - Likely chain at the end of the run: the primary pump feedback drops briefly, the flow timer resets and the chiller stops. Its 60 s restart delay then blocks the primary pump permit.
  - Next time a long run ends, log the chiller and pump tags every 100 ms through the handback (`../epms-scoring/tools/handover_log.py`).
- **Model mismatch:** losing one data hall air unit overheats the hall in the PLC's own model, but not in the plant model (about 24.8 °C).
- **The agent dates a hidden fault only roughly:** it named the window, but did not narrow it from the storage trend.
- **The agent trusts the rules over the data at times:** it accepted the generator starts from the rules without reading the generator values.
- **The rules say "high confidence" without a stored mechanism** (for example, the UPS trip in set 2 case 5).
- **`control_logic` shows only the current PLC program,** so an older incident can be read against newer logic.

## Where things are

- **Scoring answers and scores:** `../epms-scoring/`, outside the repository. The analysing session must never read it.
  - Answers: `answers.json` (set 1) and `answers2.json` (set 2).
  - Scores: `scores.md`.
- **Test scripts:** `../epms-scoring/tools/`.
  - `scoring_run2.py` and `scoring_all2.sh`: run a scoring set.
  - `restore.py`: clears every fault and switches the PLC's own model back on.
  - `foul_live.py`: the live test of the slow fault.
  - They use the repository's `.venv` (see `plant/README.md`).
- **Running an agent test:**
  - Restart Claude Code first (`/clear` keeps the old MCP server).
  - Use a fresh session for each case: `/analyse-incident <start time UTC>`.
  - Paste the conclusion back for scoring.
- **If the controller does not answer:** check that the VM is running and that its network adapter is on the address in `ignition/.env`. If it shows as faulted, clear the major fault and download again.
