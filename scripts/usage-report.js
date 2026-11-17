const fs=require('fs'),path=require('path');
const root=process.argv[2];
function walk(d){let r=[];for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())r=r.concat(walk(p));else if(e.name.endsWith('.jsonl'))r.push(p)}return r}
const rows=[];
for(const f of walk(root)){
 const seen=new Set();let t={i:0,cr:0,cw:0,o:0},n=0,tools={},first=null,last=null,models={};
 for(const l of fs.readFileSync(f,'utf8').split('\n')){if(!l)continue;let d;try{d=JSON.parse(l)}catch{continue}
  if(d.timestamp){first=first||d.timestamp;last=d.timestamp}
  const m=d.message;if(!m||typeof m!=='object')continue;
  if(m.usage&&d.type==='assistant'){const k=(m.id||'')+'|'+JSON.stringify(m.usage);if(seen.has(k))continue;seen.add(k);const u=m.usage;n++;t.i+=u.input_tokens||0;t.cr+=u.cache_read_input_tokens||0;t.cw+=u.cache_creation_input_tokens||0;t.o+=u.output_tokens||0;models[m.model]=(models[m.model]||0)+1}
  if(Array.isArray(m.content))for(const c of m.content)if(c.type==='tool_use'){const nm=c.name.replace(/^mcp__([^_]+(?:_[^_]+)*?)__/,'mcp:$1:');tools[nm]=(tools[nm]||0)+1}
 }
 const eff=t.i+t.cr*0.1+t.cw*2+t.o*5;
 rows.push({f:path.relative(root,f).slice(-60),sub:f.includes('subagents'),n,eff:Math.round(eff),cr:t.cr,cw:t.cw,o:t.o,first,last,tools,models});
}
rows.sort((a,b)=>b.eff-a.eff);
console.log('total sessions',rows.length,'total eff',rows.reduce((a,r)=>a+r.eff,0));
for(const r of rows.slice(0,15))console.log(JSON.stringify(r));
