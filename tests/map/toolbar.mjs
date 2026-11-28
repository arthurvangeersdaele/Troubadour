// Map: the toolbar of the editor on a computer. The path, one tool lit at a time, the place armed and its ghost,
// the actions on the selection, the tooltips of Undo, the L key with the left column hidden.
import { chromium } from '../ballade/node_modules/playwright/index.mjs';
import { fileURLToPath } from 'node:url';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'); const APP=process.env.MAP_APP||(fs.existsSync(path.join(ROOT,'docs/map-preview'))?'map-preview':'map');
let fails=0; const ok=(c,w)=>{console.log(`${c?'ok  ':'FAIL'} ${w}`); if(!c) fails++;};
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{const p=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]));if(!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':T[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);}).listen(0);
const base=`http://localhost:${server.address().port}`;
const b=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']}); const ctx=await b.newContext({viewport:{width:1440,height:860}});
await ctx.route(/fonts\.(googleapis|gstatic)\.com/,r=>r.fulfill({status:200,contentType:'text/css',body:''}));
const page=await ctx.newPage(); const errs=[]; page.on('pageerror',e=>errs.push(e.message));
await page.goto(`${base}/docs/${APP}/index.html`); await page.waitForTimeout(600);
await page.setInputFiles('#pick-file', ROOT+'/docs/discovery/maps/261117_the_four_lands.troubadour-map');
for(let t=0;t<600;t++){ if(await page.evaluate(async()=>!!(window.MapDB&&(await window.MapDB.list()).length)))break; await page.waitForTimeout(500);}
const uid=await page.evaluate(async()=>(await window.MapDB.list())[0].uid);
await page.evaluate(u=>{location.hash=`#/edit/${u}/0`},uid); await page.waitForFunction(()=>document.getElementById('world').dataset.mode==='edit'); await page.waitForTimeout(3500);
const st=()=>page.evaluate(()=>({tool:MapView.tool(), stamp:MapView.stamp(), lit:[...document.querySelectorAll('#mw-tools [aria-pressed=true]')].map(b=>b.dataset.tool), lib:!document.getElementById('mw-stamps').hidden, trails: MapView.__place().elements.filter(e=>e.shape.trail).length, n: MapView.__place().elements.length}));
let r;
// path tool: draw a trail
await page.click('#mw-tools [data-tool="trail"]');
await page.mouse.move(420,640); await page.mouse.down(); for(let k=1;k<=30;k++){ await page.mouse.move(420+k*12, 640-Math.sin(k/5)*60-k*4); await page.waitForTimeout(10);} await page.mouse.up(); await page.waitForTimeout(400);
r=await st(); ok(r.trails===1 && r.lit.join()==='trail', 'the Path tool draws a path ('+JSON.stringify(r)+')');
// library
await page.click('#mw-tools [data-tool="stamp"]'); await page.waitForTimeout(300); r=await st(); ok(r.tool==='stamp' && !r.stamp && r.lit.join()==='stamp' && r.lib, 'the library open: only Places lit, nothing armed');
await page.locator('#mw-stamps [data-stamp]').nth(4).click(); await page.waitForTimeout(200); r=await st(); ok(r.stamp && await page.locator('#mw-tools [data-tool="stamp"] canvas').count()===1, 'a place picked is armed: its picture on the Places button');
await page.mouse.move(800,300); await page.waitForTimeout(300);
await page.mouse.click(800,300); await page.waitForTimeout(300); const n1=(await st()).n;
await page.mouse.click(860,330); await page.waitForTimeout(300); r=await st(); ok(r.n===n1+1 && r.tool==='stamp' && r.lib, 'on a computer the place stays armed, the library open, to lay the next');
await page.keyboard.press('Escape'); await page.waitForTimeout(200); r=await st(); ok(r.tool==='select' && !r.lib, 'Escape: the library closes, back to Select');
// select something and hover undo
await page.mouse.click(860,330); await page.waitForTimeout(300);
await page.hover('#mw-tools [data-act="undo"]'); await page.waitForTimeout(300);
ok(await page.isVisible('#mw-tl-sel'), 'something selected: its actions in the toolbar');
ok(/lay/.test(await page.locator('.tl-tip').innerText()), 'the tooltip of Undo says the step it takes back');
await page.click('#mw-tools [data-sel="turn"]'); await page.waitForTimeout(200);
await page.hover('#mw-tools [data-act="undo"]'); await page.waitForTimeout(200); ok(/turn/.test(await page.locator('.tl-tip').innerText()), 'turned: Undo says turn');
await page.hover('#mw-tools [data-tool="trail"]'); await page.waitForTimeout(200); 
// left-min + L
await page.mouse.click(700,760); await page.click('.left-min-btn'); await page.waitForTimeout(300); await page.keyboard.press('l'); await page.waitForTimeout(300); r=await st(); ok(r.lib && !(await page.evaluate(()=>document.getElementById('world').classList.contains('left-min'))), 'L with the left column hidden: it opens, with the library');
// The frame's arrows, as Inkscape's: size in proportion, a click again to turn.
await page.keyboard.press('Escape'); await page.mouse.click(968,575); await page.waitForTimeout(300);
{ const info=()=>page.evaluate(()=>{const e=MapView.selected(); return e&&{size:e.shape.size, rot:e.shape.rotation||0, mode:MapView.handleMode(), h:MapView.__handles(), r:document.getElementById('mw-canvas').getBoundingClientRect().toJSON()};});
  const corner=(i,k)=>[i.r.left+i.h[k][0]+(k===0||k===3?-7:7), i.r.top+i.h[k][1]+(k<2?-7:7)];
  const i0=await info();
  if (i0) {
    let [x,y]=corner(i0,2); await page.mouse.move(x,y); await page.mouse.down(); for(let k=1;k<=10;k++){await page.mouse.move(x+k*4,y+k*4); await page.waitForTimeout(15);} await page.mouse.up(); await page.waitForTimeout(200);
    const i1=await info(); ok(i1.size>i0.size && i1.rot===i0.rot, `a corner arrow sizes it (${i0.size} to ${i1.size})`);
    await page.mouse.click(968,575); await page.waitForTimeout(450);
    const i2=await info(); ok(i2.mode==='rotate', 'a click again on it: the arrows turn it');
    [x,y]=corner(i2,1); await page.mouse.move(x,y); await page.mouse.down(); for(let k=1;k<=10;k++){await page.mouse.move(x+k*3,y+k*5); await page.waitForTimeout(15);} await page.mouse.up(); await page.waitForTimeout(200);
    const i3=await info(); ok(i3.rot!==i2.rot && i3.size===i2.size, `a corner arrow turns it (${i3.rot}°)`);
  } else ok(false, 'a place selected for the arrows');
}
// The reach of a drawing: four handles, four distances.
await page.keyboard.press('Escape'); await page.mouse.click(968,575); await page.waitForTimeout(300);
{ const hs=await page.evaluate(()=>{const e=MapView.selected(); if(!e||e.shape.type!=='stamp') return null; const r=document.getElementById('mw-canvas').getBoundingClientRect(); return Object.fromEntries(TroubadourMap.SIDES.map(k=>{const q=MapView.__toScreen(TroubadourMap.reachHandleAt(e,k)); return [k,[r.left+q[0], r.top+q[1]]];}));});
  if (hs) {
    const [x,y]=hs.right; await page.mouse.move(x,y); await page.mouse.down(); for(let k=1;k<=10;k++){await page.mouse.move(x+k*8,y); await page.waitForTimeout(15);} await page.mouse.up(); await page.waitForTimeout(300);
    const r=await page.evaluate(()=>{const e=MapView.selected(); return {reach:e.reach, rows:document.querySelectorAll('.reach-four .reach-row').length};});
    ok(r.reach && r.reach.right > r.reach.left && r.rows===4, `the right handle stretches the reach to the right only (${JSON.stringify(r.reach)}), four sliders in the panel`);
  } else ok(false, 'a drawing selected for its reach');
}
// Groups: two places, one larger place; its cards heard in the reach of each.
await page.keyboard.press('Escape'); await page.mouse.click(968,575); await page.waitForTimeout(200);
await page.keyboard.down('Shift'); await page.mouse.click(795,535); await page.keyboard.up('Shift'); await page.waitForTimeout(200);
await page.keyboard.press('Control+g'); await page.waitForTimeout(400);
ok(await page.isVisible('#ask[open] .ask-field'), 'grouping asks the name of the group');
await page.fill('#ask[open] .ask-field', 'The harbour'); await page.click('#ask[open] button:has-text("Group them")'); await page.waitForTimeout(400);
{ const g=await page.evaluate(()=>{const p=MapView.__place(); return {n:(p.groups||[]).length, members:p.elements.filter(e=>e.groups).length, layer:!!document.querySelector('#mw-layers-list .ly-group')};});
  ok(g.n===1 && g.members===2 && g.layer, `Ctrl+G groups the places selected, a folder in the layers (${JSON.stringify(g)})`);
  await page.evaluate(()=>{const p=MapView.__place(); const t=p.elements.find(e=>e.title==='The tavern'); MapView.snapshot(); p.groups[0].cards.push(JSON.parse(JSON.stringify(t.cards.find(c=>c.zone!=='music')))); MapView.edited();});
  await page.mouse.click(700,760); await page.waitForTimeout(200); await page.mouse.click(795,535); await page.waitForTimeout(300);
  ok((await page.evaluate(()=>MapView.selection().length))===2, 'a click on one of its places takes the group');
  await page.click('#mw-listen'); await page.waitForFunction(()=>window.MapAudio.isOpen(),null,{timeout:60000}); await page.waitForTimeout(400);
  const heard=await page.evaluate(async()=>{const A=window.MapAudio, p=MapView.__place(), g=p.groups[0], ch=p.elements.find(e=>e.title==='Chapel'); A.hear(TroubadourMap.centre(ch.shape), true); await new Promise(r=>setTimeout(r,800)); return A.heardNow().filter(h=>h.heard>0.01).some(h=>h.card===g.cards[0]);});
  ok(heard, 'standing on one place of the group, the group\'s card is heard');
  await page.click('#mw-listen'); await page.waitForTimeout(200);
  ok((await page.evaluate(()=>MapView.__place().groups[0].title))==='The harbour', 'the group takes the name given');
  // The arrows size the whole group.
  await page.mouse.click(700,760); await page.waitForTimeout(200); await page.mouse.click(795,535); await page.waitForTimeout(300);
  const before=await page.evaluate(()=>MapView.__place().elements.filter(e=>e.groups).map(e=>e.shape.size));
  const h=await page.evaluate(()=>{const c=MapView.__handles(); const r=document.getElementById('mw-canvas').getBoundingClientRect(); return c&&[r.left+c[2][0]+7, r.top+c[2][1]+7];});
  if (h) { await page.mouse.move(h[0],h[1]); await page.mouse.down(); for(let k=1;k<=10;k++){await page.mouse.move(h[0]+k*5,h[1]+k*5); await page.waitForTimeout(15);} await page.mouse.up(); await page.waitForTimeout(300); }
  const after=await page.evaluate(()=>MapView.__place().elements.filter(e=>e.groups).map(e=>e.shape.size));
  ok(h && after.every((v,i)=>v>before[i]), `the arrows of a group size every place of it (${before} to ${after})`);
  // A double click: one place alone.
  const ch=await page.evaluate(()=>{const p=MapView.__place(), e=p.elements.find(x=>x.title==='Chapel'), q=MapView.__toScreen(TroubadourMap.centre(e.shape)), r=document.getElementById('mw-canvas').getBoundingClientRect(); return [r.left+q[0], r.top+q[1]];});
  await page.mouse.dblclick(ch[0], ch[1]); await page.waitForTimeout(400);
  ok((await page.evaluate(()=>MapView.selection().map(e=>e.title).join())) === 'Chapel', 'a double click takes one place of the group alone');
  // A place moved into the reach of the group: "Add it to The harbour?"
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  const w=await page.evaluate(()=>{const p=MapView.__place(), out=p.elements.find(x=>!x.groups&&x.shape.type==='stamp'&&x.title==='The well'), ch=p.elements.find(x=>x.title==='Chapel'), r=document.getElementById('mw-canvas').getBoundingClientRect(); const a=MapView.__toScreen(TroubadourMap.centre(out.shape)), b=MapView.__toScreen(TroubadourMap.centre(ch.shape)); return out&&[[r.left+a[0], r.top+a[1]],[r.left+b[0]+12, r.top+b[1]+12]];});
  if (w) { await page.mouse.move(w[0][0],w[0][1]); await page.mouse.down(); for(let k=1;k<=12;k++){await page.mouse.move(w[0][0]+(w[1][0]-w[0][0])*k/12, w[0][1]+(w[1][1]-w[0][1])*k/12); await page.waitForTimeout(15);} await page.mouse.up(); await page.waitForTimeout(500); }
  const asked=await page.evaluate(()=>{const d=document.getElementById('ask'); return d.open && document.getElementById('ask-title').textContent;});
  ok(w && /The harbour/.test(asked||''), `moved into its reach, a place is offered to join the group (${asked})`);
  if (asked) { await page.click('#ask[open] button:has-text("Add")'); await page.waitForTimeout(300); }
  ok((await page.evaluate(()=>TroubadourMap.membersOf(MapView.__place(), MapView.__place().groups[0].id).map(e=>e.title).join())).includes('The well'), 'Add: it joins the group');
}
ok(!errs.length, `no error (${errs.join(' | ')})`); if(!fails) console.log('\nAll good'); await b.close(); server.close(); process.exit(fails?1:0);
