# Local test setup

```
Logix Echo (our PLC program)  -->  Ignition  -->  Postgres (alarm journal and history)
```

**Demonstration only.** Tested with Echo: tags, screens, alarms and reports. Results: [status](../docs/status.md).

| Service | What it is | Address on this computer |
|---|---|---|
| `ignition` | Ignition 8.3 gateway, trial mode (2 hours, can be reset). **While expired, no alarms or history are stored** | http://localhost:8080 |
| `db` | Postgres | `localhost:5433` |
| `report` | Writes the incident reports for the Report screen from the stored alarms, every 5 s | none |
| `setup` | Runs before the gateway, copies the ready-made setup into it, then stops | none |

Echo runs outside Docker, on Windows. Both ports open on this computer only. Change them with `IGNITION_PORT` and `DB_PORT` in `.env`.

| File | What it is |
|---|---|
| `build.mjs` | Writes `gateway/` and checks it |
| `tags.mjs`, `screens.mjs` | Source: tags, operator screens |
| `styles/` | Source of the look: `theme.mjs` (colours, the theme) and `styles.css` (every style class, copied in as the project stylesheet). Screens set no inline style |
| `project-props/` | Project properties (identity provider), as the Designer saved them |
| `gateway/` | Generated gateway setup. Edit the sources, not these files |
| `github.mjs` | Sends a critical incident to GitHub, so the workflow `.github/workflows/critical-incident.yml` opens an issue (see "GitHub issues for critical incidents"). `--check` runs without a network |
| `report.mjs` | Incident report from the stored alarms. `--check` tests it against every fault, without the database |
| `analyse-watch.mjs` | Runs the `analyse-incident` skill (headless Claude, run on this computer) on each new incident, 60 s after its last alarm, and stores the answer in `rca_analysis`. At most 6 an hour, $2 each. Not shown on a screen yet. `--once` runs one pass; `--check` needs no database |
| `docs/DESIGN.md` | Screen design system (colours, states, alarms, controls, AI panel, Ignition build rules) |
| `setup.sh` | Copies `gateway/` into the gateway and sets the controller address |

## 1. Prepare the controller
1. Download `plc/out/roottrace_demo.L5X` from Studio 5000 to the Echo controller and set it to Run.
2. Note the controller's **IP address** and **slot number**.
3. Check that this computer can reach that address: `ping <address>`.

## 2. Start
```bash
cd ignition
cp .env.example .env      # only if .env does not exist
# edit .env: set both passwords, PLC_ADDRESS and PLC_SLOT,
# and ACCEPT_IGNITION_EULA=Y after reading the license
docker compose up -d --force-recreate --remove-orphans
docker compose ps
```

Without `PLC_ADDRESS` the gateway starts, but tags show no data. After changing it, run the `up` command again.

## 3. What is set up for you
Nothing needs to be created by hand.

| Item | Name in Ignition |
|---|---|
| Database connection | `db` |
| Historian | `history` |
| Alarm journal | `journal` |
| Controller connection | `plc` (port `44818`) |
| Tag group, 250 ms | `plc` |
| Tags, with alarms and history | `PLC` folder in the `default` tag provider |
| Operator screens, read only except approved fixes | project `roottrace` |
| REST API token, only when `IGNITION_API_KEY` is set in `.env` | `deploy` (send `deploy:<key>`) |

Deploy the project to a running gateway without a restart (`--check` only reads), and check it still matches the repo with `node ignition/drift.mjs` (read only; it compares the project files and the gateway config resources the REST API can read, not tags, which have no read endpoint): `IGNITION_API_TOKEN=deploy:<key> IGNITION_URL=http://localhost:8080 node ignition/deploy.mjs`. It replaces the project, so Designer edits on that gateway are lost.

Log in as `admin`, with `GATEWAY_ADMIN_PASSWORD` from `.env`. Check that the database status is Valid and the device status is Connected.

**The screens need a signed-in user.** Make an account for looking and approving, with **no roles** (no session can write a tag, whatever its roles, so no role is needed): in the gateway web page, open the `default` user source and add a user with **no roles**. Do this once; it stays in the gateway's data and is not in the repository. Sign out with **Log out** in the top bar.

The screens are at http://localhost:8080/data/perspective/client/roottrace: Overview, Power, Cooling, Alarms, Report, History and Trends.

The **Report** screen lists the latest incidents (up to 30) from the last 7 days. It shows the first cause, what to inspect and fix for each cause (select one), a plain summary and the timeline. It is advice from fixed rules, and warns if the `report` service stops. After changing the rules, run `docker compose restart report`.

Select an event in a report's timeline to open its equipment popup. The **Right / Partly right / Wrong** buttons store a verdict and note in the `rca_feedback` table.

