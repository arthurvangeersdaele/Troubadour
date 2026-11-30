exec(open(__file__.replace('voice2.py','train2.py')).read().split('# ---- type')[0])
POS_G={'pop','hiphop','country','reggae','disco','rock'}
def build(weak):
    V=[]
    for r in R:
        if not ok(r):continue
        if r['src'] in('libri','vox') or (r['src']=='gtzms' and r['y']=='voi'):V.append((r,1,1.))
        elif r['src']=='mir' and r.get('voice') is not None:V.append((r,r['voice'],1.))
        elif r['src']=='esc':V.append((r,0,1.))
        elif weak and r['src']=='gtzan' and r['v']!='c5' and r['cat'] in POS_G:V.append((r,1,.5))
        elif weak and r['src']=='gtzan' and r['cat']=='classical':V.append((r,0,1.))
    return V
for weak in [0,1]:
    V=build(weak);XV=np.array([vec(r) for r,_,_ in V]);yv=np.array([v for _,v,_ in V]);gv=np.array([r['g'] for r,_,_ in V]);sv=np.array([r['src']+':'+str(r.get('cat')) for r,_,_ in V]);ww=np.array([w for *_,w in V])
    wv=ww*np.where(yv==1,len(yv)/(2*yv.sum()),len(yv)/(2*(yv==0).sum()))
    PV=cvp(XV,yv,gv,.3,wv)[:,1]
    for th in [.5,.6,.7]:
        q=PV>=th;f=lambda k:q[k].mean() if k.any() else float('nan')
        print(f'weak={weak} th={th}: speech {f((yv==1)&np.isin(sv,["libri:speech","vox:speech","gtzms:speech"])):.3f} sung(MIR) {f(sv=="mir:mix"):.3f} | ESC FPR {f(np.char.startswith(sv,"esc")):.3f} accomp FPR {f(sv=="mir:acc"):.3f} classical FPR {f(sv=="gtzan:classical"):.3f} weakpos hit {f(np.isin(sv,["gtzan:"+c for c in POS_G])):.3f}')
    vm=mk();vm.fit(XV,yv,logisticregression__sample_weight=wv)
    G=[r for r in R if r['src'] in('gtzan','gtzms') and ok(r) and r['v']=='full'];pg=vm.predict_proba(np.array([vec(r) for r in G]))[:,1]
    print('  genre share (in-sample for weak genres) th .6:',{c:round(float(np.mean(pg[[r['cat']==c for r in G]]>=.6)),2) for c in sorted(set(r['cat'] for r in G))})
    if weak:json.dump({'voice':(lambda m:{'mu':np.round(m.steps[0][1].mean_,5).tolist(),'sd':np.round(m.steps[0][1].scale_,5).tolist(),'W':np.round(m.steps[1][1].coef_,5).tolist(),'b':np.round(m.steps[1][1].intercept_,5).tolist()})(vm)},open('/tmp/ml/voice2.json','w'))
