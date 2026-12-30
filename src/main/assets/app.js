if(!Element.prototype.replaceChildren)Element.prototype.replaceChildren=function(...children){while(this.firstChild)this.removeChild(this.firstChild);for(const child of children)this.appendChild(typeof child==='string'?document.createTextNode(child):child);};
const el=id=>document.getElementById(id), map=el("map"), ctx=map.getContext("2d");
let nodes,roads,places,graph,origin,path=[],center,scale,stations=new Map(),unpositioned=new Map(),posPoints=[];
const symbolImages=new Map();
function drawPoint(name,p){
 const [x,y]=xy(p);if(x< -50||y< -50||x>map.clientWidth+50||y>map.clientHeight+50)return;
 const table=p.table||'/';
 const source=fieldMap.symbol(p);
 let image=symbolImages.get(source);
 if(!image){image=new Image();symbolImages.set(source,image);image.onload=()=>draw();image.src=source;}
 if(image.complete&&image.naturalWidth)ctx.drawImage(image,x-fieldMap.size()/2,y-fieldMap.size()/2,fieldMap.size(),fieldMap.size());
 else{ctx.fillStyle='#ab402a';ctx.fillRect(x-3,y-3,7,7);}
 if(/^[A-Z0-9]$/.test(table)){ctx.fillStyle='white';ctx.fillRect(x-5,y-12,10,13);ctx.fillStyle='black';ctx.fillText(table,x-4,y-2);}
 if(atlas.label(name,x,y,ctx.measureText(name).width)){ctx.strokeStyle='white';ctx.lineWidth=3;ctx.strokeText(name,x+fieldMap.size()/2+3,y+4);ctx.fillStyle='#173536';ctx.fillText(name,x+fieldMap.size()/2+3,y+4);}
}
function setPositions(data,locate=false){
 posPoints=JSON.parse(data);el('pos-list').replaceChildren(...posPoints.map((p,i)=>new Option(p.name,i)));
 if(locate&&posPoints.length&&el("pos-visible").checked)center=posPoints[0];draw();
}
const km=(a,b)=>111.2*Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos((a.lat+b.lat)*Math.PI/360));
let driving,streetNames,driveWays,restrictions,fix,cues=[],destination=null,deviations=0,lastReroute=0;function loadRegion(xml){
 const doc=new DOMParser().parseFromString(xml,"application/xml");
 const cars=new Map(),names=new Map(),wayIds=new Map(),turns=new Map();const points=new Map(),ways=[],entries=[],edges=new Map();
 const tags=e=>Object.fromEntries([...e.children].filter(x=>x.tagName==="tag").map(x=>[x.getAttribute("k"),x.getAttribute("v")]));
 function address(t,p){const label=[t["addr:housenumber"],t["addr:street"]].filter(Boolean).join(" ")||t.name;if(label)entries.push({label,p});}
 for(const n of doc.querySelectorAll("node")){const p={id:n.id||n.getAttribute("id"),lat:+n.getAttribute("lat"),lon:+n.getAttribute("lon")};points.set(p.id,p);address(tags(n),p);}
 for(const w of doc.querySelectorAll("way")){
  const t=tags(w),refs=[...w.querySelectorAll("nd")].map(n=>points.get(n.getAttribute("ref")));
  const first=refs.find(Boolean);if(!first)continue;address(t,first);
  if(!t.highway)continue;
  const walk=!["motorway","motorway_link","trunk","trunk_link","construction","proposed","raceway"].includes(t.highway)&&!["no","private"].includes(t.foot||t.access);
  for(let i=1;i<refs.length;i++){const a=refs[i-1],b=refs[i];if(!a||!b)continue;ways.push([a,b]);
   const permitted=/^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^(residential|living_street|service|unclassified)$/.test(t.highway)&&!["no","private"].includes(t.motorcar||t.motor_vehicle||t.vehicle||t.access);
   if(permitted){const direction=t.oneway||(t.junction==="roundabout"||t.highway==="motorway"?"yes":"no");for(const [from,to] of [[a,b],[b,a]]){if(from===a&&direction==="-1"||from===b&&["yes","true","1"].includes(direction))continue;if(!cars.has(from))cars.set(from,[]);if(!cars.has(to))cars.set(to,[]);cars.get(from).push(to);names.set(from.id+"/"+to.id,t.name||"unnamed road");wayIds.set(from.id+"/"+to.id,w.id||w.getAttribute("id"));}}
if(walk){for(const [s,d] of [[a,b],[b,a]]){if(!edges.has(s))edges.set(s,[]);edges.get(s).push(d);}}}
 }
 if(!ways.length||!edges.size)throw Error("Region needs mapped streets and walking paths");
 for(const relation of doc.querySelectorAll("relation")){
  const t=tags(relation);
  const rule=t["restriction:motorcar"]||t["restriction:motor_vehicle"]||t.restriction;
  if(t.type!=="restriction"||!rule||!/^no_|^only_/.test(rule)||/(^|;)(motorcar|motor_vehicle|vehicle)(;|$)/.test(t.except||""))continue;
  const members=[...relation.children].filter(e=>e.tagName==="member");
  const via=members.filter(e=>e.getAttribute("role")==="via");
  if(via.length!==1||via[0].getAttribute("type")!=="node")continue;
  const from=members.find(e=>e.getAttribute("role")==="from")?.getAttribute("ref");
  const to=members.find(e=>e.getAttribute("role")==="to")?.getAttribute("ref");
  if(!from||!to)continue;
  const node=via[0].getAttribute("ref");
  if(!turns.has(node))turns.set(node,[]);
  turns.get(node).push({from,to,only:rule.startsWith("only_"),uTurn:rule.endsWith("_u_turn")});
 }
 driving=cars;streetNames=names;driveWays=wayIds;restrictions=turns;cues=[];destination=null;nodes=points;roads=ways;places=entries;graph=edges;origin=null;path=[];
 const bounds=doc.querySelector("bounds");
 center=bounds?{lat:(+bounds.getAttribute("minlat")+ +bounds.getAttribute("maxlat"))/2,lon:(+bounds.getAttribute("minlon")+ +bounds.getAttribute("maxlon"))/2}:ways[0][0];
 scale=bounds?Math.min(120000,0.9*map.clientWidth/Math.max(.001,+bounds.getAttribute("maxlon")- +bounds.getAttribute("minlon"))):80000;
 scale=Math.max(256/360,scale);
 el("directions").textContent="Choose a starting address.";search();draw();
}
let locationResults=[],locationRequest=0,locationQuery="",locationBusy=false;
function referenceLocation(){return fix||center||{lat:NaN,lon:NaN};}
function coordinateText(p){return p.lat.toFixed(6)+", "+p.lon.toFixed(6);}
function locationLabel(result){const coordinates=coordinateText(result.p);return result.label===coordinates?coordinates:result.label+" · "+coordinates;}
function validLocation(p){return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;}
function showLocationResults(results,message,choose=false){
 locationResults=results.filter(r=>validLocation(r.p));
 el("places").replaceChildren(...locationResults.map((r,i)=>new Option(locationLabel(r),i)));
 if(choose&&locationResults.length>1)el("places").selectedIndex=-1;
 el("location-status").textContent=message;
 if(el("places").selectedIndex>=0)showLocationPreview();
}
function showLocationPreview(){
 const result=locationResults[el("places").value];
 if(result)el("location-status").textContent=locationLabel(result)+(result.explanation?" · "+result.explanation:"");
}
function search(){
 locationQuery=el("query").value.trim();locationRequest++;locationBusy=false;el("find-location").disabled=false;
 const ref=referenceLocation();
 const parsed=JSON.parse(Radio.parseLocation(locationQuery,ref.lat,ref.lon));
 if(parsed.results.length){showLocationResults(parsed.results.map(r=>({label:r.label,p:{lat:r.lat,lon:r.lon},explanation:r.explanation})),"");return;}
 const q=locationQuery.toLowerCase();
 if(!q||parsed.needsLookup){
  const matches=places.filter(p=>p.label.toLowerCase().includes(q)).slice(0,80);
  showLocationResults(matches,matches.length?"Choose a local result, or find an address online.":"Select Find location to look up this address or shared map link.",true);
 }else showLocationResults([],parsed.error||"Check this location.");
}
function findLocation(){
 if(locationBusy)return;
 if(!el("query").value.trim()){el("location-status").textContent="Enter an address, coordinates, Plus Code or Google Maps link.";return;}
 search();
 const ref=referenceLocation(),parsed=JSON.parse(Radio.parseLocation(locationQuery,ref.lat,ref.lon));
 if(!parsed.needsLookup)return;
 locationBusy=true;el("find-location").disabled=true;el("location-status").textContent="Finding location…";
 Radio.findLocation(locationQuery,ref.lat,ref.lon,locationRequest);
}
function receiveLocationResults(result){
 if(result.requestId!==locationRequest||result.input!==el("query").value.trim())return;
 locationBusy=false;el("find-location").disabled=false;
 showLocationResults((result.results||[]).map(r=>({label:r.label,p:{lat:r.lat,lon:r.lon},explanation:r.explanation})),result.error||"Choose a location, then set the start or request directions.",true);
}
function selected(){return locationQuery===el("query").value.trim()?locationResults[el("places").value]?.p:null;}
function requireDestination(){
 const p=selected();if(p)return p;
 if(el("query").value.trim())findLocation();
 el("directions").textContent="Choose a matching location from the results, then request directions.";
 return null;
}
function snap(p,network=graph){let best=null,dist=.25;for(const n of network.keys()){const d=km(n,p);if(d<dist){best=n;dist=d;}}return best;}
function route(a,b,network=graph){
 const byTurn=network===driving, key=(node,previous)=>byTurn&&restrictions.has(node.id)?node.id+"/"+(previous?.id||""):node.id;
 const first={node:a,previous:null,cost:0,id:key(a,null),parent:null};
 const queue=[first],distance=new Map([[first.id,0]]);
 function push(entry){
  let i=queue.length;queue.push(entry);
  while(i>0){const parent=(i-1)>>1;if(queue[parent].cost<=entry.cost)break;queue[i]=queue[parent];i=parent;}
  queue[i]=entry;
 }
 function pop(){
  const root=queue[0],end=queue.pop();
  if(!queue.length)return root;
  let i=0;
  while(i*2+1<queue.length){
   let child=i*2+1;
   if(child+1<queue.length&&queue[child+1].cost<queue[child].cost)child++;
   if(end.cost<=queue[child].cost)break;
   queue[i]=queue[child];i=child;
  }
  queue[i]=end;return root;
 }
 while(queue.length){
  const entry=pop(),n=entry.node;
  if(entry.cost!==distance.get(entry.id))continue;
  if(n===b){const points=[];for(let step=entry;step;step=step.parent)points.push(step.node);return [points.reverse(),entry.cost];}
  const rules=byTurn?restrictions.get(n.id):null;
  const from=rules&&entry.previous?driveWays.get(entry.previous.id+"/"+n.id):null;
  for(const next of network.get(n)||[]){
   if(from){
    const to=driveWays.get(n.id+"/"+next.id);
    if(rules.some(rule=>rule.from===from&&(rule.only?(to!==rule.to || (rule.uTurn&&next!==entry.previous)):
      (to===rule.to&&(!rule.uTurn||next===entry.previous)))))continue;
   }
   const cost=entry.cost+km(n,next),id=key(next,n);
   if(cost<(distance.get(id)??Infinity)){
    distance.set(id,cost);push({node:next,previous:n,cost,id,parent:entry});
   }
  }
 }
 return [[],0];
}
function xy(p){return mapView.screen(p);}
function draw(){if(!roads || !map.clientWidth || !map.clientHeight)return;const ratio=Math.min(3,window.devicePixelRatio||1),w=Math.round(map.clientWidth*ratio),h=Math.round(map.clientHeight*ratio);
 if(map.width!==w||map.height!==h){map.width=w;map.height=h;}
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,map.clientWidth,map.clientHeight);ctx.font="bold 12px sans-serif";
 const baseReady=mapView.tiles();estimateDownload();function line(a,b){ctx.moveTo(...xy(a));ctx.lineTo(...xy(b));}ctx.beginPath();if(!baseReady)for(const [a,b] of roads)line(a,b);ctx.strokeStyle="#adb8a8";ctx.lineWidth=3;ctx.stroke();ctx.beginPath();for(let i=1;i<path.length;i++)line(path[i-1],path[i]);ctx.strokeStyle="#176ca5";ctx.lineWidth=5;ctx.stroke();tails.paint(line);atlas.markers();if(fix){const [x,y]=xy(fix);ctx.fillStyle=atlas.fresh()?"#005db8":"#626968";ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.fill();ctx.fillText(atlas.fresh()?"My location":"Last fix · "+atlas.since(fix.time),x+8,y);}for(const [name,p] of stations)if(mapAllows(p))drawPoint(name,p);if(el("pos-visible").checked)for(const p of posPoints)drawPoint(p.name,p);fieldMap.paint();paintDownloadArea();}
