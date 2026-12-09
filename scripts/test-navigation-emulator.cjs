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
  const p=await js("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};})()");
  assert.ok(p.hit,"Tap target obscured: "+selector+" "+JSON.stringify(p));
  await cmd("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:p.x,y:p.y}]});await cmd("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await wait(150);
 }
 async function search(text){
  if(!await js("el('query').getClientRects().length>0"))await tap("[data-nav=tools]");
  await wait(700); // A preceding action can already have opened the destination keyboard.
  if(!await js("document.activeElement===el('query') && innerHeight<portraitHeight-100"))await tap("#query");
  // Wait for Android to finish resizing the WebView around the soft keyboard.
  await until("document.activeElement===el('query') && innerHeight < portraitHeight-100");
  await wait(300);
  await js("el('query').select()");await cmd("Input.insertText",{text});
  await tap("#find-location");
  await until("!document.querySelector('[data-panel=place]').hidden");
 }
 const prev=shell("wm","user-rotation");
 try{
  await js("delete localStorage.mapSession");await cmd("Page.reload");await wait(700);
  await until("typeof graph==='object' && graph.size>0");shell("wm","user-rotation","lock","0");await wait(350);
  await js("window.portraitHeight=innerHeight");
  assert.ok(await js("map.clientHeight/innerHeight>.65"),"Map must dominate home");
  assert.equal(await js("el('query').getClientRects().length"),0,"Closed menu should leave the map clear");
  const points=await js("(()=>{const a=[...driving.keys()].find(n=>driving.get(n).some(m=>graph.has(m))&&graph.has(n));return [a,driving.get(a).find(m=>graph.has(m))].map(n=>n.lat+','+n.lon)})()");
  await search(points[0]);await tap("#start");await until("JSON.parse(localStorage.mapSession).start?.label");await search(points[1]);await tap("#place-route");
  await until("path.length>=2&&!el('begin-trip').hidden");assert.equal(await js("el('from-name').textContent"),await js("JSON.parse(localStorage.mapSession).start.label"));
  await tap("#route");await until("el('directions').textContent.includes('Walking')");
  await search("28.5000,-81.2000");await tap("#place-route");await until("path.length===0&&!el('route-import').hidden");
  await search(points[1]);await tap("#place-route");await until("path.length>=2");
  await tap("#begin-trip");await until("!el('guidance').hidden");
  const p=await js("path.length");shell("wm","user-rotation","lock","1");await until("innerWidth>innerHeight");await wait(400);
  assert.equal(await js("path.length"),p);assert.ok(await js("!el('guidance').hidden"));
  await tap("#inbox-open");await until("!document.querySelector('[data-panel=messages]').hidden");await tap("#trip-return");await until("!document.querySelector('[data-panel=trip]').hidden");
  await tap("#mute");await tap("#overview");await until("el('sheet').hidden");
  await cmd("Page.reload");await wait(800);await until("el('begin-trip').textContent==='Resume guidance'&&path.length>1");
  await tap("#trip-return");await tap("#end-trip");await until("path.length===0&&el('trip-bar').hidden");
  // Mark's map-only workflow: both visible controls reclaim the panel space.
  for(const close of ["#dismiss","[data-nav=map]"]){
   await tap("[data-nav=stations]");await until("!el('sheet').hidden");
   await tap(close);await until("el('sheet').hidden && el('workspace').dataset.screen==='map'");
  }
  await tap("[data-nav=tools]");await tap("#offline-open");await until("el('offline-panel').open");shell("input","keyevent","4");await until("el('sheet').hidden");
  console.log("PASS real touch and keyboard: map-first home, search, explicit origin, drive/walk, failed-route cleanup, preview/start, rotation, QSO return, mute/overview, cold resume, end and Android Back");
 }finally{
  await js("if(el('gps').textContent==='Stop GPS')el('gps').click()").catch(()=>{});if(prev.startsWith("lock"))shell("wm","user-rotation","lock",prev.split(/\s+/)[1]);else shell("wm","user-rotation","free");ws.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
