/* Sound packs (TROUBADOUR_FORMAT.md, "Sound packs"): the .zip the Sound finder writes opens in every web app, the
 * web player, the Story builder, Troubadour for iPhone, Ballade (phone and computer) and Map (phone and computer).
 * Run: node tests/ui/pack.mjs [pack.zip] [title to find]. */
import { chromium } from '../ballade/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const HERE=path.dirname(new URL(import.meta.url).pathname); const ROOT=path.resolve(HERE,'../..');
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,r)=>{let p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0].split('#')[0]));if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html');if(!fs.existsSync(p)){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':T[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(r)}).listen(0);
const base=`http://localhost:${srv.address().port}/docs`;
const PACK=process.argv[2]||path.join(HERE,'fixtures/261129_test-pack.zip');
const UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const b=await chromium.launch(); let bad=0;
async function run(name,url,input,vp,iphone,check){
  const c=await b.newContext({viewport:vp,userAgent:iphone?UA:undefined,isMobile:!!iphone,hasTouch:!!iphone});
  await c.addInitScript((sa)=>{try{localStorage.setItem('troubadour.seenIntro','1')}catch(e){} if(sa)Object.defineProperty(navigator,'standalone',{get:()=>true})},!!iphone);
  const p=await c.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto(base+url); await p.waitForTimeout(3500);
  await p.locator('.os-skip').first().click({timeout:500}).catch(()=>{});
  await p.setInputFiles(input,PACK);
  let ok=false, txt='';
  for(let i=0;i<40&&!ok;i++){await p.waitForTimeout(500); txt=await p.evaluate(()=>document.body.innerText); ok=check(txt);}
  const toast=await p.evaluate(()=>[...document.querySelectorAll('.toast,#toast,[role=status]')].map(e=>e.innerText).join(' | '));
  console.log(ok?'OK  ':'FAIL',name, ok?'':toast.slice(0,200), errs.slice(0,2).join(' ; '));
  if(!ok){bad++; await p.screenshot({path:path.join(HERE,`pack_${name}.png`)});}
  await c.close();
}
const has=(t)=>new RegExp(process.argv[3]||'Test pack of the four kinds','i').test(t);
await run('play','/play/index.html#/troubadour','#troubadour-input',{width:1280,height:800},false,has);
await run('builder','/troupe/builder.html','#open-input',{width:1366,height:860},false,has);
await run('ios','/ios/index.html','#pick-troubadour',{width:844,height:390},true,has);
await run('ballade','/ballade/index.html','#pick-file',{width:390,height:844},true,has);
await run('ballade-pc','/ballade/index.html','#pick-file',{width:1280,height:800},false,has);
await run('map','/map/index.html','#pick-file',{width:844,height:390},true,has);
await run('map-pc','/map/index.html','#pick-file',{width:1440,height:860},false,has);
await b.close(); srv.close(); process.exit(bad?1:0);