function callsign(id){return el(id).value.trim().toUpperCase();}
let selectedChat=null,pendingMessage=null, nextSendRequest=0;
const chatPage=Date.now().toString(36);
const chatDrafts=new Map();
function draftKey({account,peer,group}){return JSON.stringify([account,peer,group]);}
function rememberDraft(){
 if(!selectedChat || el("qso-panel").hidden)return;
 const key=draftKey(selectedChat),body=el("message").value;
 if(body)chatDrafts.set(key,body);else chatDrafts.delete(key);
}
function restoreDraft(){el("message").value=selectedChat?chatDrafts.get(draftKey(selectedChat))||"":"";}
function history(){
 const account=callsign("call"),peer=el("qso-panel").hidden?"":callsign("peer"),group=peer?activeGroup:"";
 if(selectedChat?.account===account&&selectedChat.peer===peer&&selectedChat.group===group)return;
 if(selectedChat && selectedChat.account!==account){
  el("inbox-list").replaceChildren();el("inbox-open").textContent="Messages";el("inbox-open").setAttribute("aria-label","Messages");
 }
 selectedChat={account,peer,group};
 el("chat-status").textContent="";shownRows=[];el("earlier-chat").hidden=true;el("history").replaceChildren();
 Radio.selectChat(account,peer,group);
}
function queueMessage(action=activeGroup?"CQ":""){
 if(el("qso-panel").hidden || pendingMessage)return;
 history();
 const body=action==="J"||action==="U"?"":el("message").value;
 pendingMessage={...selectedChat,body,action,request:chatPage+"-"+(++nextSendRequest)};
 el("send").disabled=true;el("chat-status").textContent="";
 Radio.queueChat(pendingMessage.account,pendingMessage.peer,body,pendingMessage.group,action,pendingMessage.request);
}
function receive(type,data){
 if(type==="tileEstimate"){showEstimate(JSON.parse(data));return;}
 if(typeof updateStrip==="function")updateStrip(type,data);
 if(type==="inbox"){showInbox(JSON.parse(data));return;}
 if(type==="openQso"){const [account,peer,group]=JSON.parse(data);if(account===callsign("call"))openChat(peer,group);return;}
 if(type==="beaconResult"){el("beacon-state").textContent=data||"No beacon sent yet";return;}
 if(type==="areaRemoved"){atlas.removed(data);return;}
 if(type==="coverageStatus"){atlas.coverageResult(JSON.parse(data));return;}
 if(type==="downloadStatus"){atlas.downloaded(data);el("download-state").textContent=data;if(!data.startsWith("Downloading"))mapView.refreshOffline();return;}
 if(type==="locationResults"){receiveLocationResults(JSON.parse(data));return;}
 if(type==="positions"){setPositions(data,true);return;}
 if(type==="positionsStatus"){el('pos-description').textContent=data;return;}
 if(type==="setupReading"){el("setupReading").textContent+=" · "+data;return;}
 if(type==="networkTnc"){const [name,host,port]=JSON.parse(data),b=document.createElement("button");b.textContent=name+" · "+host+" · "+port;b.onclick=()=>{el("tnc-kind").value="tcp";el("tnc-protocol").value="KISS";showTncFields();el("tnc-host").value=host;el("tnc-port").value=port;};el("found").append(b);return;}
 if(type==="tncStatus"||type==="hfStatus"){
  el(type==="hfStatus"?"hf-status":"tnc-status").textContent=data;
  el("radio-state").textContent="VHF · "+el("tnc-status").textContent+" / HF · "+el("hf-status").textContent;
  return;
 }
 if(type==="tncConflict"){el("tnc-conflict").textContent=data;return;}
 if(type==="tracking"){el("tracking-state").textContent=data==="on"?"GPS tracking":"GPS off";el("gps").textContent=data==="on"?"Stop GPS":"Start GPS";return;}
 if(type==="diagnostic"){el("diagnostic").textContent=data;return;}
 if(type==="tncDevices"){
  const {kind,devices}=JSON.parse(data);
  if(kind!==el("tnc-kind").value)return;
  const selected=el("tnc-device").value || Radio.read(tncKey("tnc-device-"+kind));
  el("tnc-device").replaceChildren(...devices.map(({name,id})=>new Option(name,id)));
  if(devices.some(device=>device.id===selected))el("tnc-device").value=selected;
  el("tnc-devices-status").textContent=devices.length?"":kind==="usb"?"Attach a supported USB serial TNC.":kind==="ble"?"No nearby KISS BLE TNC found.":"Pair your Bluetooth Classic TNC in Android Settings.";
  return;
 }
 if(type==="tncDeviceError"){const {kind,message}=JSON.parse(data);if(kind===el("tnc-kind").value)el("tnc-devices-status").textContent=message;return;}

 if(type==="isCounters"){el("is-counts").textContent=data;return;}
 if(type==="status"){el("status").textContent=data;return;}
 if(type==="chatSendError"){
  const {request,message}=JSON.parse(data);
  if(pendingMessage?.request!==request)return;
  const sameThread=selectedChat && draftKey(selectedChat)===draftKey(pendingMessage);
  pendingMessage=null;el("send").disabled=false;
  if(sameThread && !el("qso-panel").hidden)el("chat-status").textContent=message;
  else showStripNotice("chatSendError",message);
  return;
 }
 if(type==="queued"){
  const entry=JSON.parse(data);
  if(pendingMessage?.request===entry.request){
   pendingMessage=null;el("send").disabled=false;
   if(entry.action===""||entry.action==="CQ"){
    const key=draftKey(entry);
    if(chatDrafts.get(key)===entry.body)chatDrafts.delete(key);
    if(!el("qso-panel").hidden && draftKey(selectedChat)===key && el("message").value===entry.body)el("message").value="";
   }
  }
  return;
 }
 if(type==="history"){
  const {account,peer,group,rows,earlier}=JSON.parse(data);
  if(!selectedChat || draftKey(selectedChat)!==draftKey({account,peer,group}))return;
  const list=el("history"),previous=list.scrollHeight,offset=list.scrollTop;
  const pinned=!shownRows.length || previous-offset-list.clientHeight<12;
  const prepended=shownRows.length && rows.length && rows[0].id<shownRows[0].id;
  el("earlier-chat").hidden=!earlier;
  const entries=rows.map(row=>{
   const p=document.createElement("p");
   p.dataset.status=row.status;p.dataset.id=row.id;p.dataset.unread=row.unread;
   p.className=row.outgoing?"sent":"received";
   const meta=document.createElement("small");meta.textContent=[row.outgoing?"You":row.sender||peer,new Date(row.time).toLocaleString(),row.outgoing?row.status.toLowerCase().replace(/_/g," "):""].filter(Boolean).join(" · ");
   p.append(document.createTextNode(row.body),meta);
   return p;
  });
  el("history").replaceChildren(...(entries.length?entries:peer?[Object.assign(document.createElement("div"),{className:"chat-empty",textContent:"No messages in this conversation yet."})]:[]));shownRows=rows;list.scrollTop=prepended?offset+list.scrollHeight-previous:pinned?list.scrollHeight:offset;requestAnimationFrame(markVisibleChat);
  return;
 }
 if(type==="mapLocation"){
  fix=JSON.parse(data);tails.gps(fix);atlas.locationChanged();const requestedForCoFollow=coRequest;coRequest=false;
  if(atlas.resultFix()){draw();return;}
  if(followCall){updateFollow();setCameraFeedback(el("follow-state").textContent,"follow");}
  else if(!requestedForCoFollow){center=fix;setCameraFeedback("Centered on your location","center");}
  draw();return;
 }
 if(type==="mapLocationError"){coRequest=false;if(data.includes("Allow location"))clearInterval(coTimer);atlas.fixError(data);setCameraFeedback(data,"error");return;}
 if(type==="gps"){fix=JSON.parse(data);tails.gps(fix);atlas.locationChanged();if(!el("station-menu").hidden)stationDetails();if(followCall)updateFollow();else if(el("follow").checked)center=fix;atlas.update();draw();return;}
 if(type==="regionReady"){loadImportedRegion();return;}
 if(type==="stations"){
  stations=new Map();unpositioned=new Map();
  for(const point of JSON.parse(data)){(Number.isFinite(point.lat)&&Number.isFinite(point.lon)?stations:unpositioned).set(point.name,point);}
  tails.receive(stations);atlas.renderStations();if(!el("station-menu").hidden)stationDetails();updateFollow();
  draw();
 }
}
el("query").oninput=search;el("query").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();findLocation();}};
el("find-location").onclick=findLocation;el("places").onchange=showLocationPreview;
el("location-service").oninput=()=>{el("location-service-status").textContent="";};
el("location-service").value=Radio.locationSearchUrl();el("save-location-service").onclick=()=>{
 const error=Radio.setLocationSearchUrl(el("location-service").value);el("location-service-status").textContent=error||"Search service saved.";
};el("importer").onclick=()=>Radio.region();mapView.install();installFieldTools();tails.install();
el("my-location").onclick=()=>{stopFollowing();coRequest=false;setCameraFeedback("Getting your location…","request");Radio.locateMap();};
el("connect").onclick=()=>{if(!saveReceive()||!el("pass").reportValidity()||!saveCall())return;Radio.save("is-pass",el("pass").value);Radio.save("is-account",callsign("call"));el("status").textContent="Connecting…";Radio.connect(el("host").value.trim(),+el("port").value,callsign("call"),el("pass").value,center.lat,center.lon);};el("stop").onclick=()=>Radio.disconnect();
el("message").oninput=()=>{el("chat-status").textContent="";};
el("chat-compose").onsubmit=event=>{event.preventDefault();queueMessage();};
el("peer").oninput=()=>el("peer").setCustomValidity("");
el("call").oninput=()=>{rememberDraft();history();restoreDraft();};el("call").value=Radio.read("call")||localStorage.call||"";Radio.importChats(localStorage.chats||"",localStorage.outbox||"");history();window.onresize=draw;loadRegion(localStorage.region||Radio.sample());
let openingRegion=false;
async function loadImportedRegion(){
 if(openingRegion)return;
 openingRegion=true;
 try{
  const response=await fetch("https://maps.aprserja.invalid/region.osm",{cache:"no-store"});
  if(!response.ok)throw Error("Unable to open imported map");
  loadRegion(await response.text());atlas.restore();
  localStorage.removeItem("region");
 }catch(error){el("directions").textContent=error.message;}
 finally{openingRegion=false;}
}
if(Radio.hasImportedRegion())loadImportedRegion();