**Fixes proposed by the agent.** The `analyse-incident` agent can propose one operator command per fix (its `propose_fix` tool). The allowed commands are listed in `fixes.mjs`: reset, automatic transfer, battery UPS bypass, and each generator's manual start and out of service. Approving needs only a signed-in session. The approver's password and `Administrator` role are checked in the popup. No session can write a tag, whatever its roles: only the gateway message handler `approveFix` writes (resource `ignition/message/approveFix`). Select a fix to see why, the evidence, the expected result and the undo. Then press **Approve…** or **Reject**.
- **Approve…** only opens a popup that names the command, the expected result and the undo. Enter the user name and password of a user with the `Administrator` role (`APPROVER_ROLE` in `fixes.mjs`); the handler checks them again. Nothing is written until **Confirm and write**; **Cancel** writes nothing. **Reject** needs no sign-in.
- Confirm checks again that the command is allowed, the fix is under 5 minutes old, and, that the alarm it should clear is active and can be read, and, for a reset, that the cause alarm has cleared. Then the gateway writes the tag. This is the only controller write any screen makes.
- After 2 minutes the `report` service marks it **Alarm cleared** (and it stayed clear) or **Alarm not cleared**. It never retries. An approval with no recorded write is marked **Outcome unknown**.
- Each row of `rca_fixes` is the log: proposal, who approved or rejected it and when, the write, and the result.
- Unapproved fixes expire after 5 minutes.

After changing `report.mjs`, run `docker compose restart report`.

To score the agent, start it from the repository root with no shell or file tools, so it cannot read the fault list or log in as the database owner:
```bash
claude --settings ignition/scoring.settings.json --strict-mcp-config --mcp-config .mcp.json
```
Project instructions and memory are still loaded into that session.

The agent's tools log in to the database as `agent`, which can only read and add a proposal. The `report` service creates this login when it starts, so restart it once on a setup made before 2026-12-14.

Click an equipment name (underlined under the pointer) for its popup: status, signals, alarms and a 30 minute trend. It is read only.

## 4. Check the values
`PLC/UA/UA_VoltPct` must show about 100.

## 5. Run a whole cycle
1. Wait 30 s after the controller starts (alarms are suppressed).
2. In Studio 5000, set `Sim_UA_Loss` and `Sim_UB_Loss` to `1`.
3. Watch the screens: battery on, generators start, switchboards change over.
4. Set both to `0`. After 30 s the site returns to utility power.
5. Set `Op_Reset` to `1` to clear the first cause.
6. See the stored records:
```bash
docker compose exec db psql -U ignition -d ignition -c '\dt'
docker compose exec db psql -U ignition -d ignition -c 'select * from alarm_events order by eventtime desc limit 20'
```

Alarms closer together than the 250 ms tag group can be stored in the wrong order. `PLC/Site/FO_Code` holds the first cause as the PLC saw it.

7. Open the Report screen. Or get the report in a terminal: `node ignition/report.mjs` (add `--hours 24` to look further back). It reads only the database: alarms from the journal, and changeovers and generator starts from the tag history.

More faults to try are in `plc/out/faults.csv`.

## GitHub issues for critical incidents

Optional, and off until you turn it on. When an incident has a critical alarm (a cause alarm of priority 1), `report.mjs --watch` waits for the agent (`analyse-watch.mjs`, which runs on this computer) to analyse it, then sends one event to GitHub. The workflow `.github/workflows/critical-incident.yml` opens one issue with the rule-based report, the agent's analysis and its proposed fix, labelled `incident`, as `github-actions[bot]`. If the agent has not finished 15 minutes after the incident started (it failed, hit its hourly cap, or is not running), the issue opens without the analysis. When the incident ends the workflow adds a comment. A person closes the issue. A proposed fix can only be approved on the Report screen, never from GitHub.

1. The workflow only runs from the repository's default branch, so merge it there first.
2. Make a fine-grained token for this repository only, with **Contents: read and write** (GitHub needs it for the event) and an expiry date.
3. In `ignition/.env` set `GITHUB_ISSUES=on`, `GITHUB_REPO=owner/name` and `GITHUB_TOKEN=...`, then `docker compose up -d report`.
4. Cause a critical fault (for example, a utility loss) and watch the repository's Issues and Actions tabs.

Only incidents that start after you switch it on are sent: the ones already stored are skipped. Each incident is sent once (table `rca_issues`). If GitHub cannot be reached, the report service logs it and keeps working. Demonstration data only: do not point it at a repository with real site data without approval.

## Clocks
The report orders events by the time the gateway stored them, so the controller clock does not affect it. The gateway and database use this computer's clock: keep it synchronised (`timedatectl`). The controller clock only stamps `SOE` and `FO_Time`. A real site needs every device on one time source.

## After a change
1. After changing the PLC program, run `node plc/src/build.mjs` and download the program to the controller.
2. Run `node ignition/build.mjs` from the project folder. It must print `ok`.
3. Run `docker compose up -d --force-recreate` in `ignition/`.

When the generated files change, step 3 replaces the `roottrace` project and the `PLC` tags: **Designer edits to them are lost**. Otherwise edits survive a restart.

## Stop
```bash
docker compose down       # keeps your setup
docker compose down -v    # deletes the setup and all stored data
```
