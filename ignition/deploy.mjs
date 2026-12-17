// Pushes the generated project to a running gateway over the 8.3 REST API: no volume copy, no restart.
// Usage: IGNITION_API_TOKEN=deploy:<key> [IGNITION_URL=http://localhost:8080] node ignition/deploy.mjs [--check|--remote]
//   --check   zips and reads from the gateway (project list); writes nothing
//   --remote  allow a gateway that is not on this computer (it replaces the project there)
// The token is made by setup.sh from IGNITION_API_KEY in .env. Tags and config resources still come from setup.sh.
import {execFileSync} from 'node:child_process';
import {readFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const base=(process.env.IGNITION_URL||'http://localhost:8080').replace(/\/$/,'');
const url=base+'/data/api/v1';
const token=process.env.IGNITION_API_TOKEN;
const check=process.argv.includes('--check');
const src=join(dirname(fileURLToPath(import.meta.url)),'gateway/projects/roottrace');
const fail=msg=>{console.error(msg);process.exit(1)};

if(!/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base)&&!process.argv.includes('--remote'))
  fail(`${base} is not on this computer: it would replace the project there. Add --remote to confirm.`);
const zip=join(mkdtempSync(join(tmpdir(),'deploy-')),'roottrace.zip');
execFileSync('zip',['-qr',zip,'.'],{cwd:src});
console.log(`zipped ${src} (${readFileSync(zip).length} bytes)`);
if(!token) fail('set IGNITION_API_TOKEN=deploy:<IGNITION_API_KEY from .env>');

const call=async(method,path,body,type)=>{
  const r=await fetch(url+path,{method,body,headers:{'X-Ignition-API-Token':token,...(type&&{'Content-Type':type})}});
  const t=await r.text();
  console.log(method,path,r.status,t.slice(0,160).replace(/\s+/g,' '));
  if(r.status===401) fail('401: token not known. Is IGNITION_API_KEY in .env and the setup service re-run?');
  if(r.status===403) fail('403: token has no API permission. Run build.mjs and re-run setup (security-properties).');
  if(!r.ok) fail(`${method} ${path} failed`);
};
await call('GET','/projects/names');
if(check){console.log('ok: gateway reachable, token accepted, nothing written');process.exit(0);}
await call('POST','/projects/import/roottrace?overwrite=true',readFileSync(zip),'application/zip');
await call('POST','/scan/projects');
