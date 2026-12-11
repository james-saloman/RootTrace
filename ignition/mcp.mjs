// MCP (Model Context Protocol) server: tools an AI agent uses to investigate a stored incident, and to propose a fix.
//   node ignition/mcp.mjs           serve over stdio (registered in .mcp.json at the repository root)
//   node ignition/mcp.mjs --check   no database: check the tools never show the fault simulation
// The agent never writes SQL: each tool runs one fixed query in a read-only transaction, with checked inputs.
// The one exception, propose_fix, only adds a row to rca_fixes, and only for a command in fixes.mjs.
// A person approves it on the Report screen; the gateway writes it then. This server never connects to the controller, and never shows Sim_ or P_ tags, the plant simulation or the fault list.
// ponytail: read-only by transaction setting; on a site, give it a database login that can only read.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {DEMO, ALARMS, AOIS, tags} from '../plc/src/demo.mjs';
import {FIXES, EXPIRE_MIN} from './fixes.mjs';

/* ---------- Sources: knowledge, topology, PLC logic ---------- */

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
new Function(read('../sim/data/componentKnowledge.js'))();
const K = globalThis.KNOWLEDGE;
const html = read('../sim/index.html');

// only the topology: the rest of that file holds the diagnosis rules
const topologyStart = html.indexOf('const TOPOLOGY=(()=>{');
const waterStart = html.indexOf('const WATER=');
const waterEnd = html.indexOf(';', waterStart) + 1;
const {TOPOLOGY, WATER} = new Function(
  'tokHex',
  'getToken',
  html.slice(topologyStart, waterStart) +
    html.slice(waterStart, waterEnd) +
    ';return{TOPOLOGY,WATER}',
)(
  () => 0,
  () => '',
);
const NODE = Object.fromEntries(TOPOLOGY.nodes.map((n) => [n.id, n]));

// the agent must never see the plant simulation (Sim_) or its parameters (P_)
const HIDDEN = /\bSim_|\bP_[A-Z]|(^|\/)(sim|p)_/i;

const CONTROL = DEMO.programs
  .find((p) => p.name === 'P_Control')
  .routines.flatMap((r) => r.rungs.map(([what, code]) => ({routine: r.name, what, code})))
  .filter((r) => !HIDDEN.test(r.code));

const ALARM = Object.fromEntries(ALARMS.map((a) => [a.id, a]));

// what each stored value is, from the PLC tag descriptions; a renamed tag keeps its history under its old name
const DESC = Object.fromEntries(
  tags.filter((t) => !HIDDEN.test(t.name)).map((t) => [t.name.toLowerCase(), t.desc]),
);
DESC.hall_tempc =
  'Data hall temperature used for control and alarms (its name until 2026-12-09; now hall_temp)';

/* ---------- Helpers ---------- */

// one fixed query per call, in a read-only transaction unless `write` (propose_fix only)
function psql(sql, write = false) {
  return execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      '-e',
      `PGOPTIONS=-c default_transaction_read_only=${write ? 'off' : 'on'}`,
      'db',
      'psql',
      '-U',
      'ignition',
      '-d',
      'ignition',
      '--csv',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      sql,
    ],
    {cwd: new URL('.', import.meta.url), encoding: 'utf8', maxBuffer: 1 << 26},
  ).trim();
}

// CSV output without its header line
const rows = (csv) => csv.split('\n').slice(1).filter(Boolean);

// accept a value only if it matches the pattern: every input is checked before it reaches a query
const ok = (v, re, what) => {
  if (typeof v === 'number') v = String(v);
  if (typeof v !== 'string' || !re.test(v)) {
    throw new Error(`${what}: not accepted: ${JSON.stringify(v)}`);
  }
  return v;
};

const ID = /^\d{1,16}$/;
const TIME = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d{1,3})?)?$/;
const NAME = /^[A-Za-z0-9_-]{1,40}$/;
const PATH = /^[a-z0-9_\/.-]{1,120}$/;

