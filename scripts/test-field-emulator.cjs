// Run against the QA package on an emulator. Forward its WebView debugger to port 19321.
// The local TCP modem never connects to an RF device or to APRS-IS.
const assert=require("node:assert/strict"),net=require("node:net"),{execFileSync}=require("node:child_process");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const [page]=await (await fetch("http://127.0.0.1:19321/json/list")).json();
 const ws=new WebSocket(page.webSocketDebuggerUrl),pending=new Map();let id=0;
 ws.onmessage=({data})=>{const m=JSON.parse(data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
 await new Promise(r=>ws.onopen=r);
 function call(method,params={}){return new Promise(resolve=>{pending.set(++id,resolve);ws.send(JSON.stringify({id,method,params}));});}
 async function read(expression){const {result,error}=await call("Runtime.evaluate",{expression,returnByValue:true});if(error||result.exceptionDetails)throw Error(JSON.stringify(error||result.exceptionDetails));return result.result.value;}
 async function until(expr){for(let i=0;i<100;i++){if(await read(expr))return;await wait(200);}throw Error("Timed out "+expr+" "+await read("[el('radio-state').textContent,el('download-state').textContent,el('beacon-state').textContent,el('gps-state').textContent]"));}
 let socket,wire="",isServer=false;
 const server=net.createServer(s=>{socket=s;if(isServer)s.write("# LOCAL test server\r\n");s.on("data",d=>wire+=d.toString());s.on("error",()=>{});});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));const port=server.address().port;
 const adb=process.env.ADB || process.env.LOCALAPPDATA+"/Android/Sdk/platform-tools/adb.exe";
 const device=process.env.ANDROID_SERIAL||"emulator-5554";
 function geo(lat="42.38"){execFileSync(adb,["-s",device,"emu","geo","fix","-71.06",lat]);}
 const click=id=>read("el("+JSON.stringify(id)+").click()");
 async function tapStation(){
  await read("window.scrollTo(0,0)");await wait(150);
  const p=await read("(()=>{const a=xy(stations.get('N1TEST')),r=map.getBoundingClientRect();return {x:a[0]+r.x+18,y:a[1]+r.y};})()");
  const hit=await read("document.elementFromPoint("+p.x+","+p.y+")?.id");assert.equal(hit,"map","Map tap at "+JSON.stringify(p)+" landed on "+hit);
  await call("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[p]});
  await call("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await until("!el('station-menu').hidden && el('target-call').value==='N1TEST'");
 }
 try{
  await until("typeof center==='object' && map.width>0");
  await read("el('stop').click();el('qso-panel').open=false;el('call').value='N0TEST';el('peer').value='';history();el('tnc-kind').value='tcp';showTncFields();el('tnc-protocol').value='TNC2';showTncProtocol();el('tnc-host').value='10.0.2.2';el('tnc-port').value="+port+";el('tnc-tx').checked=false;el('tnc-connect').click()");
  await until("el('radio-state').textContent.includes('receive only')");
  await click("beacon-now");await until("el('beacon-state').textContent.includes('transmit-enabled')");
  assert.equal(wire,"");
  // Replay a shared-core Mic-E fixture through the Android modem and station map.
  socket.write("N0BAD>APRS:!48.640815/8.627701I\r\nN0MICE>S6QU2Y:`{<alr_j/'\"60}|!#&5'R|!wi8!|3\r\n");
  await until("stations.has('N0MICE')");
  const micE=await read("stations.get('N0MICE')");
  assert.ok(Math.abs(micE.lat-36.2549652014652)<1e-9 && Math.abs(micE.lon+95.54487545787545)<1e-9);
  assert.equal(await read("stations.has('N0BAD')"),false);
  socket.write("N1TEST>APRS:!4221.39N/07103.60W>Field test\r\n");
  await until("stations.has('N1TEST')");await read("document.querySelector('[data-nav=stations]').click();el('stations').value='N1TEST';el('locate').click()");
  await click("station-nav");await until("el('to-name').textContent==='N1TEST'");await click("end-trip");
  await read("document.querySelector('[data-nav=stations]').click();el('stations').value='N1TEST';el('locate').click();el('station-close').click()");
  await tapStation();await click("station-follow");
  assert.equal(await read("center.lat"),42+21.39/60);
  socket.write("N1TEST>APRS:!4221.69N/07103.60W>Moving\r\n");
  await until("trail.length>=2 && Math.abs(center.lat-(42+21.69/60))<.00001");
  await tapStation();await click("station-both");await wait(400);geo();await wait(500);geo();
  await until("fix && bothStations && Math.abs(fix.lat-42.38)<.001");
  assert.ok(await read("[fix,stations.get('N1TEST')].every(p=>{const [x,y]=xy(p);return x>=0&&x<=map.clientWidth&&y>=0&&y<=map.clientHeight})"));
  const token=Date.now().toString().slice(-5);
  socket.write("N1TEST>APRS::N0TEST   :Field message "+token+"{"+token+"\r\n");
  await until("el('inbox-open').textContent.includes('unread') && el('inbox-list').textContent.includes('Field message "+token+"')");
  await tapStation();await click("station-chat");assert.equal(await read("el('peer').value"),"N1TEST");
  await until("el('history').textContent.includes('Field message "+token+"')");
  await read("el('history').lastChild.scrollIntoView();markVisibleChat()");await wait(300);
  await click("inbox-open");await until("el('inbox-list').textContent.includes('N1TEST')");
  await read("el('inbox-list').firstElementChild.click()");assert.equal(await read("el('peer').value"),"N1TEST");
  assert.equal(wire,"");
  await click("tnc-stop");await until("el('radio-state').textContent==='Disconnected'");
  await read("el('tnc-tx').checked=true;el('tnc-connect').click()");await until("el('radio-state').textContent.includes('RF transmit enabled')");
  await read("if(el('gps').textContent!=='Stop GPS')el('gps').click()");await wait(1000);geo("42.381");await wait(1200);geo("42.382");await until("fix && Math.abs(fix.lat-42.382)<.0001");await wait(200);
  await until("el('tracking-state').textContent==='GPS tracking'");await click("beacon-now");await until("el('beacon-state').textContent.includes('host write succeeded')");
  await wait(150);assert.match(wire,/N0TEST>APRS.*:[!=\/@]/);
  await read("el('message').value='RF reply';el('send').click()");for(let i=0;i<50 && !wire.includes('RF reply');i++)await wait(200);
  assert.ok(wire.includes("RF reply"));
  await click("tnc-stop");await until("el('radio-state').textContent==='Disconnected'");
  // Exercise a verified Internet-only write with the same GPS and loopback listener.
  isServer=true;wire="";
  await read("document.querySelector('[data-nav=tools]').click();el('host').value='10.0.2.2';el('port').value="+port+";el('pass').value='12345';el('connect').click()");
  for(let i=0;i<50 && !wire.includes("user N0TEST");i++)await wait(100);
  assert.match(wire,/user N0TEST/i);
  socket.write("# logresp N0TEST verified, server LOCAL\r\n");
  await until("el('status').textContent.includes('Verified')");
  await wait(2100);geo("42.383");await until("fix && Math.abs(fix.lat-42.383)<.0001");
  await click("beacon-now");await until("el('beacon-state').textContent.startsWith('APRS-IS host write succeeded')");
  assert.equal(wire.split("N0TEST>APRS,TCPIP*:!").length-1,1);
  const peer="W1"+token.slice(-4);
  for(let i=0;i<53;i++)socket.write(peer+">APRS::N0TEST   :History "+token+" "+i+"\r\n");
  await until("el('inbox-list').textContent.includes('History "+token+" 52')");
  await click("tools-chats");await read("[...el('inbox-list').children].find(b=>b.textContent.startsWith('"+peer+"')).click()");
  await until("el('history').children.length===50 && !el('earlier-chat').hidden");
  await click("earlier-chat");await until("el('history').children.length===53");
  assert.ok(await read("el('history').firstChild.textContent.includes('History "+token+" 0')"));
  await click("stop");
  await read("el('pass').value='-1';el('connect').click()");
  for(let i=0;i<50 && !wire.includes("pass -1");i++)await wait(100);
  socket.write("# logresp N0TEST unverified, server LOCAL\r\n");
  await until("el('status').textContent==='Receiving'");await click("beacon-now");
  await until("el('beacon-state').textContent.includes('transmit-enabled')");
  assert.equal(wire.split("N0TEST>APRS,TCPIP*:!").length-1,1);
  await click("stop");
  for(const [name,allowed] of [["kj4dxk",true],["KJ4DXK-12",true],["N0TEST",false]]){
   await read("el('call').value='"+name+"';el('save-call').click()");
   assert.equal(await read("Radio.unlimitedMaps()"),allowed);
  }
  await click("gps");await click("unfollow");await read("document.querySelector('[data-nav=tools]').click();el('offline-open').click();el('area-name').value='UX field test'");
  await read("el('offline-panel').open=true");await wait(120);
  await read("el('zoom-low').value=el('zoom-high').value=Math.min(18,Math.round(Math.log2(scale*360/256)));estimateDownload();el('download-start').click()");
  await until("el('download-state').textContent.startsWith('Saved ')");
  await click("download-check");await until("el('download-state').textContent.includes('coverage:')");
  const coverage=await read("el('download-state').textContent");const m=coverage.match(/(\d+) \/ (\d+) tiles, (\d+) bytes/);assert.ok(m && +m[1]>0 && m[1]===m[2] && +m[3]>0,coverage);
  await read("if(el('online-map').checked)el('online-map').click()");
  await until("/Offline region · ([1-9]\\d*)\\/\\1 saved tiles/.test(el('tile-state').textContent)");
  await until("el('area-list').textContent.includes('UX field test')");
  await read("el('area-list').querySelector('button').click()");await until("el('download-state').textContent.startsWith('Saved coverage:')");
  console.log("PASS station-label tap, live follow and trail, co-follow, QSO inbox, two-way messaging, receive-only guard, manual RF and verified APRS-IS writes, receive-only IS, 53-message chat history, callsign map exception, offline download and display.",coverage);
 }finally{await read("el('tnc-stop').click();if(el('gps').textContent==='Stop GPS')el('gps').click()").catch(()=>{});socket?.destroy();server.close();ws.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
