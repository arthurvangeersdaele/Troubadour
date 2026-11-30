const fs=require('fs'),{execFileSync}=require('child_process');
const src=fs.readFileSync(require('path').join(__dirname,'../../docs/sound-finder/index.html'),'utf8');const js=src.match(/<script>([\s\S]*?)<\/script>/g).pop();
const grab=(a,b)=>{const i=js.indexOf(a);if(i<0)throw a;return js.slice(i,js.indexOf(b,i))};
eval((grab('const SR=16000','function fixWav')+grab('const tWin','/* ---------- Quality KPIs')+grab('const voiceScore','function hasVoice')).replace(/^const /gm,'var '));
const rows=JSON.parse(fs.readFileSync((process.env.ML||'/tmp/ml')+'/files.json'));
const load=f=>{const b=execFileSync('ffmpeg',['-v','error','-i',f,'-ac','1','-ar','16000','-f','f32le','-'],{maxBuffer:1<<28});return new Float32Array(b.buffer,b.byteOffset,b.length/4)};
const mode=process.argv[2];
if(mode==='kind'){let seed=3;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
  const pick=rows.filter(r=>r.y).filter(()=>rnd()<.08);const cm={};let ok=0,n=0,vt=0,tms=0;
  for(const r of pick){const x=load(r.f),dur=x.length/16000,st=dur<6?0:Math.min(2,dur*.1),y=x.subarray(Math.round(st*16000),Math.round((st+Math.min(30,dur-st))*16000));
    const t=Date.now();const P=pitchTrack(y),F=features(y);Object.assign(F,singShare(P));const v=lmVec(F,descr(y,P)),k=kindOf(lmRun(LM_KIND,v),null),pv=lmRun(LM_VOICE,v)[0];tms+=Date.now()-t;
    n++;ok+=k.type===r.y;cm[r.y+'>'+k.type]=(cm[r.y+'>'+k.type]||0)+1;if((pv>=VOICE_AT)===(r.y==='voi'))vt++}
  console.log('parity sample',n,'kind acc',(ok/n).toFixed(3),'voice agree (speech vs not)',(vt/n).toFixed(3),'ms/file',Math.round(tms/n),cm)}
else{const out={};const add=(k,w)=>{out[k]=out[k]||[0,0];out[k][0]++;out[k][1]+=w};
  for(const f of fs.readdirSync('/tmp/ds/fsdd/recordings').filter((_,i)=>i%5===0)){const x=load('/tmp/ds/fsdd/recordings/'+f),P=pitchTrack(x);add('fsdd word',wordHeard(x,P)?1:0)}
  for(const r of rows.filter(r=>r.src==='esc'||r.src==='libri')){const x=load(r.f).subarray(0,30*16000),P=pitchTrack(x);add(r.src==='esc'?'esc '+(r.y||'other'):'libri sentence',wordHeard(x,P)?1:0)}
  for(const [k,[n,w]] of Object.entries(out))console.log(k.padEnd(16),n,'flagged',w,(w/n*100).toFixed(1)+'%')}
