// Android emulator UX regression. Uses the QA WebView DevTools port forwarded to localhost:19321.
const assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const adb=process.env.ADB||process.env.LOCALAPPDATA+"/Android/Sdk/platform-tools/adb.exe",device=process.env.ANDROID_SERIAL||"emulator-5554";
const shell=(...args)=>execFileSync(adb,["-s",device,"shell",...args],{encoding:"utf8"}).trim();
(async()=>{
 const [page]=await (await fetch("http://127.0.0.1:19321/json/list")).json(),ws=new WebSocket(page.webSocketDebuggerUrl),pending=new Map();let seq=0;
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
 await new Promise(r=>ws.onopen=r);
 function cmd(method,params={}){return new Promise(r=>{pending.set(++seq,r);ws.send(JSON.stringify({id:seq,method,params}));});}
 async function js(expression){const m=await cmd("Runtime.evaluate",{expression,returnByValue:true});if(m.result?.exceptionDetails||m.error)throw Error(JSON.stringify(m));return m.result.result.value;}
 async function until(expr){for(let i=0;i<100;i++){if(await js(expr))return;await wait(100);}throw Error(expr+" failed: "+await js("[el('sheet-title').textContent,el('directions').textContent,el('location-status').textContent,el('trip-return').textContent]"));}
 async function tap(selector){
  await wait(400);
  const p=await js("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};})()");
  assert.ok(p.hit,"Tap target obscured: "+selector+" "+JSON.stringify(p));
  await cmd("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:p.x,y:p.y}]});await cmd("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await wait(150);
 }

 assert.match(device,/^emulator-\d+$/);
 assert.match(shell("dumpsys","window","displays").split("\n").find(l=>l.includes("mCurrentFocus"))||"",/mCurrentFocus=.*org\.aprserja\.mobile\.qa/);
 const set=(id,val)=>js("(()=>{const e=el("+JSON.stringify(id)+");e.value="+JSON.stringify(val)+";e.dispatchEvent(new Event('change'));})()");
 await until("typeof el==='function' && typeof atlas==='object' && document.readyState==='complete'");
 await js("if(el('signin').open)el('signin-later').click();Radio.disconnect();atlas.show('map')");
 await tap("[data-nav=stations]");
 await until("el('workspace').dataset.screen==='stations'");
 if(process.argv.includes("--restart")){
  assert.equal(await js("el('station-sort').value"),"distance");
  console.log("PASS retained Distance after restarting");
  ws.close();return;
 }
 await js("fix=null;center={lat:0,lon:179.99};stations=new Map([['A1FAR',{lat:0,lon:178.99,heard:30}],['Z1NEAR',{lat:0,lon:-179.99,heard:20}],['B1TIE',{lat:0,lon:-179.99,heard:40}]]);unpositioned=new Map([['A1NONE',{heard:50}]]);el('is-unit').value='km'");
 await js("stations.get('B1TIE').source='RF · direct';stations.get('Z1NEAR').source='RF · digipeated';stations.get('A1FAR').source='TNC · Internet path'");
 await set("station-source","direct");
 assert.equal(await js("el('station-list').childElementCount"),1);
 await set("station-source","rf");
 assert.equal(await js("el('station-list').childElementCount"),2);
 await set("station-source","other");
 assert.equal(await js("el('station-list').childElementCount"),1);
 await set("station-source","all");
 await set("station-sort","distance");
 const rows=()=>js("Array.from(document.querySelectorAll('#station-list button'),b=>[b.firstChild.textContent,b.querySelector('span')?.textContent])");
 assert.deepEqual(await rows(),[["B1TIE","2.2 km"],["Z1NEAR","2.2 km"],["A1FAR","111.2 km"],["A1NONE","No position"]]);
 assert.match(await js("el('station-origin').innerText"),/map center/);
 await js("el('is-unit').value='mi';receive('gps',JSON.stringify({lat:0,lon:178.99,time:Date.now()}))");
 assert.deepEqual((await rows())[0],["A1FAR","0.0 mi"]);
 assert.match(await js("el('station-origin').innerText"),/GPS position/);
 await js("fix.time=Date.now()-60100;center={lat:0,lon:179.99};atlas.renderStations()");
 assert.deepEqual((await rows())[0],["B1TIE","1.4 mi"]);
 await js("el('station-search').value='NEAR';el('station-search').dispatchEvent(new Event('input'))");
 assert.deepEqual(await rows(),[["Z1NEAR","1.4 mi"]]);
 await js("el('station-search').value=''");
 await set("station-sort","recent");assert.equal((await rows())[0][0],"A1NONE");
 await set("station-sort","call");assert.equal((await rows())[0][0],"A1FAR");
 await set("station-sort","distance");
 const count=await js("stations=new Map(Array.from({length:850},(_,i)=>['K'+i,{lat:0,lon:179.99-(850-i)/100}]));atlas.renderStations();el('station-list').childElementCount");
 assert.equal(count,851);assert.equal((await rows())[0][0],"K849");
 console.log("PASS 851 rows, GPS change, stale fallback, international date line, ties, mi/km, search, no position, recent and callsign");
 ws.close();
})().catch(e=>{console.error(e);process.exit(1)});
