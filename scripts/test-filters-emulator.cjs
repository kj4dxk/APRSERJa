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
 const pkg="org.aprserja.mobile.qa";
 assert.match(device,/^emulator-\d+$/);
 assert.match(shell("dumpsys","window","displays"),/mCurrentFocus=.*org\.aprserja\.mobile\.qa/);
 const set=(id,val)=>js("(()=>{const e=el("+JSON.stringify(id)+");e.value="+JSON.stringify(val)+";e.dispatchEvent(new Event('change'));})()");
 const login=[];
 const net=require("node:net"),server=net.createServer(s=>{
  s.on("error",()=>{});
  s.write("# local QA\r\n");
  let input="";
  s.on("data",b=>{
   input+=b.toString();
   if(!input.includes("\n"))return;
   login.push(input.split("\r\n")[0]);input="";
   s.write("# logresp N0ABC unverified, server QA\r\nN1WX>APRS,TCPIP*:!2800.00N/08100.00W_test\r\nN1CAR>APRS,TCPIP*:!2800.02N/08100.00W>car\r\n");
  });
 });
 await new Promise(r=>server.listen(19455,"127.0.0.1",r));
 const adbCmd=(...args)=>execFileSync(adb,["-s",device,...args],{encoding:"utf8"});
 adbCmd("reverse","tcp:19455","tcp:19455");
 try {
  await js("if(el('signin').open)el('signin-later').click();atlas.show('map')");
  await tap("[data-nav=tools]");
  if(process.argv.includes("--restart")){
   await until("el('host').value==='127.0.0.1' && el('port').value==='19455' && el('is-unit').value==='mi' && +el('is-radius').value===100 && el('is-terms').value==='b/N0DEF*'");
   assert.equal(await js("mapAllows({symbol:'_',table:'/'})&&!mapAllows({symbol:'>',table:'/'})"),true);
   console.log("PASS persisted server, port, miles, filter and visible map symbols");
   // The startup login may precede the test server. Reconnect locally to verify the wire format.
  }else{
   await js("el('host').closest('details').open=true");
   await set("host","127.0.0.1");await set("port","19455");await set("is-mode","range");
   await set("is-unit","mi");await set("is-radius","100");await set("is-terms","b/N0DEF*");
   await until("Radio.read('is-radius')==='161' && Radio.read('is-host')==='127.0.0.1'");
   await set("is-radius","600");assert.equal(await js("Radio.read('is-radius')"),"161");await set("is-radius","100");
   await tap("#map-symbols-open");await until("el('map-symbols').open");
   assert.equal(await js("el('map-symbol-list').children.length"),188);
   await tap('#map-groups button[value="All"]');await tap('#map-groups button[value="WX"]');await tap('#map-groups button[value="Digis"]');
   await tap('#map-groups button[value="IGates"]');await tap('#map-groups button[value="HF"]');
   await tap("#map-apply");
   await until("!el('map-symbols').open && Radio.read('map-symbols')!==''");
   assert.deepEqual(await js("['/_','W_','/#','D#','I&','/&','\\\\-','/>'].map(c=>mapAllows({symbol:c[1],table:c[0]}))"),[true,true,true,true,true,true,true,false]);
   console.log("PASS 188 icons, combined categories, overlays, autosave, invalid range");
  }
  await js("el('host').closest('details').open=true; el('call').value='N0ABC';el('pass').value='-1'");
  await tap("#connect");
  await until("stations.has('N1WX')&&stations.has('N1CAR')");
  assert.ok(login.some(l=>/^user N0ABC pass -1 .* filter r\/\S+\/161 b\/N0DEF\* g\/N0ABC$/.test(l)),login.join());
  assert.equal(await js("mapAllows(stations.get('N1WX'))&&!mapAllows(stations.get('N1CAR'))"),true);
  console.log("PASS real APRS-IS login with range + terms, hidden station retained");
  if(process.argv.includes("--restart")){
   await set("is-mode","custom");await set("is-terms","t/w");await tap("#connect");
   for(let i=0;i<50&&!login.some(l=>l.endsWith(" filter t/w g/N0ABC"));i++)await wait(100);
   assert.ok(login.some(l=>l.endsWith(" filter t/w g/N0ABC")));
   await tap("#map-symbols-open");await tap('#map-groups button[value="All"]');await tap("#map-apply");
   await until("mapAllows({symbol:'>',table:'/'}) && !el('map-symbols').open");
   console.log("PASS custom-only login and All reset");
  }
 } finally {
  await js("Radio.disconnect()");
  adbCmd("reverse","--remove","tcp:19455");
  server.close();ws.close();
 }
})().catch(e=>{console.error(e);process.exit(1)});
