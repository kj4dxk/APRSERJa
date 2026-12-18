// Run against the QA package on an emulator. Forward its WebView debugger to port 19321.
// The tile fixture is served by a loopback HTTP server on the emulator host.
const assert=require("node:assert/strict");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const [page]=await (await fetch("http://127.0.0.1:19321/json/list")).json();
 const ws=new WebSocket(page.webSocketDebuggerUrl),pending=new Map();let id=0;
 ws.onmessage=({data})=>{const m=JSON.parse(data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
 await new Promise(r=>ws.onopen=r);
 function call(method,params={}){return new Promise(resolve=>{pending.set(++id,resolve);ws.send(JSON.stringify({id,method,params}));});}
 async function read(expression){const {result,error}=await call("Runtime.evaluate",{expression,returnByValue:true});if(error||result.exceptionDetails)throw Error(JSON.stringify(error||result.exceptionDetails));return result.result.value;}
 async function until(expr){for(let i=0;i<100;i++){if(await read(expr))return;await wait(200);}throw Error("Timed out "+expr+" "+await read("[el('radio-state').textContent,el('download-state').textContent,el('beacon-state').textContent,el('gps-state').textContent]"));}
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=","base64");
 const requests=[];
 const server=require("node:http").createServer((req,res)=>{requests.push(req.url);res.writeHead(200,{"Content-Type":"image/png"});res.end(png);});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try{
  await until("typeof atlas==='object' && typeof center==='object' && map.width>0");
  await read("atlas.show('tools');el('field-options').open=true;if(!el('online-map').checked)el('online-map').click();center={lat:49.21,lon:-122.91};draw();el('save-home').click();if(!el('home-start').checked)el('home-start').click()");
  await read("center={lat:0,lon:0};el('go-home').click()");
  assert.equal(await read("center.lon"),-122.91);
  await read("center={lat:1,lon:1};atlas.remember()");
  await call("Page.reload");await until("typeof center==='object' && Math.abs(center.lon+122.91)<.000001");
  assert.equal(await read("fieldMap.grid({lat:0,lon:0})"),"JJ00aa");
  await read("atlas.show('tools');el('field-options').open=true;for(const id of ['crosshair','grid-lines','gps-grid'])if(!el(id).checked)el(id).click();el('symbol-size').value='40';el('symbol-size').dispatchEvent(new Event('change'));receive('gps',JSON.stringify({lat:49.21,lon:-122.91,time:Date.now()}));draw()");
  assert.equal(await read("fieldMap.size()"),40);assert.match(await read("el('field-readout').textContent"),/GPS CN89.*UTC/);
  await read("setPositions(JSON.stringify([{name:'WXTEST',lat:49.21,lon:-122.91,symbol:'>',table:'/'}]));if(el('pos-visible').checked)el('pos-visible').click();draw()");
  assert.equal(await read("posPoints.length"),1);
  await read("el('pos-visible').click();el('pos-locate').click()");
  assert.equal(await read("center.lon"),-122.91);
  await read("stations.set('TEST-7',{name:'TEST-7',lat:50.21,lon:-122.91,table:'A',symbol:'>',source:'RF'});stationMenu(...xy(stations.get('TEST-7')))");
  assert.match(await read("el('station-info').textContent"),/RF.*111.2 km · 0° true/);
  assert.equal(await read("el('station-overlay').textContent"),"A");
  assert.deepEqual(await read("['/','2',String.fromCharCode(92)].map((table,i)=>fieldMap.symbol({table,symbol:i===2?'Q':'_'}))"),
    ["aprs-symbols/primary/5f.svg","aprs-symbols/alternate/5f.svg","aprs-symbols/alternate/51.svg"]);
  await read("fieldMap.stationSymbol({table:'/',symbol:'_'})");
  await until("el('station-symbol').complete && el('station-symbol').naturalWidth>0");
  assert.match(await read("el('station-symbol').src"),/primary\/5f.svg$/);
  assert.equal(await read("el('station-overlay').textContent"),"");
  await read("atlas.show('tools');el('field-options').open=true;el('source-name').value='QA local';el('source-template').value="+JSON.stringify("http://10.0.2.2:"+server.address().port+"/tiles?r=test&amp;z=%z&amp;x=%x&amp;y=%y.png")+";el('source-credit').value='QA imagery';el('source-save').click();atlas.show('map');draw()");
  await until("fieldMap.source().name==='QA local' && el('tile-state').textContent.includes('Map loaded')");
  assert.ok(requests.some(u=>/^\/tiles\?r=test&z=\d+&x=\d+&y=\d+\.png$/.test(u)));
  await call("Page.reload");await until("typeof fieldMap==='object' && fieldMap.source().name==='QA local' && el('tile-state').textContent.includes('Map loaded')");
  assert.equal(await read("el('credit').textContent"),"QA imagery");
  await read("atlas.show('tools');el('source-remove').click()");
  assert.equal(await read("fieldMap.source().id"),"osm");
  console.log("PASS home and startup, grid and UTC, icon size, POS visibility, station source/symbol/distance/bearing, custom tile rendering, templates, source persistence and removal");
 }finally{ws.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
