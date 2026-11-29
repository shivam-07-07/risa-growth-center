const fs=require('fs'); const path=require('path'); require(path.join(__dirname,'..','src','engine.js')); require(path.join(__dirname,'..','src','copilot.js'));
const raw=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data.json')));
let db=Engine.build(raw,[]); const cache={};
const pend=[];
const ctx={Engine, db:()=>db, asOf:()=> '2025-04-20', S:(d)=>cache[d]||(cache[d]=Engine.snapshot(db,d)), propose:(a)=>{pend.push(a);return {pending_id:'P'+pend.length,status:'awaiting_user_confirmation'}}};
const mem={};
const qs=process.argv.slice(2);
for(const q of qs){ const r=Copilot.offlineAnswer(ctx,q,mem); console.log('\nQ:',q,'\n'+r.text.slice(0,900),'\n[tools:',r.trace.map(t=>t.tool).join(','),']'); }
console.log('pending',JSON.stringify(pend));