// an SQL string: quotes doubled (standard_conforming_strings is on), no NUL
const quote = (v) => `'${String(v).replace(/\0/g, '').replace(/'/g, "''")}'`;

// the last stored state of an alarm: true if it is raised, false if cleared, null if never stored
const alarmOn = (name) => {
  const last = rows(
    psql(
      `select eventtype from alarm_events where eventtype in (0,1) and split_part(split_part(source,'/alm:',2),':',1)=${quote(name)} order by eventtime desc, id desc limit 1`,
    ),
  )[0];
  return last === undefined ? null : last === '0';
};

// every check that needs no database: the command is allowed, and the proposal is complete
function checkFix({command, value, clears, cause_alarm, cause, evidence, confidence}) {
  const fix = FIXES[command];
  if (!fix) {
    throw new Error(`command not allowed: ${command}. Allowed: ${Object.keys(FIXES).join(', ')}`);
  }
  if (value === 'true' || value === 1 || value === '1') value = true;
  if (value === 'false' || value === 0 || value === '0') value = false;
  if (!fix.values.includes(value)) {
    throw new Error(`value: ${command} accepts only ${fix.values.join(' or ')}`);
  }
  if (!ALARM[clears]) throw new Error('clears: not an alarm name: ' + clears);
  if (fix.pulse && !ALARM[cause_alarm]) {
    throw new Error('cause_alarm: name the alarm of the cause; a reset is refused until it has cleared');
  }
  if (cause_alarm !== undefined && cause_alarm !== '' && !ALARM[cause_alarm]) {
    throw new Error('cause_alarm: not an alarm name: ' + cause_alarm);
  }
  if (confidence !== 'high' && confidence !== 'medium') {
    throw new Error('no fix is proposed unless confidence is high or medium');
  }
  for (const [k, v] of Object.entries({cause, evidence})) {
    if (typeof v !== 'string' || v.trim().length < 20 || v.length > 2000) {
      throw new Error(`${k}: write 20 to 2000 characters`);
    }
  }
  return {fix, value, cause_alarm: fix.pulse ? cause_alarm : null};
}

const ms = (t) => Date.parse(t.replace(' ', 'T') + 'Z');

// first and last alarm time of an incident
const window = (id) => {
  const w = rows(psql(`select data_window from rca_reports where id=${ok(id, ID, 'id')}`))[0];
  if (!w) throw new Error('no incident ' + id);
  const [a, b] = w.match(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/g);
  return [a, b];
};

const describe = (p) => {
  const [, tag, member] = p.split('/').slice(1);
  const d = DESC[tag];
  return d ? `${p}  ${d}${member ? ` (${member})` : ''}` : p;
};

const unknownComponent = (id) => {
  throw new Error('unknown component ' + id);
};

// at most one value per path in each `every` ms, but always the value held before a quiet stretch: it may hold for minutes
function thin(rows, every) {
  if (!(every > 0)) return rows;
  const next = new Map();
  const last = {};
  for (let i = rows.length - 1; i >= 0; i--) {
    next.set(i, last[rows[i][1]]);
    last[rows[i][1]] = +rows[i][0];
  }
  const kept = {};
  return rows.filter(([t, p], i) => {
    const keep =
      !(p in kept) || t - kept[p] >= every || next.get(i) === undefined || next.get(i) - t >= every;
    if (keep) kept[p] = +t;
    return keep;
  });
}

// history partitions overlapping a window (ms)
const historyTables = (s, e) =>
  rows(psql(`select pname from sqlth_partitions where end_time>${s} and start_time<${e}`)).filter((t) =>
    /^\w+$/.test(t),
  );

// stretches of at least `min` s with nothing stored at all, from the stored seconds (sorted)
function gaps(secs, s, e, min = 60) {
  const out = [];
  let prev = s / 1000;
  for (const t of [...secs, e / 1000]) {
    if (t - prev >= min) out.push([prev, t]);
    prev = Math.max(prev, t);
  }
  return out;
}

