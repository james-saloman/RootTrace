// Read-only: compares the project on a running gateway (REST export) with ignition/gateway/projects/roottrace.
// Usage: IGNITION_API_TOKEN=deploy:<key> [IGNITION_URL=http://localhost:8080] node ignition/drift.mjs
// Prints the files that differ and exits 1; changes nothing. JSON is compared by content, not formatting.
import {execFileSync} from 'node:child_process';
import {readFileSync, readdirSync, mkdtempSync, writeFileSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';

const base=(process.env.IGNITION_URL||'http://localhost:8080').replace(/\/$/,'');
const token=process.env.IGNITION_API_TOKEN;
if(!token){console.error('set IGNITION_API_TOKEN=deploy:<IGNITION_API_KEY from .env>');process.exit(1)}
const r=await fetch(`${base}/data/api/v1/projects/export/roottrace`,{headers:{'X-Ignition-API-Token':token}});
if(!r.ok){console.error(`export failed: ${r.status}`);process.exit(1)}
const tmp=mkdtempSync(join(tmpdir(),'drift-'));
writeFileSync(join(tmp,'p.zip'),Buffer.from(await r.arrayBuffer()));
execFileSync('unzip',['-q',join(tmp,'p.zip'),'-d',join(tmp,'x')]);

const files=dir=>readdirSync(dir,{recursive:true}).filter(f=>statSync(join(dir,f)).isFile()).sort();
const src=join(dirname(fileURLToPath(import.meta.url)),'gateway/projects/roottrace');
const same=(f,a,b)=>f.endsWith('.json')?isDeepStrictEqual(JSON.parse(a),JSON.parse(b)):a.equals(b);
const A=files(join(tmp,'x')),B=files(src),bad=[];
for(const f of new Set([...A,...B])){
  if(!A.includes(f))bad.push(`only in repo:    ${f}`);
  else if(!B.includes(f))bad.push(`only on gateway: ${f}`);
  else if(!same(f,readFileSync(join(tmp,'x',f)),readFileSync(join(src,f))))bad.push(`differs:         ${f}`);
}
console.log(bad.length?bad.join('\n'):`ok: ${A.length} files match the repo`);
process.exit(bad.length?1:0);
