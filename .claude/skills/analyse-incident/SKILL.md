---
name: analyse-incident
description: Investigate an incident stored by the local test setup and name its root cause with evidence. Use when asked to analyse the system, an incident or alarms, to find what caused something, or why equipment stopped or the data hall got hot. Read only.
---

# Analyse an incident

Find the root cause yourself, from the evidence. Then compare with the fixed rules.
Optional argument: a start time (UTC) or report id. Without one, take the newest incident.

## Rules

- **Read only.** Only `select` queries, with the command below. Never write to the database or the controller, and never start, stop or restart containers.
- **Do not look at the answers.** The faults are injected on purpose. Until your conclusion is written, do not open: `plc/out/faults.csv`, `plc/out/test_sheet.csv`, `plc/out/walkthrough.html`, `plant/`, `plc/src/check.mjs`, `Sim_` or `P_` tags or logic, git history, past session logs or memory. Do not read the `headline`, `summary`, `advice`, `followed` or `confidence` columns either. All of these become allowed at step 6, once your conclusion is written.
- **Evidence for every claim:** a time, an alarm, a trend value, a connection or a line of logic. Say what is missing. Never invent a reading.

## Query command

Run from the repository root. The session is read only.

```bash
docker compose -f ignition/compose.yaml exec -T -e PGOPTIONS='-c default_transaction_read_only=on' db psql -U ignition -d ignition -c "QUERY"
```

If the database is not running, say so and stop.

## 1. Pick the incident

```sql
select id, started, state, data_window from rca_reports order by id desc limit 10;
```

`data_window` gives the first and last alarm (UTC). If the table is empty, find the incident in `alarm_events` directly: a gap of more than a minute with nothing active separates two incidents.

## 2. Read its alarms

```sql
select to_char(eventtime,'HH24:MI:SS.MS') as time, case eventtype when 0 then 'ON' else 'off' end as state,
       split_part(split_part(source,'/alm:',2),':',1) as alarm, displaypath
from alarm_events
where eventtype in (0,1) and eventtime between timestamp 'START' - interval '30 seconds' and timestamp 'END' + interval '30 seconds'
order by eventtime, id;
```

- `plc/out/alarms.csv` gives each alarm's component and meaning. Its `class` column is the PLC designer's guess at cause or symptom: check it, do not rely on it.
- Alarms less than 0.75 s apart can be stored in either order.

## 3. Look for what the alarms do not show

Trends often move before the first alarm, so look from several minutes before it.

```sql
-- which values are stored (paths are lower case, for example plc/hall/hall_tempc)
select tagpath from sqlth_te where tagpath like 'plc/hall/%' and retired is null order by 1;

-- one or more trends; the table is named by month: sqlt_data_1_YYYY_MM
select to_char(to_timestamp(d.t_stamp/1000.0) at time zone 'UTC','HH24:MI:SS') as time, t.tagpath, coalesce(d.floatvalue, d.intvalue) as value
from sqlt_data_1_YYYY_MM d join sqlth_te t on t.id = d.tagid
where d.dataintegrity = 192 and t.tagpath in ('plc/hall/hall_tempc')
  and d.t_stamp between extract(epoch from timestamp 'START' - interval '5 minutes')*1000 and extract(epoch from timestamp 'END')*1000
order by d.t_stamp limit 500;
```

History stores changes only: no row means the value did not change. Sample or aggregate noisy values rather than reading thousands of rows.

## 4. Use how the plant is built

- **What feeds what:** `TOPOLOGY` in `sim/index.html` (`nd(...)` components, `ed(from,to)` power connections) and `WATER` (chilled water). Read only those parts: the rest of that file holds the fixed rules.
- **Equipment knowledge:** `sim/data/componentKnowledge.js`, the `types` entries (failure modes, what to watch).
- **Control logic and interlocks:** `plc/src/demo.mjs`, only from `control routines (Ladder)` to `plant simulation (Structured Text)`. It shows why the controller stopped or changed something. The rest of the file defines the injected faults: never search the whole file. Find the two lines with `grep -n 'control routines (Ladder)\|plant simulation (Structured Text)' plc/src/demo.mjs`, then read only the lines between them.

## 5. Write your conclusion

Keep it short. Use words for confidence, never percentages.

1. **What happened:** two or three plain sentences for a non-engineer.
2. **Root cause:** the first thing that went wrong. Two separate problems stay separate.
3. **Chain:** each step with its evidence.
4. **Check on site / fix / prevent.**
5. **Confidence:** high, medium or low, with what would change your mind and what data is missing.

## 6. Compare with the fixed rules

Only now. Your conclusion is written, so reading the rules' answer is part of this task and allowed:

```sql
select headline, confidence, followed from rca_reports where id = ID;
```

Say where you agree and differ, and which the evidence supports. A difference is worth reporting: it is either a gap in the rules or a mistake of yours.
