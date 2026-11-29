"""Independent re-computation with pandas from the original Excel file; compares to the JS engine."""
import pandas as pd, json, subprocess, sys, os
here=os.path.dirname(os.path.abspath(__file__))
xl=sys.argv[1]
x=pd.ExcelFile(xl)
B=x.parse('Brands');I=x.parse('Sponsor interactions');Q=x.parse('Brand qualification');O=x.parse('Partner opportunities');H=x.parse('Opportunity history');T=x.parse('Targets')
I=I.drop_duplicates('interaction_id');Q=Q.drop_duplicates('history_id');H=H.drop_duplicates('history_id')
dates=['2025-01-31','2025-02-15','2025-03-01','2025-03-15','2025-04-01','2025-04-11','2025-04-20']
eng=json.loads(subprocess.check_output(['node',os.path.join(here,'engine_dump.js')]+dates))
fails=0
for d in dates:
    c=pd.Timestamp(d+' 23:59:59')
    i=I[I.occurred_at<=c]; q=Q[Q.effective_at<=c].sort_values('effective_at').groupby('brand_id').tail(1)
    o=O[O.created_at<=c]; h=H[H.effective_at<=c].sort_values('effective_at').groupby('opportunity_id').tail(1)
    h=h[h.opportunity_id.isin(o.opportunity_id)].merge(O[['opportunity_id','support_type','sponsor_campaign_id']],on='opportunity_id')
    t=T[T.effective_at<=c].sort_values('effective_at').tail(1)
    conf=h[h.stage=='partner_confirmed']; opn=h[h.stage.isin(['prospecting','contacted','proposal_sent','negotiating'])]
    touch=i[i.event_type.isin(['outreach_sent','introduction_received','web_inbound'])]
    exp={'confirmed':len(conf),'confirmed_value':int(conf.confirmed_value_inr.sum()),'confirmed_cash':int(conf[conf.support_type=='cash'].confirmed_value_inr.sum()),
         'qualified':int((q.qualification_status=='qualified').sum()),'open_opps':len(opn),'open_pipeline':int(opn.proposed_value_inr.sum()),'interactions':len(i),
         'goal_partnerships':int(t.confirmed_partnerships_goal.iloc[0]) if len(t) else None,'goal_qualified':int(t.qualified_brands_goal.iloc[0]) if len(t) else None}
    fun={'researched':int((B.created_at<=c).sum()),'touched':touch.brand_id.nunique(),'replied':i[i.event_type=='replied'].brand_id.nunique(),'positive':i[i.outcome=='positive'].brand_id.nunique(),'meeting':i[i.event_type=='meeting_held'].brand_id.nunique(),'qualified':exp['qualified'],'opportunity':h.brand_id.nunique(),'confirmed':conf.brand_id.nunique()}
    camp={}
    for cid in sorted(O.sponsor_campaign_id.unique()):
        ci=i[i.sponsor_campaign_id==cid]; co=h[h.sponsor_campaign_id==cid]; cc=co[co.stage=='partner_confirmed']
        camp[cid]=[ci[ci.event_type.isin(['outreach_sent','introduction_received','web_inbound'])].brand_id.nunique(),ci[ci.event_type=='replied'].brand_id.nunique(),int(((q.sponsor_campaign_id==cid)&(q.qualification_status=='qualified')).sum()),len(co),len(cc),int(cc.confirmed_value_inr.sum())]
    e=eng[d]; bad=[]
    for k,v in exp.items():
        if e[k]!=v: bad.append(f'{k}: engine {e[k]} vs pandas {v}')
    for k,v in fun.items():
        if e['funnel'][k]!=v: bad.append(f'funnel.{k}: engine {e["funnel"][k]} vs pandas {v}')
    for k,v in camp.items():
        if e['camp'][k]!=v: bad.append(f'{k}: engine {e["camp"][k]} vs pandas {v}')
    fails+=len(bad)
    print(d,'OK' if not bad else 'MISMATCH', f"confirmed={exp['confirmed']} value={exp['confirmed_value']} qualified={exp['qualified']} open={exp['open_opps']}", *bad, sep='\n  ' if bad else ' ')
print('\nALL CHECKS PASSED' if not fails else f'\n{fails} MISMATCHES'); sys.exit(1 if fails else 0)
