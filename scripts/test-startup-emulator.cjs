// Runs on the emulator QA package with its WebView forwarded to port 19321.
// Uses only a loopback APRS-IS server.
const assert=require("node:assert/strict"),net=require("node:net"),{execFileSync}=require("node:child_process");
const adb=process.env.LOCALAPPDATA+"/Android/Sdk/platform-tools/adb.exe";
const shell=(...args)=>execFileSync(adb,["-s","emulator-5554",...args],{encoding:"utf8"}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 let ws,counter=0,logins=0;
 const sockets=new Set(),pkg="org.aprserja.mobile.qa";
 const server=net.createServer(s=>{
  sockets.add(s);s.on("error",()=>{});s.on("close",()=>sockets.delete(s));
  s.write("# LOCAL test\r\n");let buffer="";
  s.on("data",chunk=>{buffer+=chunk;let n;while((n=buffer.indexOf("\n"))>=0){
   const line=buffer.slice(0,n);buffer=buffer.slice(n+1);
   if(line.startsWith("user ")){assert.match(line,/^user N0TEST-9 pass (12345|-1) /);logins++;s.write("# logresp N0TEST-9 "+(line.includes("pass -1 ")?"unverified":"verified")+", server TEST\r\n");}
  }});
 });
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const port=server.address().port;
 let waiting=new Map();
 async function attach(){
  let p;for(let i=0;i<60&&!p;i++){try{[p]=await(await fetch("http://127.0.0.1:19321/json/list")).json()}catch{}if(!p)await sleep(150)}if(!p)throw Error("WebView unavailable");ws=new WebSocket(p.webSocketDebuggerUrl);
  ws.onmessage=e=>{const reply=JSON.parse(e.data);waiting.get(reply.id)?.(reply);waiting.delete(reply.id)};
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
 }
 async function js(expression){
  const id=++counter;
  const reply=await new Promise(r=>{waiting.set(id,r);ws.send(JSON.stringify({id,method:"Runtime.evaluate",params:{expression,returnByValue:true}}))});
  if(reply.result?.exceptionDetails)throw Error(reply.result.exceptionDetails.exception.description);
  return reply.result.result.value;
 }
 async function until(expr){for(let i=0;i<120;i++){if(await js(expr))return;await sleep(125)}throw Error("Timed out "+expr)}
 async function restart(){
  ws?.close();shell("shell","am","force-stop",pkg);shell("shell","am","start","-W","-n",pkg+"/org.aprserja.mobile.Main");
  shell("forward","tcp:19321","localabstract:webview_devtools_remote_"+shell("shell","pidof",pkg));
  await attach();await until("typeof startInternet==='function' && document.readyState==='complete'");
 }
 try{
  await attach();await js("Radio.disconnect();Radio.save('is-host','10.0.2.2');Radio.save('is-port','"+port+"');Radio.save('is-pass','');Radio.save('call','')");
  await restart();await until("el('signin').open && el('gps').textContent==='Stop GPS'");
  assert.equal(logins,0);assert.equal(await js("el('query').getClientRects().length"),0);
  await js("el('signin-later').click();document.querySelector('[data-nav=tools]').click()");
  assert.ok(await js("el('query').getClientRects().length && el('query').getBoundingClientRect().top<el('station-setup').getBoundingClientRect().top"));
  await js("el('station-setup').click();el('signin-call').value='n0test';el('signin-ssid').value='9';el('signin-pass').value='12345';el('signin-form').requestSubmit()");
  await until("el('live-summary').textContent.includes('Verified as N0TEST-9')");assert.equal(logins,1);
  await restart();await until("el('live-summary').textContent.includes('Verified as N0TEST-9') && !el('signin').open");
  assert.equal(logins,2);
  await js("el('gps').click();el('stop').click()");await until("el('live-summary').textContent.toLowerCase().includes('gps off · aprs-is disconnected')");
  await js("el('station-setup').click();el('signin-rx').checked=true;el('signin-rx').onchange();el('signin-form').requestSubmit()");
  await until("el('live-summary').textContent.includes('receive only')");
  console.log("PASS first-run GPS, offline dismissal, menu-only search, SSID sign-in, automatic cold reconnect, receive only and disconnected strip.");
 }finally{ws?.close();for(const s of sockets)s.destroy();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
