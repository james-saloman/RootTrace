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
 const blocks=Object.fromEntries(p.aois.map(a=>[a.name,a.rungs?(rungs=>(s,inst)=>rungs.forEach((r,i)=>{at={name:a.name,i,inst};run(r,true,s)}))(a.rungs.map(([,t])=>parse(t))):compileSt(a.st)]));
 const paths=new Map(),split=path=>paths.get(path)||paths.set(path,[...path.matchAll(/\w+|\[(\w+)\]/g)].map(m=>m[1]===undefined?{k:m[0]}:/^\d+$/.test(m[1])?{k:+m[1]}:{index:m[1]})).get(path);
 const ref=(path,s)=>{const parts=split(path);let o=s;for(let i=0;;i++){const k=parts[i].index?s[parts[i].index]:parts[i].k;if(i===parts.length-1)return[o,k];o=o[k]}};
 const get=(x,s)=>{if(x==='S:FS')return firstScan;if(/^-?[\d.]+$/.test(x))return +x;const [o,k]=ref(x,s);assert.ok(o&&k in o,'bad operand '+x);return o[k]},set=(x,v,s)=>{const [o,k]=ref(x,s);o[k]=v;onWrite?.(at?.inst?`${at.inst}.${x}`:x,at)};
 function run(list,on,s){for(const x of list){
   if(x.legs){on=x.legs.map(l=>run(l,on,s)).some(Boolean);continue}
   const {op,a}=x,v=i=>get(a[i],s);
   if(op==='XIC')on=on&&!!v(0);else if(op==='XIO')on=on&&!v(0);
   else if(op==='OTE')set(a[0],+on,s);else if(op==='OTL'){if(on)set(a[0],1,s)}else if(op==='OTU'){if(on)set(a[0],0,s)}
   else if(op==='TON'){const t=v(0);t.ACC=on?Math.min(t.PRE,t.ACC+100):0;t.DN=on&&t.ACC>=t.PRE}
   else if(op==='ONS'){const was=v(0);set(a[0],+on,s);on=on&&!was}
   else if(op==='GRT')on=on&&v(0)>v(1);else if(op==='GEQ')on=on&&v(0)>=v(1);else if(op==='LES')on=on&&v(0)<v(1);else if(op==='LEQ')on=on&&v(0)<=v(1);else if(op==='EQU')on=on&&v(0)===v(1);else if(op==='NEQ')on=on&&v(0)!==v(1);
   else if(aoiOf[op]){if(!on)continue;const inst=v(0),req=aoiOf[op].params.filter(y=>y[4].req);
    req.forEach(([n,,usage],i)=>{if(usage==='in')inst[n]=v(i+1)});const caller=at;blocks[op](inst,a[0]);at=caller;req.forEach(([n,,usage],i)=>{if(usage==='out')set(a[i+1],inst[n],s)})}
   else if(on){if(op==='MOV'||op==='COP')set(a[1],v(0),s);else if(op==='ADD')set(a[2],v(0)+v(1),s);else if(op==='SUB')set(a[2],v(0)-v(1),s);else if(op==='ABS')set(a[1],Math.abs(v(0)),s);
    else if(op==='CLR')set(a[0],0,s);else if(op==='RES'){const t=v(0);t.ACC=0;t.DN=false}else if(op==='GSV')set(a[3],++clock,s);else if(op==='JSR')routines[a[0]]();else assert.fail('interpreter: '+op)}}
  return on}
 for(const prog of p.programs)for(const r of prog.routines){
  if(r.rungs){const rungs=r.rungs.map(([,t])=>parse(t));routines[r.name]=()=>rungs.forEach((x,i)=>{at={name:r.name,i};run(x,true,g)})}
  else{const f=compileSt(r.st);routines[r.name]=()=>{at=undefined;f(g)}}}
 const scan=()=>{for(const prog of p.programs)routines[prog.main]();firstScan=false};
 return{s:g,scan}}
