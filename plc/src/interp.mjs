// Stand-in interpreter for this demonstration program: one scan() = one 100 ms task. It is NOT a Logix runtime.
import assert from 'node:assert/strict';

export const ST_WORDS=new Set('IF THEN ELSIF ELSE END_IF AND OR NOT'.split(' '));
export const noComments=st=>st.replace(/\/\/.*/g,'');
// identifiers become s.name, so no `with` (it is very slow)
const compileSt=st=>new Function('s',noComments(st).replace(/(?<![\w.])[A-Za-z_]\w*/g,n=>ST_WORDS.has(n)?n:'s.'+n).replace(/:=/g,'=').replace(/\bEND_IF\s*;/g,'}').replace(/\bELSIF\b([\s\S]*?)\bTHEN\b/g,'}else if($1){').replace(/\bIF\b([\s\S]*?)\bTHEN\b/g,'if($1){')
 .replace(/\bELSE\b/g,'}else{').replace(/\bAND\b/g,'&&').replace(/\bOR\b/g,'||').replace(/\bNOT\b/g,'!'));
export const parse=text=>{let i=0;const series=()=>{const out=[];while(i<text.length&&!',];'.includes(text[i])){
   if(text[i]==='['){i++;const legs=[series()];while(text[i]===','){i++;legs.push(series())}i++;out.push({legs})}
   else{const open=text.indexOf('(',i),close=text.indexOf(')',open);out.push({op:text.slice(i,open),a:text.slice(open+1,close).split(',')});i=close+1}}return out};
 return series()};
