exec(open(__file__.replace('train3.py','train2.py')).read().split('# ---- type')[0])
AMBIG=set('frog clapping footsteps breathing snoring hand_saw siren pouring_water keyboard_typing brushing_teeth drinking_sipping'.split())
L=[r for r in R if r.get('y') and ok(r)]
S=[r for r in R if r['src']=='esc' and r['cat'] in AMBIG and ok(r)]
print('hard',len(L),'soft (ambiance and event, half each)',len(S))
X=np.array([vec(r) for r in L]);y=np.array([C.index(r['y']) for r in L]);g=np.array([r['g'] for r in L])
XS=np.array([vec(r) for r in S]);gS=np.array([r['g'] for r in S])
cw=np.array([len(y)/(4*(y==c).sum()) for c in range(4)])
def fit(Xh,yh,Xs):
    Xa=np.vstack([Xh,Xs,Xs]);ya=np.concatenate([yh,np.full(len(Xs),2),np.full(len(Xs),3)]);wa=np.concatenate([cw[yh],np.full(2*len(Xs),.5*cw[2:].mean())])
    m=mk();m.fit(Xa,ya,logisticregression__sample_weight=wa);return m
P=np.zeros((len(y),4));PS=np.zeros((len(S),4))
for tr,te in GroupKFold(5).split(X,y,g):
    m=fit(X[tr],y[tr],XS);P[te]=m.predict_proba(X[te])
fS=np.array([r['g'][3] for r in S]);fL=np.array([r['g'][3] if r['src']=='esc' else '' for r in L])
for f in '12345':
    m=fit(X[fL!=f],y[fL!=f],XS[fS!=f]);PS[fS==f]=m.predict_proba(XS[fS==f])
print('with soft blends: balanced acc',round(balanced_accuracy_score(y,P.argmax(1)),3))
# the ambiguous classes: their ambiance share among ambiance+event, before (hard model, never saw them) and after
m0=mk();m0.fit(X,y,logisticregression__sample_weight=cw[y]);P0=m0.predict_proba(XS)
sh=lambda Q:Q[:,2]/(Q[:,2]+Q[:,3]+1e-9)
print('ambiguous sounds, ambiance share: before mean %.2f (spread %.2f, %d%% within 0.3-0.7), after (cross-validated) mean %.2f (spread %.2f, %d%% within 0.3-0.7)'%(sh(P0).mean(),sh(P0).std(),100*np.mean((sh(P0)>.3)&(sh(P0)<.7)),sh(PS).mean(),sh(PS).std(),100*np.mean((sh(PS)>.3)&(sh(PS)<.7))))
mf=fit(X,y,XS)
s=mf.steps[0][1];lr=mf.steps[1][1]
json.dump({'type':{'mu':np.round(s.mean_,5).tolist(),'sd':np.round(s.scale_,5).tolist(),'W':np.round(lr.coef_,5).tolist(),'b':np.round(lr.intercept_,5).tolist()}},open(__import__('os').environ.get('ML','/tmp/ml')+'/model3.json','w'))
