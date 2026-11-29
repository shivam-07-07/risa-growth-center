import pandas as pd, json, sys
x=pd.ExcelFile(sys.argv[1])
sheets={'event':'Event','targets':'Targets','brands':'Brands','contacts':'Sponsor contacts','campaigns':'Sponsor campaigns','interactions':'Sponsor interactions','qualification':'Brand qualification','opportunities':'Partner opportunities','opp_history':'Opportunity history','activations':'Sponsor activations'}
drop={'interactions':['summary'],}
out={}
for k,s in sheets.items():
    d=x.parse(s)
    for c in d.columns:
        if str(d[c].dtype).startswith('datetime'):
            d[c]=d[c].dt.strftime('%Y-%m-%dT%H:%M:%S')
    d=d.astype(object).where(pd.notna(d),None)
    cols=list(d.columns)
    out[k]={'cols':cols,'rows':d.values.tolist()}
# summaries text kept (small vocab) - fine
json.dump(out,open(sys.argv[2],'w'),separators=(',',':'),default=str)
print({k:len(v['rows']) for k,v in out.items()})
