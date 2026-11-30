import json,glob,numpy as np,collections
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.metrics import balanced_accuracy_score,confusion_matrix
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
seen=set();R=[]
for f in sorted(glob.glob('/tmp/ml/feat*.jsonl'))+['/tmp/ml/mir.jsonl']:
    for l in open(f):
        if not l.strip():continue
        r=json.loads(l)
        if r['k'] in seen:continue
        seen.add(r['k']);R.append(r)
C=['mus','voi','amb','sfx']
FK=['flat','low','zsd','mod4','pulse','tonAct','tonRun','actF','imp','harm','sing','held']
def vec(r):
    F=r['F'];f=[F[k] for k in FK];f[FK.index('imp')]=np.log10(max(F['imp'],1));f[FK.index('held')]=min(F['held'],30)/30
    return r['D']+f
ok=lambda r:r.get('D') and r.get('F')
print('records',len(R),collections.Counter(r['src'] for r in R))
mk=lambda c=.3:make_pipeline(StandardScaler(),LogisticRegression(C=c,max_iter=4000))
def cvp(X,y,g,c=.3,w=None):
    P=np.zeros((len(y),len(set(y))))
    for tr,te in GroupKFold(5).split(X,y,g):
        m=mk(c);m.fit(X[tr],y[tr],logisticregression__sample_weight=None if w is None else w[tr]);P[te]=m.predict_proba(X[te])
    return P
# ---- type
L=[r for r in R if r.get('y') and ok(r)]
X=np.array([vec(r) for r in L]);y=np.array([C.index(r['y']) for r in L]);g=np.array([r['g'] for r in L]);src=np.array([r['src'] for r in L]);view=np.array([r['v'] for r in L])
cw=np.array([len(y)/(4*(y==c).sum()) for c in range(4)])[y]
print('type records',len(L),{c:int((y==i).sum()) for i,c in enumerate(C)})
for key in ['decLong','dec']:
    p=np.array([C.index(r[key]) for r in L]);print(f'RULES {key}: bal.acc {balanced_accuracy_score(y,p):.3f}\n{confusion_matrix(y,p)}')
for c in [.03,.1,.3,1]:
    P=cvp(X,y,g,c,cw);print(f'logreg C={c}: bal.acc {balanced_accuracy_score(y,P.argmax(1)):.3f}')
P=cvp(X,y,g,.3,cw);p=P.argmax(1);print(confusion_matrix(y,p))
for s in sorted(set(src)):print(f'  {s:6} n={np.sum(src==s):5} acc={np.mean(p[src==s]==y[src==s]):.3f}  rules={np.mean(np.array([C.index(r["decLong"]) for r in L])[src==s]==y[src==s]):.3f}')
for hold in ['gtzms','mir','vox']:
    tr=src!=hold;m=mk();m.fit(X[tr],y[tr],logisticregression__sample_weight=cw[tr]);pp=m.predict(X[~tr]);print(f'held-out source {hold}: acc {np.mean(pp==y[~tr]):.3f}',dict(collections.Counter(C[i] for i in pp)))
tm=mk();tm.fit(X,y,logisticregression__sample_weight=cw)
# ---- voice
V=[]
for r in R:
    if not ok(r):continue
    if r['src'] in('libri','vox') or (r['src']=='gtzms' and r['y']=='voi'):V.append((r,1))
    elif r['src']=='mir' and r.get('voice') is not None:V.append((r,r['voice']))
    elif r['src']=='esc' or (r['src']=='gtzms' and r['y']=='mus'):V.append((r,0))
XV=np.array([vec(r) for r,_ in V]);yv=np.array([v for _,v in V]);gv=np.array([r['g'] for r,_ in V]);sv=np.array([r['src']+':'+str(r.get('cat')) for r,_ in V])
print('voice records',len(V),'positives',yv.sum())
hv=np.array([bool(r.get('hv')) for r,_ in V]);print(f'RULES hasVoiceF: TPR {hv[yv==1].mean():.3f} FPR {hv[yv==0].mean():.3f}')
wv=np.where(yv==1,len(yv)/(2*yv.sum()),len(yv)/(2*(yv==0).sum()))
PV=cvp(XV,yv,gv,.3,wv)[:,1]
for th in [.5,.6,.7,.8]:
    q=PV>=th;print(f'learned th={th}: TPR {q[yv==1].mean():.3f} FPR {q[yv==0].mean():.3f}  | speech {q[(yv==1)&~np.char.startswith(sv,"mir")].mean():.3f} sung {q[(yv==1)&np.char.startswith(sv,"mir")].mean():.3f} | ESC FPR {q[np.char.startswith(sv,"esc")].mean():.3f} accomp FPR {q[sv=="mir:acc"].mean():.3f} instr.music FPR {q[sv=="gtzms:music"].mean():.3f}')
vm=mk();vm.fit(XV,yv,logisticregression__sample_weight=wv)
G=[r for r in R if r['src']=='gtzan' and ok(r) and r['v']=='full'];pg=vm.predict_proba(np.array([vec(r) for r in G]))[:,1]
print('GTZAN share with voice (learned th .6):',{c:round(float(np.mean(pg[[r['cat']==c for r in G]]>=.6)),2) for c in sorted(set(r['cat'] for r in G))})
print('GTZAN share with voice (rules)       :',{c:round(float(np.mean([r['hv'] for r in G if r['cat']==c])),2) for c in sorted(set(r['cat'] for r in G))})
E=[r for r in R if r['src']=='esc' and ok(r)];pe=vm.predict_proba(np.array([vec(r) for r in E]))[:,1]
bad=collections.Counter(r['cat'] for r,q in zip(E,pe) if q>=.6);print('ESC flagged voice (in-sample):',bad.most_common(8))
def exp(m):
    s=m.steps[0][1];lr=m.steps[1][1];return {'mu':np.round(s.mean_,5).tolist(),'sd':np.round(s.scale_,5).tolist(),'W':np.round(lr.coef_,5).tolist(),'b':np.round(lr.intercept_,5).tolist()}
json.dump({'type':exp(tm),'voice':exp(vm),'n':len(L),'nv':len(V)},open('/tmp/ml/model.json','w'))
print('exported',len(open('/tmp/ml/model.json').read()),'bytes')