// seen in scoring: the gateway stopped storing for 10 min (trial expired) and "no row" was read as "no change"
function gapNote(s, e) {
  const tables = historyTables(s, e);
  const secs = tables.length
    ? rows(
        psql(
          tables
            .map((t) => `select distinct t_stamp/1000 from ${t} where t_stamp between ${s} and ${e}`)
            .join(' union ') + ' order by 1',
        ),
      ).map(Number)
    : [];
  const at = (x) => new Date(x * 1000).toISOString().slice(0, 19).replace('T', ' ');
  return gaps(secs, s, e)
    .map(
      ([a, b]) =>
        `\nNOTHING STORED from ${at(a)} to ${at(b)} for any value: the gateway was not storing. Treat it as missing data, not as no change; alarm changes in it are stamped when storing resumed.`,
    )
    .join('');
}

/* ---------- Tools ---------- */

const TOOLS = {
  list_incidents: {
    desc: 'Stored incidents, newest first: id, start, state, and the time of their first and last alarm (UTC).',
    args: {limit: ['number', 'How many, default 10']},
    run: ({limit = 10}) =>
      psql(
        `select id, started, state, data_window from rca_reports order by id desc limit ${Math.max(1, Math.min(50, +limit | 0))}`,
      ),
  },

  incident_alarms: {
    desc: "Every alarm raised or cleared during one incident, from 30 s before its first alarm to 30 s after its last, with the component, meaning and the PLC designer's class (cause or symptom: a guess, check it). Alarms less than 0.75 s apart can be stored in either order.",
    args: {id: ['string', 'Incident id from list_incidents']},
    required: ['id'],
    run: ({id}) => {
      const [a, b] = window(id);
      const out = rows(
        psql(
          `select to_char(eventtime,'YYYY-MM-DD HH24:MI:SS.MS'), eventtype, source from alarm_events where eventtype in (0,1) and eventtime between timestamp '${a}' - interval '30 seconds' and timestamp '${b}' + interval '30 seconds' order by eventtime, id`,
        ),
      ).map((l) => {
        const [t, type, src] = l.split(',');
        const name = src.split('/alm:')[1]?.split(':')[0];
        const x = ALARM[name] || {};
        return [
          t,
          type === '0' ? 'ON' : 'off',
          name,
          x.comp || '',
          x.cls || '',
          `"${x.desc || ''}"`,
        ].join(',');
      });
      return (
        ['time_utc,state,alarm,component,class,meaning', ...out].join('\n') +
        gapNote(ms(a) - 30e3, ms(b) + 30e3)
      );
    },
  },

  list_values: {
    desc: 'The stored values (trends) of one component, as paths for read_values. Component ids are those in the alarms, such as HALL, CH, TXM_SWBM.',
    args: {component: ['string', 'Component id']},
    required: ['component'],
    run: ({component}) => {
      const c = ok(component, NAME, 'component').toLowerCase().replace('-', '_');
      return (
        rows(
          psql(`select distinct tagpath from sqlth_te where tagpath like 'plc/${c}/%' order by 1`),
        )
          .filter((p) => !/\/al_|\/(newalm|unacked)$/.test(p) && !HIDDEN.test(p))
          .map(describe)
          .join('\n') || 'No stored values for ' + component
      );
    },
  },

  read_values: {
    desc: 'Stored values over a time window (UTC). History stores changes only: no row means no change. Look from several minutes before the first alarm. At most 2000 rows; use every_seconds to thin noisy values.',
    args: {
      paths: ['array', 'Paths from list_values'],
      start: ['string', 'UTC, YYYY-MM-DD HH:MM:SS'],
      end: ['string', 'UTC'],
      every_seconds: ['number', 'Keep at most one value per path in this many seconds'],
    },
    required: ['paths', 'start', 'end'],
    run: ({paths, start, end, every_seconds = 0}) => {
      // a list written as one string
      if (typeof paths === 'string') paths = paths.split(/[\s,]+/).filter(Boolean);
      if (!Array.isArray(paths) || !paths.length || paths.length > 10) {
        throw new Error('paths: give a list of 1 to 10 paths from list_values');
      }
      for (const p of paths) {
        ok(p, PATH, 'path');
        if (HIDDEN.test(p)) throw new Error('path not available: ' + p);
      }

      const s = ms(ok(start, TIME, 'start'));
      const e = ms(ok(end, TIME, 'end'));
      if (!(e > s) || e - s > 86400e3) {
        throw new Error('the window must be positive and at most 24 hours');
      }

      const tables = historyTables(s, e);
      if (!tables.length) return 'No history for that window';

      const pathList = paths.map((p) => `'${p}'`);
      const query =
        tables
          .map(
            (t) =>
              `select d.t_stamp, t.tagpath, coalesce(d.floatvalue, d.intvalue) as v from ${t} d join sqlth_te t on t.id=d.tagid where d.dataintegrity=192 and d.t_stamp between ${s} and ${e} and t.tagpath in (${pathList})`,
          )
          .join(' union all ') + ' order by 1';
      // the gateway stores every value again when its controller link returns: drop rows that repeat the last value, they are not changes
      const prev = {};
      const got = rows(psql(query))
        .map((l) => l.split(','))
        .filter(([, p, v]) => prev[p] !== (prev[p] = v));

      const keep = thin(
        got,
        every_seconds * 1000,
      ).map(([t, p, v]) => {
        const time = new Date(+t).toISOString().slice(0, 23).replace('T', ' ');
        const value = (+v).toFixed(3).replace(/\.?0+$/, '');
        return `${time},${p},${value}`;
      });

      const more =
        keep.length > 2000
          ? `\n(${keep.length - 2000} more rows: narrow the window or thin with every_seconds)`
          : '';
      return ['time_utc,path,value', ...keep.slice(0, 2000)].join('\n') + more + gapNote(s, e);
    },
  },

  connections: {
    desc: 'What feeds a component and what it feeds: power (with breakers, and whether a breaker is normally open) and chilled water.',
    args: {component: ['string', 'Component id, such as SWBM or CH']},
    required: ['component'],
    run: ({component}) => {
      const id = ok(component, NAME, 'component');
      const n = NODE[id] || unknownComponent(id);
      const edge = (x) =>
        `${x.from} (${NODE[x.from].name}) -> ${x.to} (${NODE[x.to].name})` +
        (x.tap ? '' : `, breaker ${x.from}_${x.to}${x.br === 'open' ? ' normally open' : ''}`);
      const from = (x) => WATER.filter(([, b]) => b === x).map(([a]) => a);
      const named = (x) => `${x} (${NODE[x].name})`;
      // one more step up, named: loop pressure sits two steps before the pumps and was not found in scoring
      const waterFrom = from(id).map((a) => named(a) + (from(a).length ? ', fed by ' + from(a).map(named).join(', ') : ''));
      const waterTo = WATER.filter(([a]) => a === id).map(([, b]) => named(b));
      return [
        `${id}: ${n.name}`,
        'Power in:',
        ...TOPOLOGY.edges.filter((x) => x.to === id).map(edge),
        'Power out:',
        ...TOPOLOGY.edges.filter((x) => x.from === id).map(edge),
        'Water from: ' + (waterFrom.join(', ') || 'none'),
        'Water to: ' + (waterTo.join(', ') || 'none'),
      ].join('\n');
    },
  },

  equipment_notes: {
    desc: 'What a kind of equipment does, how it fails and what to watch.',
    args: {component: ['string', 'Component id']},
    required: ['component'],
    run: ({component}) => {
      const id = ok(component, NAME, 'component');
      const n = NODE[id] || unknownComponent(id);
      return JSON.stringify(
        {...(K.types[n.sub] || K.types[n.type] || K.generic), ...(K.instances?.[id] || {})},
        null,
        1,
      );
    },
  },

  control_logic: {
    desc: "The PLC control logic: the rungs that use a tag, an alarm's condition, or an add-on instruction (A_Motor, A_Breaker, A_Analog, A_Alarm, A_Loop, A_Generator, A_Transfer, A_Watchdog).",
    args: {name: ['string', 'A tag, alarm or add-on instruction name']},
    required: ['name'],
    run: ({name}) => {
      const t = ok(name, /^[A-Za-z0-9_.]{1,60}$/, 'name')
        .replace(/^AL_/, '')
        .replace(/\.Active$/, '');
      if (HIDDEN.test(t)) throw new Error('not available: ' + name);

      const aoi = AOIS.find((a) => a.name === t);
      if (aoi) {
        return JSON.stringify({desc: aoi.desc, params: aoi.params, rungs: aoi.rungs}, null, 1);
      }

      const al = ALARM[t];
      const base = t.split('.')[0];
      const re = new RegExp(`\\b${base}\\b`);
      const used = CONTROL.filter((r) => re.test(r.code))
        .slice(0, 60)
        .map((r) => `[${r.routine}] ${r.what}: ${r.code}`);
      const alarmLine = al
        ? [
            `Alarm ${t} (${al.cls}, priority ${al.pri}): "${al.desc}" when ${al.when}, after ${al.delay} ms`,
          ]
        : [];
      return [...alarmLine, ...used].join('\n') || 'Nothing uses ' + name;
    },
  },

  propose_fix: {
    desc:
      'Propose ONE controller command that fixes or eases the root cause, for a person to approve on the Report screen. Use it only after your conclusion, and only when a command helps; hardware faults still need a technician. Commands: ' +
      Object.entries(FIXES)
        .map(([k, f]) => `${k} (${f.what}; ${f.values.join(' or ')})`)
        .join(', ') +
      `. Refused when confidence is low, when the "clears" alarm is not active, while the same command waits for approval, and for Op_Reset while the cause alarm is still active. A person must approve within ${EXPIRE_MIN} minutes; the gateway then writes it and checks that the "clears" alarm clears. You never write to the controller.`,
    args: {
      id: ['string', 'Incident id'],
      command: ['string', 'One command from the list'],
      value: ['boolean', 'Value to write'],
      clears: ['string', 'The alarm this should clear, such as SWBI_Dead (the name in incident_alarms)'],
      cause_alarm: ['string', 'The alarm of the root cause. Required for Op_Reset: it must have cleared, unless it is the "clears" alarm itself (a latch such as FailRun that only a reset clears, with no other alarm for its cause)'],
      cause: ['string', 'The root cause and why this command helps, for the operator'],
      evidence: ['string', 'The evidence: times, alarms, values, logic'],
      confidence: ['string', 'high or medium'],
    },
    required: ['id', 'command', 'value', 'clears', 'cause', 'evidence', 'confidence'],
    run: (args) => {
      const {fix, value, cause_alarm} = checkFix(args);
      const id = ok(args.id, ID, 'id');
      window(id); // the incident exists
      // seen in testing: a fix for an alarm that was not active was reported as "cleared"
      if (alarmOn(args.clears) !== true) {
        throw new Error(`refused: ${args.clears} is not active, so there is nothing for this fix to clear`);
      }
      // the latch alarm itself (FailRun, FailStart) clears only on reset: it cannot be the cause that must clear first
      if (cause_alarm && cause_alarm !== args.clears && alarmOn(cause_alarm) !== false) {
        throw new Error(
          `refused: ${cause_alarm} is still active (or was never stored). A reset would not hold: fix the cause first.`,
        );
      }
      const waiting = rows(
        psql(
          `select id from rca_fixes where tag=${quote(args.command)} and status='proposed' and proposed_at > now() - interval '${EXPIRE_MIN} minutes'`,
        ),
      );
      if (waiting.length) throw new Error(`refused: fix ${waiting[0]} for ${args.command} already waits for approval`);
      const a = ALARM[args.clears];
      const undo = fix.pulse
        ? 'Nothing to undo: the command clears itself.'
        : `Write ${value ? 0 : 1} to ${args.command}, as a new approved fix.`;
      const fixId = rows(
        psql(
          `insert into rca_fixes(report_id,tag,value,action,clears,expected,cause_alarm,cause,evidence,confidence,undo) values(${id},${quote(args.command)},${value},${quote(`${fix.what}: write ${value ? 1 : 0}`)},${quote(args.clears)},${quote(`"${a.desc}" clears`)},${cause_alarm ? quote(cause_alarm) : 'null'},${quote(args.cause)},${quote(args.evidence)},${quote(args.confidence)},${quote(undo)}) returning id`,
          true,
        ),
      )[0];
      return `Fix ${fixId} waits for approval on the Report screen (expires in ${EXPIRE_MIN} minutes). Nothing has been written to the controller. The operator sees: ${fix.what}: write ${value ? 1 : 0}. Expected: "${a.desc}" clears. Undo: ${undo}`;
    },
  },

  rules_answer: {
    desc: "The fixed rules' report on an incident. Write your own conclusion first and pass it here: the answer is given only then.",
    args: {
      id: ['string', 'Incident id'],
      my_conclusion: ['string', 'Your conclusion: root cause, chain and confidence'],
    },
    required: ['id', 'my_conclusion'],
    run: ({id, my_conclusion}) => {
      if (typeof my_conclusion !== 'string' || my_conclusion.trim().length < 200) {
        throw new Error('write your full conclusion first (200 characters or more)');
      }
      return psql(
        `select headline, confidence, followed from rca_reports where id=${ok(id, ID, 'id')}`,
      );
    },
  },
};

