---
name: analyse-incident
description: Investigate an incident stored by the local test setup and name its root cause with evidence. Use when asked to analyse the system, an incident or alarms, to find what caused something, or why equipment stopped or the data hall got hot. Read only.
allowed-tools: mcp__roottrace__list_incidents, mcp__roottrace__incident_alarms, mcp__roottrace__list_values, mcp__roottrace__read_values, mcp__roottrace__connections, mcp__roottrace__equipment_notes, mcp__roottrace__control_logic, mcp__roottrace__rules_answer
---

# Analyse an incident

Find the root cause yourself, from the evidence. Then compare with the fixed rules.
Optional argument: an incident id. Without one, take the newest incident.

## Rules

- **Use only the `roottrace` tools** (the MCP server in `ignition/mcp.mjs`). No shell commands, no database queries and no reading of repository files: everything you need comes through the tools. They are read only.
- If the tools are missing, say the `roottrace` MCP server is not connected (it is registered in `.mcp.json`) and stop. If a tool says the database is not running, say so and stop.
- **Evidence for every claim:** a time, an alarm, a stored value, a connection or a line of logic. Say what is missing. Never invent a reading.
- **A link needs a path.** Before saying one fault caused another, name the path: a connection (`connections`), a rung (`control_logic`), or a stored value that shows the effect arriving. Timing is not a path: faults close together, or a round delay, can be chance. Without a path, report two causes and say the link is unproven.
- **A trip or stop needs a mechanism.** A connection only shows that an effect could travel. To blame a trip or stop on something, find what made it act: a rung (`control_logic`), a protection setting or a stored value. If none is stored, report two causes.
- **Values behind a lost data link are frozen.** A change first seen when the link returns can have happened at any time during the loss. Date it from values that kept moving, and say how sure that date is.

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
