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
 // Only simulate charge changes on the isolated QA emulator.
 assert.match(device,/^emulator-\d+$/);
 assert.equal(await js("location.href"),"file:///android_asset/index.html");
 assert.match(shell("dumpsys","window","displays"),/mCurrentFocus=.*org\.aprserja\.mobile\.qa/);
 const original=await js("Radio.read('screen-awake')");
 async function held(value,reason){
  for(let i=0;i<14;i++){
   const line=shell("dumpsys","window","displays").split("\n").find(x=>x.includes("mHoldScreenWindow="));
   if(line && line.includes("org.aprserja.mobile.qa")===value){console.log("PASS",reason);return;}
   await wait(250);
  }
  throw Error("Android hold-screen state: "+reason);
 }
 async function choose(mode){
  await js("if(el('signin').open)el('signin-later').click()"); await tap("[data-nav=tools]"); await until("el('workspace').dataset.screen==='tools'");
  await held(false,"normal timeout in Menu");
  if(!await js("el('field-options').open"))await tap("#field-options summary");
  await js("el('screen-awake').value='"+mode+"';el('screen-awake').dispatchEvent(new Event('change'))");
  await until("Radio.read('screen-awake')==='"+mode+"' && el('awake-status').textContent.startsWith('Saved')");
  await tap("[data-nav=map]");await until("el('workspace').dataset.screen==='map'");
 }
 try {
  await js("if(el('signin-later').offsetWidth)el('signin-later').click();atlas.show('map')");
  if(!original)assert.equal(await js("el('screen-awake').value"),"charging");
  await choose("charging");
  shell("dumpsys","battery","set","ac","1");shell("dumpsys","battery","set","status","2");
  await held(true,"charging");
  shell("dumpsys","battery","set","status","5");await held(true,"full on AC");
  shell("dumpsys","battery","unplug");await held(false,"unplugged");
  await choose("always");await held(true,"always on battery");
  await tap("[data-nav=messages]");await held(false,"messages");
  await tap("[data-nav=map]");await until("el('workspace').dataset.screen==='map'");await held(true,"back to map");
  shell("input","keyevent","KEYCODE_HOME");await held(false,"background");
  shell("am","start","-W","-n","org.aprserja.mobile.qa/org.aprserja.mobile.Main");
  await held(true,"resumed");
  await js("window.beforeReload=true"); await cmd("Page.reload"); await wait(1000); await until("!window.beforeReload && document.readyState==='complete' && typeof el==='function' && el('screen-awake').value==='always'"); console.log("PASS saved choice after reload");
  await choose("system");shell("dumpsys","battery","reset");await held(false,"Android timeout while powered");
 } finally {
  shell("dumpsys","battery","reset");
  await js("Radio.save('screen-awake',"+JSON.stringify(original)+");atlas.show('map')");
  ws.close();
 }
})().catch(e=>{console.error(e);process.exit(1)});
