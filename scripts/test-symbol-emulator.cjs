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
 // Isolated QA package only. No live beacons.
 const original=await js("Radio.read('beacon-symbol')");
 try {
  await js("el('symbol-picker').close();if(el('signin-later').offsetWidth)el('signin-later').click()");
  await tap("[data-nav=tools]"); await tap("#choose-symbol");
  await until("el('symbol-picker').open");
  assert.equal(await js("el('symbol-list').children.length"),188);
  await js("el('symbol-filter').value='RV';el('symbol-filter').dispatchEvent(new Event('input'))");
  await tap('#symbol-list button[value="/R"]');
  await until("el('symbol-preview').textContent==='RV · /R'");
  await tap("#symbol-save");
  await until("Radio.read('beacon-symbol')==='/R'");
  await cmd("Page.reload");
  await until("typeof el==='function' && el('beacon-symbol-state').textContent.includes('/R')");
  await js("if(el('signin-later').offsetWidth)el('signin-later').click()");
  await tap("[data-nav=tools]");await tap("#choose-symbol");
  await tap('#symbol-list button[value="/l"]');await tap("#symbol-cancel");
  assert.equal(await js("Radio.read('beacon-symbol')"),"/R");
  console.log("PASS 188 choices, RV search, /R save and reload, cancel preserves selection");
 } finally {
  await js("Radio.save('beacon-symbol',"+JSON.stringify(original)+")");
  ws.close();
 }
})().catch(e=>{console.error(e);process.exit(1)});