function bearing(a,b){return Math.atan2((b.lon-a.lon)*Math.cos(a.lat*Math.PI/180),b.lat-a.lat)*180/Math.PI;}
el("gps").onclick=()=>el("gps").textContent==="Stop GPS"?Radio.stopTracking():Radio.track();
function distanceToSegment(point,a,b){
 const f=Math.cos(point.lat*Math.PI/180);
 const x=(a.lon-point.lon)*f,y=a.lat-point.lat;
 const dx=(b.lon-a.lon)*f,dy=b.lat-a.lat;
 const length=dx*dx+dy*dy;
 const t=length?Math.max(0,Math.min(1,-(x*dx+y*dy)/length)):0;
 return 111.2*Math.hypot(x+t*dx,y+t*dy);
}
el("primary-band").value=Radio.read("primary-band")||"VHF";
el("primary-band").onchange=()=>Radio.save("primary-band",el("primary-band").value);
const tncSettings=["tnc-kind","tnc-protocol","tnc-baud","tnc-host","tnc-port","tnc-channel","tnc-path","tnc-ssid","tnc-msg-paths","tnc-msg-choice","tnc-report-paths"];
const editingHF=()=>el("tnc-band").value==="hf";
const tncKey=id=>(editingHF()?"hf-":"")+id;
function saveRadioFields(){
 const values=Object.fromEntries(tncSettings.map(id=>[id,el(id).value]));
 return Radio.saveRadioFields(editingHF(),JSON.stringify(values));
}
const portDefaults=Object.fromEntries(tncSettings.map(id=>[id,el(id).value]));
const tncDrafts={};
let editedBand="vhf";
function loadBand(){
 const hf=editingHF(), band=el("tnc-band").value;
 const defaults=hf?{...portDefaults,"tnc-kind":"tcp","tnc-port":"","tnc-path":""}:portDefaults;
 for(const id of tncSettings)el(id).value=tncDrafts[band]?.[id]??(Radio.read(tncKey(id))||defaults[id]);
 editedBand=band;
 el("hf-tip").hidden=!hf;
 el("tnc-tx").checked=false;
 el("tnc-connect").textContent=hf?"Connect HF":"Connect VHF";
 el("tnc-stop").textContent=hf?"Disconnect HF":"Disconnect VHF";
 el("tnc-save-status").textContent=el("tnc-conflict").textContent="";
 showTncFields();
}
el("tnc-band").onchange=()=>{
 tncDrafts[editedBand]=Object.fromEntries(tncSettings.map(id=>[id,el(id).value]));
 loadBand();
};
function showTncProtocol(){
 const kind=el("tnc-kind").value, protocol=el("tnc-protocol");
 for(const option of protocol.options){
  option.disabled=(option.value==="AGW"&&kind!=="tcp")||(kind==="ble"&&option.value!=="KISS");
 }
 if(protocol.selectedOptions[0]?.disabled)protocol.value="KISS";
 el("tnc-channel-label").hidden=protocol.value==="TNC2";
 el("tnc-channel").max=protocol.value==="AGW"?255:15;
}
function showTncFields(){
 showTncProtocol();
 const kind=el("tnc-kind").value;
 el("tnc-device-fields").hidden=kind==="tcp";
 el("tnc-usb-fields").hidden=kind!=="usb";
 el("tnc-tcp-fields").hidden=kind!=="tcp";
 el("tnc-device").replaceChildren();
 el("tnc-devices-status").textContent=kind==="tcp"?"":"Refresh to list TNC devices.";
 if(kind==="usb")Radio.listTncDevices(kind);
}
el("tnc-kind").onchange=showTncFields;
el("tnc-protocol").onchange=()=>{
 const port=el("tnc-port"), protocol=el("tnc-protocol").value;
 if(protocol==="AGW"&&port.value==="8001")port.value="8000";
 if(protocol==="KISS"&&port.value==="8000")port.value="8001";
 showTncProtocol();
};
el("tnc-refresh").onclick=()=>{
 const kind=el("tnc-kind").value;
 el("tnc-devices-status").textContent=kind==="ble"?"Scanning for nearby KISS TNCs…":"Refreshing devices…";
 Radio.listTncDevices(kind);
};
el("tnc-stop").onclick=()=>Radio.disconnectTnc(editingHF());
el("tnc-connect").onclick=()=>{
 const call=callsign("call"),kind=el("tnc-kind").value,device=el("tnc-device").value;
 const channel=el("tnc-channel"),port=el("tnc-port"),protocol=el("tnc-protocol").value;
 if((protocol!=="TNC2"&&(!channel.value||!channel.reportValidity()))||(kind==="tcp"&&(!port.value||!port.reportValidity())))return;
 if(kind!=="tcp"&&!device){el("tnc-devices-status").textContent="Refresh and select a TNC device.";return;}
 if(!saveRadioFields()||!Radio.save("call",call)){el("tnc-conflict").textContent="Unable to save radio settings";return;}
 if(kind==="bluetooth")Radio.save(tncKey("tnc-device-"+kind),device);
 el("call").value=call;
 history();
 el("tnc-conflict").textContent="";
 Radio.connectTnc(editingHF(),kind,protocol,device,el("tnc-host").value,+port.value,+el("tnc-baud").value,protocol==="TNC2"?0:+channel.value,call,el("tnc-path").value,el("tnc-tx").checked);
};
loadBand();

