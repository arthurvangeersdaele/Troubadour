/* Sound packs (TROUBADOUR_FORMAT.md, "Sound packs"): a pack is sounds, never a story, a world or a Ballade.
 * Troubadour for iPhone and Map keep its sounds on the device (kv 'library', offered under "On this device" in every
 * picker); the web player, the Story builder's list and Ballade's library turn it away and say where it goes.
 * Run: node tests/ui/pack.mjs [pack.zip] [number of sounds in it]. */
import { chromium } from '../ballade/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const HERE=path.dirname(new URL(import.meta.url).pathname); const ROOT=path.resolve(HERE,'../..');
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{let p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0].split('#')[0]));if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');if(!fs.existsSync(p)){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':T[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(r)}).listen(0);
const base=`http://localhost:${srv.address().port}/docs`;
const PACK=process.argv[2]||path.join(HERE,'fixtures/261129_test-pack.zip');
const UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const b=await chromium.launch(); let bad=0;
async function run(name,url,input,vp,iphone,check,count){
  const c=await b.newContext({viewport:vp,userAgent:iphone?UA:undefined,isMobile:!!iphone,hasTouch:!!iphone});
  await c.addInitScript((sa)=>{try{localStorage.setItem('troubadour.seenIntro','1')}catch(e){} if(sa)Object.defineProperty(navigator,'standalone',{get:()=>true})},!!iphone);
  const p=await c.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto(base+url); await p.waitForTimeout(3500);
  await p.locator('.os-skip').first().click({timeout:500}).catch(()=>{});
  await p.setInputFiles(input,PACK);
  let ok=false, txt='';
  for(let i=0;i<40&&!ok;i++){await p.waitForTimeout(500); txt=await p.evaluate(()=>document.body.innerText); ok=await check(p,txt);}
  const toast=await p.evaluate(()=>[...document.querySelectorAll('.toast,#toast,[role=status]')].map(e=>e.innerText).join(' | '));
  console.log(ok?'OK  ':'FAIL',name, ok?'':toast.slice(0,200), errs.slice(0,2).join(' ; '));
  if(!ok){bad++; await p.screenshot({path:path.join(HERE,`pack_${name}.png`)});}
  // Troubadour for iPhone: the picker of the music library and of the shared soundbox holds still (no part of its
  // list may spill out of the sheet, or Safari scrolls the sheet itself when a sound is ticked: 4 December 2026).
  if(name==='ios') for(const [scr,act] of [['music','add-music'],['soundbox','add-shared']]){
    await p.goto(base+'/ios/index.html#/'+scr); await p.waitForTimeout(1200);
    await p.click(`[data-action="${act}"]:visible`); await p.waitForTimeout(1000);
    const spill=await p.evaluate(()=>{const d=document.querySelector('dialog[open]');const rows=[...d.querySelectorAll('.pick-row')];return (rows.length?0:1)+rows.filter(r=>getComputedStyle(r).position==='static').length+(d.scrollHeight>d.clientHeight+2?1:0)});
    console.log(spill?'FAIL':'OK  ',`ios ${scr} picker holds still`, spill||''); if(spill)bad++;
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  }
  await c.close();
}
const N=+(process.argv[3]||4);
const said=(re)=>async(p,t)=>re.test(t);
const kept=(db)=>async(p,t)=>{const n=await p.evaluate(async(db)=>{try{const D=window[db];if(D.open)await D.open();return ((await D.getKV('library',[]))||[]).length}catch(e){return -1}},db);const story=/Test pack of the four kinds/.test(await p.evaluate(()=>[...document.querySelectorAll('.story,.card,[data-uid],.lib-card')].map(e=>e.innerText).join(' ')));return n===N&&!story;};
await run('play','/play/index.html#/troubadour','#troubadour-input',{width:1280,height:800},false,said(/sound pack/i));
await run('builder','/troupe/builder.html','#open-input',{width:1366,height:860},false,said(/sound pack/i));
await run('ios','/ios/index.html','#pick-troubadour',{width:844,height:390},true,kept('TroubadourDB'));
await run('ballade','/ballade/index.html','#pick-file',{width:390,height:844},true,said(/This is a sound pack/i));
await run('map','/map/index.html','#pick-file',{width:844,height:390},true,kept('MapDB'));
await run('map-pc','/map/index.html','#pick-file',{width:1440,height:860},false,kept('MapDB'));
// A long sound (here 40 copies of an ambiance, over 6 MB) is measured by its parts, never decoded whole: a 36-minute
// music of a pack took Safari's page down while its table was being prepared (9 December 2026).
{ const c=await b.newContext(); const p=await c.newPage(); await p.goto(base+'/play/index.html'); await p.waitForTimeout(800);
  const r=await p.evaluate(async()=>{const one=await (await fetch('../discovery/sounds/big-war/1-the-soldier-training-camp/ambience/01_training-yard.mp3')).blob();
    const big=new Blob(Array(40).fill(one),{type:'audio/mpeg'}); let whole=0; const O=OfflineAudioContext.prototype.decodeAudioData;
    OfflineAudioContext.prototype.decodeAudioData=function(d,...x){if(d.byteLength>4e6)whole++;return O.call(this,d,...x);};
    const m=await TroubadourEngine.measure(null,big); return {size:big.size,whole,m};});
  const ok=r.size>6*1024*1024&&r.whole===0&&r.m&&r.m.d>0&&r.m.b>r.m.a&&r.m.lufs>-60;
  console.log(ok?'OK  ':'FAIL','a long sound is measured by its parts',JSON.stringify(r)); if(!ok)bad++; await c.close(); }
await b.close(); srv.close(); process.exit(bad?1:0);
