---
name: analyse-incident
description: Investigate an incident stored by the local test setup, name its root cause with evidence, and propose a controller fix for a person to approve. Use when asked to analyse the system, an incident or alarms, to find what caused something, why equipment stopped or the data hall got hot, or how to fix it. Never writes to the controller.
allowed-tools: mcp__roottrace__list_incidents, mcp__roottrace__incident_alarms, mcp__roottrace__list_values, mcp__roottrace__read_values, mcp__roottrace__connections, mcp__roottrace__equipment_notes, mcp__roottrace__control_logic, mcp__roottrace__rules_answer, mcp__roottrace__propose_fix
---

# Analyse an incident

Find the root cause yourself, from the evidence. Then compare with the fixed rules, and propose a fix when the controller can make one.
Optional argument: an incident id. Without one, take the newest incident.

## Rules

- **Use only the `roottrace` tools** (the MCP server in `ignition/mcp.mjs`). No shell commands, no database queries and no reading of repository files: everything you need comes through the tools. All are read only except `propose_fix`, which only stores a proposal: a person approves it on the Report screen, and the gateway writes it.
- If the tools are missing, say the `roottrace` MCP server is not connected (it is registered in `.mcp.json`) and stop. If a tool says the database is not running, say so and stop.
- **Evidence for every claim:** a time, an alarm, a stored value, a connection or a line of logic. Say what is missing. Never invent a reading.
- **A link needs a path.** Before saying one fault caused another, name the path: a connection (`connections`), a rung (`control_logic`), or a stored value that shows the effect arriving. Timing is not a path: faults close together, or a round delay, can be chance. Without a path, report two causes and say the link is unproven.
- **A trip or stop needs a mechanism.** A connection only shows that an effect could travel. To blame a trip or stop on something, find what made it act: a rung (`control_logic`), a protection setting or a stored value. If none is stored, report two causes.
- **Values behind a lost data link are frozen.** A change first seen when the link returns can have happened at any time during the loss. Date it from values that kept moving, and say how sure that date is.
- **Keep apart what the data cannot separate.** When the evidence fits more than one place, list every place, not just the first that comes to mind. A cooling unit, for example, can lose capacity on its air side (filters, fans, coil air path) or its water side (valves, flow, coil water path). Say which stored reading would separate them, and keep confidence low until one does.
- **Date a hidden fault from the trend.** When the first alarm comes late, find when a stored value first moved away from its steady level: a control output rising, a level or margin falling. That is the latest the fault can have started; give that time and how sure it is. Take the turning point, not the time the change became clear: the last reading at its lowest (or highest) before a rise (or fall) that never turns back. If the plant was still settling from an earlier event, the turning point is where settling stopped and the drift began. A machine that was idle or on standby proves nothing about its health. If it fails when first asked to run, the failure may be older than the request. State the date outright, as "the fault started no later than HH:MM", with the value that moved.

## 1. Pick the incident

`list_incidents`. Each has a start and the time of its first and last alarm (UTC).

## 2. Read its alarms

`incident_alarms`. The `class` column is the PLC designer's guess at cause or symptom: check it, do not rely on it. Alarms less than 0.75 s apart can be stored in either order.

## 3. Look for what the alarms do not show

`list_values` for each component involved, then `read_values`. Trends often move before the first alarm, so start several minutes before it. History stores changes only: no row means no change. Thin noisy values with `every_seconds`.

## 4. Use how the plant is built

- `connections`: what feeds a component (power, breakers, chilled water) and what it feeds.
- `equipment_notes`: what the equipment does, how it fails, what to watch.
- `control_logic`: an alarm's condition, the rungs that use a tag, or an add-on instruction. It shows why the controller stopped or changed something.

## 5. Write your conclusion

Keep it short. Use words for confidence, never percentages.

1. **What happened:** two or three plain sentences for a non-engineer.
2. **Root cause:** the first thing that went wrong. Two problems stay separate unless you named a path between them.
3. **Chain:** each step with its evidence.
4. **Check on site / fix / prevent.**
5. **Confidence:** high, medium or low, with what would change your mind and what data is missing.

## 6. Compare with the fixed rules

Pass your whole conclusion to `rules_answer`: it returns the rules' report only then. Say where you agree and differ, and which the evidence supports. A difference is worth reporting: it is either a gap in the rules or a mistake of yours.

## 7. Propose a fix

Most root causes are hardware: a failed pump or a stuck breaker needs a technician, and step 5 says what they do. Then ask: can one operator command fix the problem, or ease it until the technician arrives? The `propose_fix` description lists the commands. For example:
- A generator did not start or take over: its manual start, or automatic transfer back on.
- A generator keeps failing: take it out of service.
- The battery UPS path is lost (its output breaker is open or tripped): close the bypass. Do this even when the trip cause is unknown or the incident has already recovered on generators: the bypass does not depend on the cause, and it takes the UPS out of the path until a technician finds the trip. Say that the cause is unknown and that the bypass is a workaround. The bypass closes a different breaker, so it never clears the trip alarm itself (only a reset does, after the cause is gone). For `clears`, name a symptom alarm that is still active and that the bypass removes, such as a switchboard dead or UPS on battery alarm. If every symptom has already cleared, the trip alarm is the only one left to name: then say in the proposal that it will stay on after the bypass is closed, so "not cleared" is expected.
- The cause has cleared, but equipment is still latched off: reset, naming the cause alarm.

Propose at most one at a time, and only with high or medium confidence. Give the alarm it should clear, the cause in plain words, and the evidence. Never propose a reset while the cause is active: it would not hold. A cause is active when a stored input still shows it (a fault contact, a low pressure, a lost supply). When every input that latched the equipment now reads healthy and `control_logic` shows only the latch holding it off, one reset is the operator's normal test: propose it with medium confidence, and say it will latch again if the fault is still there. Not knowing why a machine stopped is not a reason to leave it latched off. If no command helps, say so; do not propose one for the sake of it.

Then tell the user: the fix number, that it waits for a person to approve it on the Report screen within 5 minutes, and that nothing has been written yet. You cannot approve it, and you never write to the controller.