// the MCP description of one tool
const tool = (name) => ({
  name,
  description: TOOLS[name].desc,
  inputSchema: {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(TOOLS[name].args).map(([k, [type, description]]) => [
        k,
        type === 'array' ? {type, items: {type: 'string'}, description} : {type, description},
      ]),
    ),
    required: TOOLS[name].required || [],
  },
});

/* ---------- Self-check (no database) ---------- */

if (process.argv.includes('--check')) {
  for (const r of CONTROL) assert.ok(!HIDDEN.test(r.code), r.what);
  assert.ok(
    CONTROL.length > 500 && CONTROL.some((r) => r.code.includes('A_Loop(LOOP_SECP')),
    'control logic is there',
  );
  assert.ok(!JSON.stringify(TOPOLOGY.nodes).includes('Sim_'));

  const logic = (n) => TOOLS.control_logic.run({name: n});
  assert.match(logic('AL_HALL_TempDiff'), /Data hall sensors disagree/);
  assert.match(logic('HALL_Temp'), /A_Loop/);
  assert.match(logic('A_Motor'), /rungs/);
  for (const bad of ['Sim_Leak', 'P_Temp', 'Sim_Enable']) {
    assert.throws(() => logic(bad), /not available/);
  }

  const day = {start: '2026-01-01 00:00:00', end: '2026-01-01 01:00:00'};
  assert.throws(
    () => TOOLS.read_values.run({paths: ['plc/site/sim_enable'], ...day}),
    /not available/,
  );
  assert.throws(() => TOOLS.incident_alarms.run({id: '1; drop table x'}), /not accepted/);
  // a string list is read too
  assert.throws(
    () => TOOLS.read_values.run({paths: 'plc/hall/hall_temp, plc/site/sim_enable', ...day}),
    /not available/,
  );
  assert.throws(
    () => TOOLS.rules_answer.run({id: '1', my_conclusion: 'short'}),
    /conclusion first/,
  );

  // seen in scoring: a step 0.5 s after a kept value, then no change for minutes. The step must survive thinning
  assert.deepEqual(
    thin(
      [
        [0, 's', 70],
        [500, 's', 25],
        [380000, 's', 100],
      ],
      30000,
    ).map((r) => r[2]),
    [70, 25, 100],
  );
  assert.equal(
    thin(
      [...Array(100)].map((_, i) => [i * 1000, 's', i]),
      30000,
    ).length,
    5,
  );

  assert.deepEqual(gaps([10, 11, 200, 201], 0, 230e3), [
    [11, 200],
  ]);
  assert.deepEqual(gaps([], 0, 120e3), [[0, 120]]);
  // fixes: only the allowed commands, never a simulation tag, never on low confidence, a reset only with its cause
  const fix = {command: 'Op_GENI_ManualStart', value: true, clears: 'SWBI_Dead', cause: 'x'.repeat(20), evidence: 'y'.repeat(20), confidence: 'high'};
  assert.equal(checkFix(fix).value, true);
  assert.equal(checkFix({...fix, value: 'false'}).value, false);
  for (const command of ['Sim_Leak', 'Sim_Enable', 'Op_Ack', 'O_CH_Run', 'P_Sim']) {
    assert.throws(() => checkFix({...fix, command}), /not allowed/);
  }
  assert.throws(() => checkFix({...fix, confidence: 'low'}), /confidence/);
  assert.throws(() => checkFix({...fix, clears: 'Nothing'}), /not an alarm/);
  assert.throws(() => checkFix({...fix, command: 'Op_Reset'}), /cause_alarm/);
  assert.throws(() => checkFix({...fix, command: 'Op_Reset', cause_alarm: 'CHWP_FailRun', value: false}), /accepts only/);
  assert.equal(checkFix({...fix, command: 'Op_Reset', cause_alarm: 'CHWP_FailRun'}).cause_alarm, 'CHWP_FailRun');
  assert.throws(() => checkFix({...fix, evidence: 'short'}), /evidence/);
  assert.equal(quote("a'b"), "'a''b'");
  assert.ok(!HIDDEN.test(JSON.stringify(FIXES)) && !HIDDEN.test(tool('propose_fix').description));

  assert.match(describe('plc/hall/hall_tempc'), /used for control/);
  assert.match(describe('plc/hall/ai_hall_tempa/pv'), /sensor A.*\(pv\)/);
  assert.match(TOOLS.connections.run({component: 'CH'}), /SWBM/);
  assert.match(TOOLS.connections.run({component: 'CHWP'}), /fed by .*ET \(Expansion tank\)/);
  assert.match(TOOLS.equipment_notes.run({component: 'CH'}), /failureModes/);
  assert.ok(
    Object.keys(TOOLS).every((n) => tool(n).inputSchema.required.every((r) => r in TOOLS[n].args)),
  );

  console.log(
    `ok: ${Object.keys(TOOLS).length} tools, ${CONTROL.length} control rungs, no simulation exposed`,
  );
  process.exit(0);
}

