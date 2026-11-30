const fs=require('fs'),{execFileSync}=require('child_process');
const src=fs.readFileSync(require('path').join(__dirname,'../../docs/sound-finder/index.html'),'utf8');
const js=src.match(/<script>([\s\S]*?)<\/script>/g).pop();
const grab=(a,b)=>{const i=js.indexOf(a);return js.slice(i,js.indexOf(b,i))};
eval((grab('const SR=16000','function fixWav')+grab('const tWin','/* ---------- Quality KPIs')+'var AN_V=0;'+grab('const voiceScore','function hasVoice')+'').replace(/^const /gm,'var '));
const [,, part, parts, out]=process.argv;
const files=fs.readdirSync('/tmp/ds/mir/UndividedWavfile').filter(f=>f.endsWith('.wav')).sort();
let seed=11;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
const o=fs.openSync(out,'a');
files.forEach((f,i)=>{if(i%+parts!==+part)return;
  const b=execFileSync('ffmpeg',['-v','error','-i','/tmp/ds/mir/UndividedWavfile/'+f,'-ac','2','-ar','16000','-f','f32le','-'],{maxBuffer:1<<28});
  const st=new Float32Array(b.buffer,b.byteOffset,b.length/4),n=st.length/2,acc=new Float32Array(n),voc=new Float32Array(n);
  for(let j=0;j<n;j++){acc[j]=st[2*j];voc[j]=st[2*j+1]}
  const rms=a=>{let s=0;for(const v of a)s+=v*v;return Math.sqrt(s/(a.length||1))};
  const singer=f.split('_')[0];
  for(let w=0;w<6;w++){const L=[5,5,12,12,30,30][w];if(n<L*16000)continue;const a=Math.floor(rnd()*(n-L*16000)),A=acc.subarray(a,a+L*16000),V=voc.subarray(a,a+L*16000);
    // share of 100 ms blocks where the voice sounds
    const blk=1600,nb=Math.floor(V.length/blk),vr=rms(V);let act=0;for(let k=0;k<nb;k++)if(rms(V.subarray(k*blk,(k+1)*blk))>vr*.3)act++;const va=act/nb;
    const snr=-5+10*rnd(),g=rms(A)/(vr||1e-9)*Math.pow(10,snr/20);
    for(const kind of ['mix','acc']){const y=new Float32Array(A.length);for(let k=0;k<y.length;k++)y[k]=A[k]+(kind==='mix'?g*V[k]:0);
      let m=0;for(const v of y)m=Math.max(m,Math.abs(v));if(m>1)for(let k=0;k<y.length;k++)y[k]/=m;
      const rec={k:f+'#'+w+kind,f,v:'c'+L,y:'mus',voice:kind==='mix'?(va>=.5?1:va<.1?0:null):0,va,snr,src:'mir',cat:kind,g:'mir_'+singer,dur:L};
      try{const P=pitchTrack(y);rec.word=spokenWord(y,P,voicedRuns(P));const F=features(y);Object.assign(F,singShare(P));rec.F=F;rec.dec=decide(F,L).type;rec.decLong=decide(F,null).type;rec.hv=hasVoiceF(F);rec.D=descr(y,P).map(v=>Math.round(v*1e4)/1e4)}catch(e){rec.err=e.message}
      fs.writeSync(o,JSON.stringify(rec)+'\n')}}
});