// block instances start at zero (worst case after import): the Init routine must set them
// onWrite(path, at): called for every Ladder write; at = {name: routine or block, i: rung number}
export function load(p,{saved,onWrite}={}){
 const aoiOf=Object.fromEntries((p.aois||[]).map(a=>[a.name,a]));
 const blank=(type,o={})=>{if(type==='TIMER')return{PRE:o.pre||0,ACC:0,DN:false};
  const a=aoiOf[type];if(a)return Object.fromEntries([...a.params.map(([n,t])=>[n,blank(t)]),...a.locals.map(([n,t])=>[n,blank(t)])]);
  const u=p.types.find(t=>t.name===type);if(u)return Object.fromEntries(u.members.map(([n,t])=>[n,blank(t)]));
  return Number(o.init||0)};
 const g=saved?structuredClone(saved):Object.fromEntries(p.tags.map(t=>[t.name,t.dim?Array.from({length:t.dim},()=>blank(t.type)):blank(t.type,t)]));
 let firstScan=!saved,clock=0,at;const routines={};
 // every rung is turned into functions once, at load: looking the text up again on each scan made the check take 10 minutes
 const accessor=x=>{if(x==='S:FS')return{get:()=>firstScan};if(/^-?[\d.]+$/.test(x)){const n=+x;return{get:()=>n}}
  const parts=[...x.matchAll(/\w+|\[(\w+)\]/g)].map(m=>m[1]===undefined?m[0]:/^\d+$/.test(m[1])?+m[1]:{index:m[1]}),last=parts.pop();
  const key=(part,s)=>typeof part==='object'?s[part.index]:part;
  const owner=s=>{let o=s;for(let i=0;i<parts.length;i++)o=o[key(parts[i],s)];return o};
  const full={};   // block instance -> the path onWrite reports, built once
  const report=()=>onWrite?.(at?.inst?full[at.inst]??=`${at.inst}.${x}`:x,at),missing=()=>assert.fail('bad operand '+x);
  // nearly every operand is `tag` or `tag.member`: direct access for those, as this is the hot path of the check
  if(!parts.length&&typeof last==='string')return{get:s=>{const v=s[last];if(v===undefined&&!(last in s))missing();return v},set:(v,s)=>{s[last]=v;report()}};
  if(parts.length===1&&typeof parts[0]==='string'&&typeof last==='string'){const[head]=parts;
   return{get:s=>{const o=s[head],v=o?.[last];if(v===undefined&&!(o&&last in o))missing();return v},set:(v,s)=>{s[head][last]=v;report()}}}
  return{get:s=>{const o=owner(s),k=key(last,s),v=o?.[k];if(v===undefined&&!(o&&k in o))missing();return v},
   set:(v,s)=>{owner(s)[key(last,s)]=v;report()}}};
 function compile(list){const steps=list.map(step);return(on,s)=>{for(let i=0;i<steps.length;i++)on=steps[i](on,s);return on}}
 const COMPARE={GRT:(x,y)=>x>y,GEQ:(x,y)=>x>=y,LES:(x,y)=>x<y,LEQ:(x,y)=>x<=y,EQU:(x,y)=>x===y,NEQ:(x,y)=>x!==y};
 function step(x){
  if(x.legs){const legs=x.legs.map(compile);return(on,s)=>{let any=false;for(let i=0;i<legs.length;i++)if(legs[i](on,s))any=true;return any}}
  const {op,a}=x,arg=a.map(y=>y==='?'||y===''?null:accessor(y)),[p0,p1,p2,p3]=arg;
  if(op==='XIC')return(on,s)=>on&&!!p0.get(s);
  if(op==='XIO')return(on,s)=>on&&!p0.get(s);
  if(op==='OTE')return(on,s)=>{p0.set(+on,s);return on};
  if(op==='OTL')return(on,s)=>{if(on)p0.set(1,s);return on};
  if(op==='OTU')return(on,s)=>{if(on)p0.set(0,s);return on};
  if(op==='TON')return(on,s)=>{const t=p0.get(s);t.ACC=on?Math.min(t.PRE,t.ACC+100):0;t.DN=on&&t.ACC>=t.PRE;return on};
  if(op==='ONS')return(on,s)=>{const was=p0.get(s);p0.set(+on,s);return on&&!was};
  const test=COMPARE[op];if(test)return(on,s)=>on&&test(p0.get(s),p1.get(s));
  if(aoiOf[op]){const req=aoiOf[op].params.filter(y=>y[4].req);
   return(on,s)=>{if(!on)return on;const inst=p0.get(s);
    for(let i=0;i<req.length;i++)if(req[i][2]==='in')inst[req[i][0]]=arg[i+1].get(s);
    const caller=at;blocks[op](inst,a[0]);at=caller;
    for(let i=0;i<req.length;i++)if(req[i][2]==='out')arg[i+1].set(inst[req[i][0]],s);
    return on}}
  const act={MOV:s=>p1.set(p0.get(s),s),COP:s=>p1.set(p0.get(s),s),ADD:s=>p2.set(p0.get(s)+p1.get(s),s),SUB:s=>p2.set(p0.get(s)-p1.get(s),s),
   ABS:s=>p1.set(Math.abs(p0.get(s)),s),CLR:s=>p0.set(0,s),RES:s=>{const t=p0.get(s);t.ACC=0;t.DN=false},GSV:s=>p3.set(++clock,s),JSR:()=>routines[a[0]]()}[op];
  return(on,s)=>{if(on){if(!act)assert.fail('interpreter: '+op);act(s)}return on}}
 const blocks=Object.fromEntries(p.aois.map(x=>{if(!x.rungs)return[x.name,compileSt(x.st)];
  const rungs=x.rungs.map(([,t])=>compile(parse(t)));return[x.name,(s,inst)=>{for(let i=0;i<rungs.length;i++){at={name:x.name,i,inst};rungs[i](true,s)}}]}));
 for(const prog of p.programs)for(const r of prog.routines){
  if(r.rungs){const rungs=r.rungs.map(([,t])=>compile(parse(t)));routines[r.name]=()=>{for(let i=0;i<rungs.length;i++){at={name:r.name,i};rungs[i](true,g)}}}
  else{const f=compileSt(r.st);routines[r.name]=()=>{at=undefined;f(g)}}}
 const scan=()=>{for(const prog of p.programs)routines[prog.main]();firstScan=false};
 return{s:g,scan}}