/* ---------- MCP over stdio: one JSON-RPC message per line ---------- */

const send = (m) => process.stdout.write(JSON.stringify({jsonrpc: '2.0', ...m}) + '\n');
const text = (id, text, isError) =>
  send({id, result: {content: [{type: 'text', text}], ...(isError && {isError})}});

createInterface({input: process.stdin}).on('line', (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    return send({id: null, error: {code: -32700, message: 'parse error'}});
  }
  if (m.id === undefined) return; // notifications need no answer

  const {method, params = {}} = m;

  if (method === 'initialize') {
    return send({
      id: m.id,
      result: {
        protocolVersion: params.protocolVersion || '2025-06-18',
        capabilities: {tools: {}},
        serverInfo: {name: 'roottrace', version: '1.0.0'},
      },
    });
  }
  if (method === 'ping') return send({id: m.id, result: {}});
  if (method === 'tools/list') {
    return send({id: m.id, result: {tools: Object.keys(TOOLS).map(tool)}});
  }

  if (method === 'tools/call') {
    const t = TOOLS[params.name];
    if (!t) {
      return send({id: m.id, error: {code: -32602, message: 'unknown tool ' + params.name}});
    }
    const args = params.arguments || {};
    const missing = (t.required || []).filter((k) => args[k] === undefined);
    if (missing.length) {
      const list = missing.map((k) => `${k} (${t.args[k][1]})`).join(', ');
      return text(m.id, `missing: ${list}. Arguments: ${Object.keys(t.args).join(', ')}`, true);
    }
    try {
      return text(m.id, t.run(args));
    } catch (e) {
      return text(m.id, String(e.stderr || e.message).trim(), true);
    }
  }

  send({id: m.id, error: {code: -32601, message: 'unknown method ' + method}});
});
