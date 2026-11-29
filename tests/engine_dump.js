// prints engine metrics for given dates as JSON (used by verify.py)
const fs=require('fs'),path=require('path');
require(path.join(__dirname,'..','src','engine.js'));
const raw=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data.json')));
const db=Engine.build(raw,[]); const out={};
for(const d of process.argv.slice(2)){const S=Engine.snapshot(db,d);
 out[d]={confirmed:S.kpi.confirmed_partnerships,confirmed_value:S.kpi.confirmed_value_inr,confirmed_cash:S.kpi.confirmed_cash_inr,qualified:S.kpi.qualified_brands,open_opps:S.kpi.open_opps,open_pipeline:S.kpi.open_pipeline_inr,interactions:S.kpi.interactions,
  funnel:Object.fromEntries(S.funnel.map(f=>[f.key,f.n])),goal_partnerships:S.kpi.partnerships_goal,goal_qualified:S.kpi.qualified_goal,
  camp:Object.fromEntries(S.campaigns.map(c=>[c.sponsor_campaign_id,[c.brands_touched,c.brands_replied,c.qualified_brands,c.opps,c.confirmed,c.confirmed_value_inr]]))};}
console.log(JSON.stringify(out));
