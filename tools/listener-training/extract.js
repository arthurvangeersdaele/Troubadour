const fs=require('fs'),{execFileSync}=require('child_process');
const src=fs.readFileSync(require('path').join(__dirname,'../../docs/sound-finder/index.html'),'utf8');
const js=src.match(/<script>([\s\S]*?)<\/script>/g).pop();
const grab=(a,b)=>{const i=js.indexOf(a);if(i<0)throw a;return js.slice(i,js.indexOf(b,i))};
eval((grab('const SR=16000','function fixWav')+grab('const tWin','/* ---------- Quality KPIs')+'var AN_V=0;'+grab('const voiceScore','function hasVoice')+'').replace(/^const /gm,'var '));
const [,, part, parts, out]=process.argv;const rows=JSON.parse(fs.readFileSync((process.env.ML||'/tmp/ml')+'/files.json'));
const done=new Set();if(fs.existsSync(out))for(const l of fs.readFileSync(out,'utf8').split('\n'))if(l)done.add(JSON.parse(l).k);
let seed=7;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
const o=fs.openSync(out,'a');
rows.forEach((r,i)=>{if(i%+parts!==+part)return;
  let x;try{const b=execFileSync('ffmpeg',['-v','error','-i',r.f,'-ac','1','-ar','16000','-f','f32le','-'],{maxBuffer:1<<28});x=new Float32Array(b.buffer,b.byteOffset,b.length/4)}catch(e){return}
  const dur=x.length/16000;const views=[];
  const st=dur<6?0:Math.min(2,dur*.1);views.push(['full',x.subarray(Math.round(st*16000),Math.round((st+Math.min(30,dur-st))*16000)),dur]);
  if(dur>12){for(const L of [5,12]){const a=rnd()*(dur-L);views.push(['c'+L,x.subarray(Math.round(a*16000),Math.round((a+L)*16000)),L])}}
  for(const [v,y,d] of views){const k=r.f+'#'+v;if(done.has(k))continue;
    const rec={k,f:r.f,v,y:r.y,src:r.src,cat:r.cat,g:r.g,dur:d};
    try{const P=pitchTrack(y);rec.word=spokenWord(y,P,voicedRuns(P));let F=null;
      try{F=features(y);Object.assign(F,singShare(P));rec.F=F;rec.dec=decide(F,d).type;rec.decLong=decide(F,null).type;rec.hv=hasVoiceF(F)}catch(e){rec.err=e.message}
      try{rec.D=descr(y,P).map(v=>Math.round(v*1e4)/1e4)}catch(e){rec.errD=e.message}
    }catch(e){rec.err=e.message}
    fs.writeSync(o,JSON.stringify(rec)+'\n')}
});
