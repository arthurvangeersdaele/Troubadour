"""Second stage of the Sound finder's listener: ambiance or event, learned on the troubadour's own marks.
Usage: python3 stage2.py marks/*.json  (the files 'Download my answers' gives). Paste the printed JSON into S2 in
docs/sound-finder/index.html."""
import json,re,sys,numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
AMB=r'ambien|ambianc|atmos|background|backdrop|room ?tone|loop|field ?rec|soundscape|forest|night|rain|wind|ocean|sea|river|stream|waves|crowd|market|tavern|traffic|city|street|birds|crickets|insects|cave|drone|hum'
EVT=r'\bhit\b|impact|slam|knock|one ?shot|click|crash|bang|thud|swoosh|whoosh|punch|step\b|door|bell|shot|gunshot|explosion|scream|roar|growl|clang|sword|creak|splash|pop\b|beep|drop\b|stab|slash'
def kw(t):t=(t or '').lower();return (1 if re.search(AMB,t) else 0)-(1 if re.search(EVT,t) else 0)
def prior6(d):
    if d is None:return np.ones(4)
    k=2 if d<4 else 1.2 if d<10 else .7 if d<30 else .4 if d<120 else .2
    return np.array([1,1,1/np.sqrt(k),k])
def content(m):  # the model's own probabilities, before the length lean (marks of 30 Nov. were made with version 6)
    if m.get('pc'):return np.array(m['pc'])
    q=np.array(m['p'])/prior6(m.get('dur'));return q/q.sum()
FEATS=['dur','low','imp','p','kw']
def feat(m):
    q=content(m);F=m['F']
    # The words: the title, and the library's tags when the mark carries them (marks from 4 Dec. evening).
    return [np.log(max(m.get('dur') or 1,.3)),F['low'],np.log10(max(F['imp'],1)),np.log((q[3]+1e-3)/(q[2]+1e-3)),kw((m.get('title') or '')+' '+(m.get('tags') or ''))]
def shares(m):
    # From 2 Dec. a mark carries a blend (how much music, ambiance, event); before, one kind or a pair.
    b=m.get('blend')
    if b:return b.get('ambience',0),b.get('events',0)
    rs=(m.get('row') or '').split('+');return (1. if 'ambience' in rs else 0.)/max(1,len(rs)),(1. if 'events' in rs else 0.)/max(1,len(rs))
# Files in date order: a sound marked again keeps its latest mark.
# Everyone's answers first (marks/community, read back from GoatCounter), then Arthur's in date order: his own win.
ALL={};[ALL.update(json.load(open(f))) for f in sorted(sys.argv[1:],key=lambda f:('community' not in f,f))]
M=[m for m in ALL.values() if m.get('F') and m.get('p') and m.get('row')!='none' and sum(shares(m))>=.5]
# A sound in between counts for each kind by its share: it is given twice, weighted.
M=[dict(m,row=r,_w=w/(sum(shares(m)))) for m in M for r,w in zip(['ambience','events'],shares(m)) if w>0]
y=np.array([m['row']=='events' for m in M]);X=np.array([feat(m) for m in M]);W=np.array([m.get('_w',1.) for m in M])
print('marks',len(M),'events',int(y.sum()),'kw alone acc (sign)',np.mean((X[X[:,4]!=0,4]<0)==y[X[:,4]!=0]).round(2),'on',int((X[:,4]!=0).sum()))
mk=lambda:make_pipeline(StandardScaler(),LogisticRegression(C=.5))
for cols in [[0],[0,3],[0,1,2,3],[0,1,2,3,4],[0,4],[0,3,4]]:
    ok=0
    for i in range(len(y)):
        k=np.ones(len(y),bool);k[i]=False;c=mk().fit(X[k][:,cols],y[k],logisticregression__sample_weight=W[k]);ok+=c.predict(X[i:i+1,cols])[0]==y[i]
    print([FEATS[c] for c in cols],'leave-one-out',round(ok/len(y),3))
# 4 Dec. evening, 252 marks: the words help (leave-one-out 86.9 % without, 88.9 % with title and tags).
cols=[0,1,2,3,4];c=mk().fit(X[:,cols],y,logisticregression__sample_weight=W);s=c.steps[0][1];l=c.steps[1][1]
json.dump({'mu':np.round(s.mean_,5).tolist(),'sd':np.round(s.scale_,5).tolist(),'w':np.round(l.coef_[0],5).tolist(),'b':round(float(l.intercept_[0]),5),'n':len(M),'feats':[FEATS[i] for i in cols]},open(__import__('os').environ.get('ML','/tmp/ml')+'/stage2.json','w'))
print(json.dumps(json.load(open(__import__('os').environ.get('ML','/tmp/ml')+'/stage2.json'))))