el("discover").onclick=()=>{el("found").replaceChildren();Radio.discoverNetwork();};
el("beacon").value=Radio.read("beacon")||"off";
el("beacon").onchange=()=>Radio.save("beacon",el("beacon").value);
el("gpx").checked=Radio.read("gpx")!=="off";
el("gpx").onchange=()=>Radio.save("gpx",el("gpx").checked?"on":"off");

el("setupQuery").onclick=()=>{el("setupReading").textContent="Mobilinkd query";Radio.querySetup(editingHF());};

el("exportGpx").onclick=()=>Radio.exportGpx();
el('pos-import').onclick=()=>Radio.importPositions();
el('pos-locate').onclick=()=>{const p=posPoints[Number(el('pos-list').value)];if(p){el("pos-visible").checked=true;localStorage["pos-visible"]="on";center=p;el('pos-description').textContent=p.name+' · '+p.comment;draw();}};
el('pos-clear').onclick=()=>{Radio.save('pos_points','[]');Radio.save('pos_status','');setPositions('[]');el('pos-description').textContent='';};
el('updates').onclick=()=>Radio.updates();
setPositions(Radio.read('pos_points')||'[]');
el('pos-description').textContent=Radio.read('pos_status')||'';

el('version').textContent=Radio.version();

fieldMap.install();atlas.install();

