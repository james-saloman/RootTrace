// The only controller writes an agent may propose (docs/plan.md phase 7). Nothing else can be proposed or approved.
// The agent proposes one with the propose_fix tool (mcp.mjs); a person approves it on the Report screen (screens.mjs),
// and only then does the gateway write it. report.mjs --watch then checks that the expected alarm cleared.
import {DEMO,ALARMS} from '../plc/src/demo.mjs';

export const folderName=comp=>comp.replace('-','_')||'Site';
export const APPROVER_ROLE='Administrator';   // approving a write needs a user with this gateway role, and their password
export const PROJECT='roottrace';   // the gateway project that holds the screens and the approval handler
export const HANDLER_NAME='approveFix';   // the gateway message handler that checks the approver and writes the tag (screens.mjs)
export const EXPIRE_MIN=5;   // an unapproved proposal expires; report.mjs uses the same number
// operator commands, except acknowledge (not a fix). Reset clears itself; the others hold until written back
export const FIXES=Object.fromEntries(DEMO.tags.filter(t=>t.kind==='command'&&t.type==='BOOL'&&t.fix!==false&&t.name!=='Op_Ack').map(t=>[t.name,{
 path:`PLC/${folderName(t.comp)}/${t.name}`,what:t.desc.replace(/\. Clears itself$/,''),pulse:t.name==='Op_Reset',
 values:t.name==='Op_Reset'?[true]:[true,false]}]));
// alarm id -> its Active tag, for the live check before a reset
export const ALARM_PATH=Object.fromEntries(ALARMS.map(a=>[a.id,`PLC/${folderName(a.comp)}/${a.tag}/Active`]));
