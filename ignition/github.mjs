// Tells GitHub about a critical incident, so .github/workflows/critical-incident.yml opens an issue for it.
//   node ignition/github.mjs --check   no network: check the payload and the request, with a stand-in for fetch
// report.mjs --watch calls dispatch(). It sends one "repository_dispatch" event with the incident report attached.
// The workflow writes the issue with its own built-in token, so this file only needs permission to send the event.
// It never throws: a GitHub problem must not stop the Report screen from updating.
import assert from 'node:assert/strict';

// GitHub accepts at most 10 top-level properties and about 65 KB in client_payload
const CAP = {headline: 200, confidence: 200, data_window: 200, summary: 4000, advice: 8000, followed: 8000, analysis: 20000, fixes: 4000};
// a zero-width space after "@" so text from the agent cannot notify anyone
const cut = (text, max) => {
  const s = String(text ?? '').replace(/@/g, '@\u200b');
  return s.length > max ? s.slice(0, max - 20) + '\n[shortened]' : s;
};

// the report row of report.mjs, as the flat payload the workflow reads
export function payload(row) {
  return {
    report_id: String(row.id),
    state: row.state,
    ...Object.fromEntries(Object.entries(CAP).map(([k, max]) => [k, cut(row[k], max)])),
  };
}

// event: 'critical-incident' (open the issue) or 'incident-ended' (comment on it). Returns true when GitHub accepted it
export async function dispatch(event, row, {repo, token, fetch = globalThis.fetch, log = console.error}) {
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'roottrace-report',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({event_type: event, client_payload: payload(row)}),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 204) return true;
    log(`GitHub refused the ${event} event for incident ${row.id}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  } catch (e) {
    log(`Cannot reach GitHub for incident ${row.id}: ${e.message}`);
  }
  return false;
}

/* ---------- check ---------- */
if (process.argv[1]?.endsWith('github.mjs') && process.argv.includes('--check')) {
  const row = {id: 1767254400000, state: 'Active', started: '2026-01-01 08:00:00', headline: 'Utility A lost',
    confidence: 'HIGH: every event is explained', data_window: 'Alarms from a to b UTC', summary: 's'.repeat(9000),
    advice: 'a'.repeat(50000), followed: 'f'.repeat(50000), analysis: 'x'.repeat(50000) + ' @someone', fixes: 'p'.repeat(9000), timeline: '[]'};
  const p = payload(row);
  assert.ok(Object.keys(p).length <= 10, 'at most 10 properties');
  assert.ok(JSON.stringify({event_type: 'x', client_payload: p}).length < 65000, 'payload under 65 KB');
  assert.equal(p.report_id, '1767254400000');
  assert.ok(!('timeline' in p), 'the timeline is not sent');
  assert.ok(p.summary.endsWith('[shortened]'));
  assert.ok(!/@(?!\u200b)/.test(payload({...row, analysis: 'ask @someone'}).analysis), 'no live @mentions');
  assert.equal(Object.keys(p).length, 10, 'uses all ten properties');

  const calls = [];
  const ok = await dispatch('critical-incident', row, {repo: 'o/r', token: 'tok', fetch: async (url, init) => (calls.push([url, init]), {status: 204})});
  assert.equal(ok, true);
  assert.equal(calls[0][0], 'https://api.github.com/repos/o/r/dispatches');
  assert.equal(calls[0][1].method, 'POST');
  assert.equal(calls[0][1].headers.Authorization, 'Bearer tok');
  const body = JSON.parse(calls[0][1].body);
  assert.equal(body.event_type, 'critical-incident');
  assert.equal(body.client_payload.headline, 'Utility A lost');

  const silent = () => {};
  assert.equal(await dispatch('critical-incident', row, {repo: 'o/r', token: 't', log: silent, fetch: async () => ({status: 403, text: async () => 'no'})}), false, 'a refusal is not a success');
  assert.equal(await dispatch('critical-incident', row, {repo: 'o/r', token: 't', log: silent, fetch: async () => { throw new Error('offline'); }}), false, 'a network error does not throw');
  console.log('ok: payload within GitHub limits, request built correctly, failures do not throw');
}