function saveCall(){
 const field=el("call"),account=callsign("call");
 field.setCustomValidity(/^[A-Z0-9]{3,6}(-[1-9A-Z][0-9A-Z]?)?$/.test(account)&&account.length<=9?"":"Enter a callsign with an optional SSID.");
 if(!field.reportValidity())return false;
 const ok=Radio.save("call",account);
 el("call-status").textContent=ok?"Saved "+account:"Could not save callsign";
 if(ok){field.value=account;history();estimateDownload();}
 return ok;
}
el("call").addEventListener("input",()=>{el("call").setCustomValidity("");el("call-status").textContent=""});
el("save-call").onclick=()=>{if(saveCall())el("call").blur()};
for(const id of ["host","port","pass"])el(id).value=Radio.read("is-"+id)||el(id).defaultValue;
installReceive();
function keyboardAction(id,hint,action){
 const input=el(id);input.enterKeyHint=hint;
 input.addEventListener("keydown",event=>{
  if(event.key!=="Enter"||event.isComposing||event.repeat)return;
  event.preventDefault();action();
 });
}
for(const [id,next] of [["host","port"],["port","pass"],["source-name","source-template"],["source-template","source-credit"],["tnc-host","tnc-port"]])
 keyboardAction(id,"next",()=>{if(el(id).reportValidity())el(next).focus()});
for(const [id,button] of [["call","save-call"],["pass","connect"],["message","send"],["location-service","save-location-service"],["source-credit","source-save"]])
 keyboardAction(id,id==="message"?"send":"done",()=>el(button).click());

el("tnc-panel").addEventListener("input",()=>{el("tnc-save-status").textContent="";});
el("save-tnc-fields").onclick=()=>{
 const fields=tncSettings.map(el);
 if(!fields.filter(field=>field.getClientRects().length).every(field=>field.reportValidity()))return;
 const saved=saveRadioFields();
 el("tnc-save-status").textContent=saved?"Port settings saved":"Could not save all port settings";
 if(saved)document.activeElement?.blur();
};
for(const id of ["tnc-port","tnc-channel","tnc-path"])
 keyboardAction(id,"done",()=>el("save-tnc-fields").click());
keyboardAction("area-name","done",()=>{
 el("area-name").blur();estimateDownload();el("download-start").focus();
});
