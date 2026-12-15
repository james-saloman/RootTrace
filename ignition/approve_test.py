"""Runs the approval script of the generated FixConfirm popup against a fake `system`, and checks every refusal.

  python3 ignition/approve_test.py      after node ignition/build.mjs; must print ok

The script is Jython on the gateway. It uses nothing that differs in Python 3. This checks its logic, not Ignition.
"""
import json
from pathlib import Path
from types import SimpleNamespace as NS

VIEW = Path(__file__).parent / 'gateway/projects/roottrace/com.inductiveautomation.perspective/views/FixConfirm/view.json'


def scripts(x):
    for k, v in (x.items() if isinstance(x, dict) else enumerate(x) if isinstance(x, list) else ()):
        if k == 'script' and 'writeBlocking' in v:
            yield v
        else:
            yield from scripts(v)


[SCRIPT] = scripts(json.loads(VIEW.read_text()))
code = {}
exec('def approve(self, system):\n' + SCRIPT, code)


def run(user='op', password='pw', fid=7, roles=('Administrator',), row={}, alarms={}, claimed=1, write_ok=True, db_down=False, session=('Administrator',)):
    """alarms: name -> (value, quality good). Returns what was written to tags and to the fix row, and the message."""
    fix = dict(tag='Op_Reset', value=True, cause='CHWP_Fault', status='proposed', fresh=True, clears='CHWP_FailRun') | row
    state = {'CHWP_FailRun': (True, True), 'CHWP_Fault': (False, True)} | alarms
    got = NS(writes=[], statuses=[], closed=False)
    auth = NS(authenticated=session is not None, user=NS(roles=list(session or ())))
    me = NS(session=NS(props=NS(auth=auth)), view=NS(custom=NS(user=user, password=password, msg=''), params=NS(fix=fid)))

    def read(paths):
        value, good = state[paths[0].split('/AL_')[1].split('/')[0]]
        return [NS(value=value, quality=NS(isGood=lambda: good))]

    def query(sql, args, db):
        if db_down:
            raise Exception('database is down')
        return [[fix[k] for k in ('tag', 'value', 'cause', 'status', 'fresh', 'clears')]]

    def update(sql, args, db):
        if "status='approved'" in sql:
            got.statuses += ['approved'] * claimed
            return claimed
        got.statuses.append("applied" if "status='applied'" in sql else args[0])
        return 1

    def write(paths, values):
        got.writes.append((paths[0], values[0]))
        return [NS(isGood=lambda: write_ok)]

    system = NS(security=NS(getUserRoles=lambda u, p, source: list(roles) if p == 'pw' else None),
                db=NS(runPrepQuery=query, runPrepUpdate=update),
                tag=NS(readBlocking=read, writeBlocking=write),
                perspective=NS(closePopup=lambda name: setattr(got, 'closed', True)))
    code['approve'](me, system)
    assert me.view.custom.password == '' or not password, 'the password stays in the popup'
    got.msg = me.view.custom.msg
    return got


def refused(want_statuses, part, **case):
    got = run(**case)
    assert got.writes == [] and got.statuses == want_statuses and part in got.msg and not got.closed, (case, vars(got))


# sign-in: nothing is written, and the fix is left waiting
refused([], 'Wrong user name', password='nope')
refused([], 'user name: 2 characters, password: 0', password='')
refused([], 'user name: 0 characters, password: 2', user='')
refused([], 'Wrong user name', roles=('Operator',))
refused([], 'not signed in', session=None)
refused([], 'not signed in', session=('Operator',))
refused([], 'No fix was passed', fid=0)
refused([], 'no longer waits', row={'status': 'applied'})
# checks on the fix itself
refused(['expired'], 'Expired', row={'fresh': False})
refused(['refused'], 'not in the allowed list', row={'tag': 'Sim_Leak'})
refused(['refused'], 'not in the allowed list', row={'value': False})          # a reset may only write 1
refused(['refused'], 'is not active', alarms={'CHWP_FailRun': (False, True)})
refused(['refused'], 'is not active', alarms={'CHWP_FailRun': (True, False)})  # cannot be read
refused(['refused'], 'is not active', row={'clears': 'Nothing'})
refused(['refused'], 'would not hold', alarms={'CHWP_Fault': (True, True)})
refused(['refused'], 'would not hold', alarms={'CHWP_Fault': (False, False)})
refused([], 'database is down', db_down=True)
refused([], '', claimed=0)                                                     # someone else decided it first

# one write, only of the proposed value
ok = run()
assert ok.writes == [('[default]PLC/Site/Op_Reset', True)] and ok.statuses == ['approved', 'applied'] and ok.closed, vars(ok)
# a latch alarm that names itself as the cause may be reset while active
assert run(row={'cause': 'CHWP_FailRun'}).statuses == ['approved', 'applied']
# a failed write is recorded and not retried
bad = run(write_ok=False)
assert len(bad.writes) == 1 and bad.statuses == ['approved', 'failed'] and not bad.closed, vars(bad)

print('ok: the approval script refuses every bad case and writes once')
