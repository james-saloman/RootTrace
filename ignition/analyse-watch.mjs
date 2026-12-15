// Runs the analyse-incident skill (headless Claude) on each new incident and stores its answer in rca_analysis.
//   node ignition/analyse-watch.mjs           watch: every 10 s, analyse the newest incident nobody has analysed yet
//   node ignition/analyse-watch.mjs --once    one pass, then exit
//   node ignition/analyse-watch.mjs --check   no database, no Claude: check the command it would run
// Runs on this computer, not in a container: it needs the `claude` command, signed in. The agent's tools (mcp.mjs) are unchanged:
// read only, and the only write is a proposal row that a person approves on the Report screen. Nothing here writes to the controller.
// The answer goes only into the table (read it with a database tool). The Report screen does not show it yet.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {execFileSync, spawn} from 'node:child_process';

const HERE = new URL('.', import.meta.url), ROOT = new URL('..', import.meta.url);
const QUIET_S = 60;          // an incident is analysed once its last alarm is this old, so its effects have arrived
const MAX_AGE_H = 2;         // older incidents are left alone, so a first start does not analyse a week of history
const MAX_PER_HOUR = 6;      // cost cap, counted from the table so a restart does not reset it
const BUDGET_USD = '2';      // one run stops at this API spend
const TIMEOUT_MS = 10 * 60e3;

// the command for one incident; the id is digits only (it is the incident's start time in ms)
const claudeArgs = (id) => {
  assert.match(String(id), /^\d+$/, 'incident id');
  return ['-p', `/analyse-incident ${id}`, '--mcp-config', new URL('.mcp.json', ROOT).pathname,
    '--allowedTools', 'mcp__roottrace__*', '--max-budget-usd', BUDGET_USD, '--no-session-persistence'];
};

if (process.argv.includes('--check')) {
  const a = claudeArgs('1797340733188');
  assert.ok(a.includes('mcp__roottrace__*') && !a.some((x) => /dangerous|bypass/i.test(x)), 'only the roottrace tools, no bypass');
  assert.throws(() => claudeArgs('1; drop table rca_fixes'), /incident id/);
  assert.ok(existsSync(new URL('.mcp.json', ROOT)) && existsSync(new URL('.claude/skills/analyse-incident/SKILL.md', ROOT)));
  console.log('ok');
  process.exit(0);
}

// the report service's compose database, as the owner login (the agent's login cannot write here)
const db = (sql) => execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-q', '-At', '-U', 'ignition', '-d', 'ignition',
  '-v', 'ON_ERROR_STOP=1'], {cwd: HERE, input: sql, encoding: 'utf8', maxBuffer: 1 << 26}).trim();

function run(id) {
  return new Promise((done) => {
    const p = spawn('claude', claudeArgs(id), {cwd: ROOT});
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => p.kill(), TIMEOUT_MS);
    p.on('error', (e) => done({ok: false, text: String(e.message)}));
    p.on('close', (code) => { clearTimeout(timer); done({ok: code === 0 && !!out.trim(), text: out.trim() || err.trim() || `exit ${code}`}); });
  });
}

// the report's window text ends "... to YYYY-MM-DD HH:MM:SS UTC": the incident's last alarm
const LAST_ALARM = `(substring(r.data_window from ' to (\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d)')::timestamp at time zone 'utc')`;

async function pass() {
  db(`create table if not exists rca_analysis(report_id bigint primary key, status text, started timestamptz default now(), finished timestamptz, text text);
   do $$ begin if exists (select 1 from pg_roles where rolname='agent') then revoke all on rca_analysis from agent; end if; end $$;`);
  // an earlier run that was killed mid-way
  db(`update rca_analysis set status='failed', finished=now(), text='The watcher stopped before this finished.' where status='running'`);
  if (+db(`select count(*) from rca_analysis where started > now() - interval '1 hour'`) >= MAX_PER_HOUR) return;
  const id = db(`select r.id from rca_reports r
    where not exists (select 1 from rca_analysis a where a.report_id = r.id)
      and r.id > (extract(epoch from now() - interval '${MAX_AGE_H} hours') * 1000)::bigint
      and ${LAST_ALARM} < now() - interval '${QUIET_S} seconds'
    order by r.id desc limit 1`);
  if (!id) return;
  db(`insert into rca_analysis(report_id, status) values (${id}, 'running')`);
  console.log(`analysing incident ${id}`);
  const {ok, text} = await run(id);
  assert.ok(!text.includes('$rca$'));
  db(`update rca_analysis set status='${ok ? 'done' : 'failed'}', finished=now(), text=$rca$${text}$rca$ where report_id=${id}`);
  console.log(`incident ${id}: ${ok ? 'done' : 'failed'}`);
}

let last = '';
do {
  try { await pass(); last = ''; }
  catch (e) { const why = String(e.stderr || e.message).trim().slice(0, 300); if (why !== last) console.error((last = why)); }
  if (process.argv.includes('--once')) break;
  await new Promise((r) => setTimeout(r, 10000));
} while (true);
