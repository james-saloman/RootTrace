# Local test setup

An Ignition gateway with operator screens, a database, the incident report and the AI agent's tools. It runs in Docker on your computer and connects to the demonstration PLC program in Logix Echo.

```
Logix Echo (our PLC program)  -->  Ignition  -->  Postgres (alarm journal and history)  -->  report and AI agent
```

**Demonstration only.** Test results are in [docs/status.md](../docs/status.md).

| Service | What it is | Address on this computer |
|---|---|---|
| `ignition` | Ignition 8.3 gateway, in trial mode | http://localhost:8080 |
| `db` | Postgres | `localhost:5433` |
| `report` | Writes the incident reports every 5 s, and checks the result of approved fixes | none |
| `setup` | Runs before the gateway, copies the ready-made setup into it, then stops | none |

Echo runs outside Docker, on Windows. Both ports open on this computer only. Change them with `IGNITION_PORT` and `DB_PORT` in `.env`.

> **The trial lasts 2 hours. While it is expired, no alarms or history are stored.** Reset it on the gateway web page before a long test. Restarting the gateway does not reset it.

## Set it up

### 1. Prepare the controller
1. Download `plc/out/roottrace_demo.L5X` to the Echo controller and set it to Run ([steps](../plc/README.md#download-it-to-the-emulator)).
2. Note the controller's **IP address** and **slot number**.
3. Check that this computer can reach it: `ping <address>`.

### 2. Start
```bash
cd ignition
cp .env.example .env      # only if .env does not exist
# edit .env: set both passwords, PLC_ADDRESS and PLC_SLOT,
# and ACCEPT_IGNITION_EULA=Y after reading the license
docker compose up -d --force-recreate --remove-orphans
docker compose ps
```
Without `PLC_ADDRESS` the gateway starts, but tags show no data. After changing it, run the `up` command again.

### 3. Sign in
1. Open http://localhost:8080 and log in as `admin`, with `GATEWAY_ADMIN_PASSWORD` from `.env`. Check that the database status is Valid and the device status is Connected.
2. In the `default` user source, add a user with **no roles** for using the screens. Do this once: it stays in the gateway's data, not in the repository.
3. Open the screens at http://localhost:8080/data/perspective/client/roottrace and sign in as that user. **Log out** is in the top bar.
4. Check that `PLC/UA/UA_VoltPct` shows about 100.

Everything else is ready-made:

| Item | Name in Ignition |
|---|---|
| Operator screens | project `roottrace` |
| Tags, with alarms and history | `PLC` folder in the `default` tag provider |
| Tag group, 250 ms | `plc` |
| Controller connection | `plc` (port `44818`) |
| Database connection | `db` |
| Historian | `history` |
| Alarm journal | `journal` |
| REST API token, only when `IGNITION_API_KEY` is set in `.env` | `deploy` |

### Without a controller
`demo-data.mjs` replaces the controller tags on a running gateway with made-up values, so you can look at the screens. Use it only on a separate preview gateway, with `IGNITION_API_KEY` set in `.env`:
```bash
# in ignition/
IGNITION_PORT=8081 DB_PORT=5434 docker compose -p roottrace-preview up -d
node demo-data.mjs roottrace-preview-ignition-1 http://localhost:8081
```
The real tags return when the preview's data is deleted: `docker compose -p roottrace-preview down -v`.

## Use the screens
The pages are Overview, Power, Cooling, Air, Alarms, Report, History and Trends. Click an equipment name for its popup: status, signals, alarms and a 30 minute trend.

The screens are read only, except for approved fixes. No session can write a tag, whatever its roles.

### Report
The Report screen lists the latest incidents (up to 30) from the last 7 days. Each shows the first cause, what to inspect and fix for each cause, a plain summary and the timeline. Select a timeline event to open its equipment popup.

This is advice from fixed rules. The screen warns if the `report` service stops. **Right / Partly right / Wrong** store your verdict and a note in the `rca_feedback` table.

For the same report in a terminal, run `node ignition/report.mjs` from the repository root (add `--hours 24` to look further back).

### Run a whole cycle
1. Wait 30 s after the controller starts, because alarms are suppressed.
2. In Studio 5000, set `Sim_UA_Loss` and `Sim_UB_Loss` to `1`.
3. Watch the screens: batteries carry the load, generators start, switchboards change over.
4. Set both to `0`. After 30 s the site returns to utility power.
5. Set `Op_Reset` to `1` to clear the first cause.
6. Open the Report screen.

To see the stored records, run in `ignition/`:
```bash
docker compose exec db psql -U ignition -d ignition -c 'select * from alarm_events order by eventtime desc limit 20'
```
More faults to try are in `plc/out/faults.csv`. For realistic behaviour, run the [plant models](../plant/README.md).

## The AI agent

### Investigate an incident
Start Claude Code in the repository root and run `/analyse-incident`, with an incident id or without one for the newest. It reads the stored alarms, history and control logic through the MCP server `mcp.mjs`, names the cause with evidence, then compares its answer with the fixed rules.

The agent never connects to the controller. Its database login, `agent`, can only read and add a proposal. The `report` service creates this login when it starts.

**To score the agent**, start it with no shell or file tools, so it cannot read the fault list or log in as the database owner:
```bash
claude --settings ignition/scoring.settings.json --strict-mcp-config --mcp-config .mcp.json
```
Project instructions and memory are still loaded into that session.

**To analyse new incidents automatically**, run `node ignition/analyse-watch.mjs` on this computer (`--once` for one pass). It needs the `claude` command, signed in. It analyses each new incident 60 s after its last alarm and stores the answer in `rca_analysis`. It runs at most 6 an hour and stops each at $2. The Report screen does not show these answers yet.

### Approve a fix
The agent can propose one operator command at a time. The allowed commands are in `fixes.mjs`: reset, automatic transfer, battery UPS bypass, and each generator's manual start and out of service.

1. On the Report screen, select the fix to see why, the evidence, the expected result and the undo.
2. Press **Approve…**, or **Reject** (which needs no password).
3. In the popup, enter the user name and password of a user with the `Administrator` role (`APPROVER_ROLE` in `fixes.mjs`).
4. Press **Confirm and write**. **Cancel** writes nothing.

Before it writes, the gateway checks that:
- the user name, password and role are right
- the command is allowed
- the proposal is less than 5 minutes old
- the alarm it should clear can be read and is active
- if the fix names a separate cause alarm, that alarm has cleared (otherwise a reset would not hold)

Only the gateway message handler `approveFix` writes the tag. After 2 minutes the `report` service marks the fix **Alarm cleared** (and it stayed clear) or **Alarm not cleared**. It never retries. An approval with no recorded write is marked **Outcome unknown**. Each row of `rca_fixes` logs the proposal, the decision, the write and the result.

## GitHub issues for critical incidents
Optional, and off by default. A critical incident has a cause alarm of priority 1. The `report` service sends it to GitHub, and the workflow `critical-incident.yml` opens one issue, labelled `incident`, with the rule-based report, the agent's analysis and its proposed fix.

1. Merge the workflow into the repository's default branch. It runs only from there.
2. Make a fine-grained token for this repository only, with **Contents: read and write** (GitHub needs it for the event) and an expiry date.
3. In `.env` set `GITHUB_ISSUES=on`, `GITHUB_REPO=owner/name` and `GITHUB_TOKEN=...`. Then run `docker compose up -d report`.
4. Run `analyse-watch.mjs` too if you want the agent's analysis in the issue.
5. Cause a critical fault, such as a utility loss, and watch the Issues and Actions tabs.

- The issue waits for the agent's analysis. If there is none 15 minutes after the incident started, it opens without it.
- When the incident ends, the workflow adds a comment. A person closes the issue.
- Each incident is sent once (table `rca_issues`). Incidents stored before you switched it on are skipped.
- If GitHub cannot be reached, the report service logs it and keeps working.
- A fix can be approved only on the Report screen, never from GitHub.
- Do not send real site data to a repository without approval.

## Change it

| File | What it is |
|---|---|
| `tags.mjs`, `screens.mjs` | Source of the tags and operator screens |
| `styles/` | `theme.mjs` (every colour) and `styles.css` (every style class). Screens set no inline style |
| `docs/DESIGN.md` | Screen design rules |
| `fixes.mjs` | Commands the agent may propose |
| `report.mjs`, `github.mjs` | Incident report, and sending critical incidents to GitHub |
| `mcp.mjs`, `analyse-watch.mjs` | The agent's tools, and automatic analysis |
| `project-props/` | Project properties (identity provider), as the Designer saved them |
| `build.mjs`, `gateway/` | Builder, and the setup it generates. Edit the sources, not `gateway/` |
| `setup.sh` | Copies `gateway/` into the gateway and sets the controller address |
| `deploy.mjs`, `drift.mjs` | Push the project to a running gateway, and compare a gateway with the repository |
| `demo-data.mjs` | Made-up values for a preview without a controller |

| After changing | Do this |
|---|---|
| The PLC program | `node plc/src/build.mjs`, download it to the controller, then the next row |
| Tags, screens or styles | `node ignition/build.mjs` (must print `ok`), then `docker compose up -d --force-recreate` in `ignition/` |
| Screens or styles only, without a restart | `node ignition/build.mjs`, then deploy as below |
| `report.mjs`, `github.mjs` or the rules in `sim/data/` | `docker compose restart report` in `ignition/` |

**Designer edits are lost** when the setup changes or you deploy: both replace the `roottrace` project, and the setup also replaces the `PLC` tags. Otherwise they survive a restart.

### Deploy without a restart
Set `IGNITION_API_KEY` in `.env` (`.env.example` shows how to make one) and run the `up` command once to create the token. Then, from the repository root:
```bash
export IGNITION_API_TOKEN=deploy:<key> IGNITION_URL=http://localhost:8080
node ignition/deploy.mjs --check    # only checks the connection and token
node ignition/deploy.mjs            # replaces the project on the gateway
node ignition/drift.mjs             # read only: lists what differs from the repository
```
`deploy.mjs` pushes the project only, not tags or connections. `drift.mjs` compares the project and the gateway settings the REST API can read. It cannot check tags or the controller connection. `deploy.mjs` refuses a gateway on another computer unless you add `--remote`.

## Clocks and event order
- The report orders events by the time the gateway stored them, so the controller clock does not affect it. The controller clock only stamps `SOE` and `FO_Time`.
- Alarms closer together than the 250 ms tag group can be stored in the wrong order. `PLC/Site/FO_Code` holds the first cause as the PLC saw it.
- The gateway and database use this computer's clock, so keep it synchronised (`timedatectl`). A real site needs every device on one time source.

## Stop
```bash
docker compose down       # keeps your setup
docker compose down -v    # deletes the setup and all stored data
```
