// SPDX-License-Identifier: AGPL-3.0-only
const atlas=(()=>{
 let panel="map",place=null,start=null,trip=null,requestFix=false,progress=0,muted=localStorage.voiceMuted==="true";
 let maneuverList=[],remainingKm=[],offRoute=0,lastReplan=0,spoken=-1,downloadArea=null;
 let occupied=[],selectedCall="",labels=localStorage.mapLabels||"auto",coverageFrame="",coverageRequest="";
 const titles={search:"Search results",place:"Selected place",trip:"Directions",station:"Station details",stations:"Heard stations",messages:"Messages",tools:"Field tools",offline:"Offline maps"};
 function show(name){
  const restoringMap=["stations","messages"].includes(panel) && !["stations","messages"].includes(name);
  panel=name;el("workspace").dataset.screen=name;el("search-bar").hidden=!["tools","search"].includes(name);Radio.panelOpen(name!=="map",["map","place","station","trip","search"].includes(name));el("sheet").hidden=name==="map";el("sheet-title").textContent=titles[name]||"";
  document.querySelectorAll("[data-panel]").forEach(p=>p.hidden=p.dataset.panel!==name);
  document.querySelectorAll("[data-nav]").forEach(b=>b.setAttribute("aria-current",String(b.dataset.nav===name||b.dataset.nav==="map"&&["place","trip","search","station"].includes(name))));
  el("sheet").scrollTop=0;
  if(name==="stations")renderStations();
  if(name==="offline"){estimateKey="";areas();}
  if(restoringMap && followCall)updateFollow();
  draw();
 }
 let distanceTimer;
 function locationChanged(){
  if(panel==="stations" && el("station-sort").value==="distance")renderStations();
 }
 function renderStations(){
  if(panel!=="stations")return;
  const query=el("station-search").value.trim().toUpperCase();
  const entry=call=>stations.get(call)||unpositioned.get(call);
  const source=el("station-source").value;
  const matches=[...stations.keys(),...unpositioned.keys()].filter(call=>{
   if(!call.toUpperCase().includes(query))return false;
   const via=entry(call).source||"";
   return source==="all" || (source==="rf" && via.startsWith("RF")) ||
    (source==="direct" && via.startsWith("RF · direct")) || (source==="is" && via==="APRS-IS") ||
    (source==="other" && via.startsWith("TNC"));
  }).sort();
  const heard=p=>Math.max(p.heard||0,p.weatherAt||0,p.telemetryAt||0);
  if(el("station-sort").value==="recent")matches.sort((a,b)=>heard(entry(b))-heard(entry(a))||a.localeCompare(b));
  clearTimeout(distanceTimer);
  const byDistance=el("station-sort").value==="distance",originLabel=el("station-origin");
  originLabel.hidden=!byDistance;
  const distances=new Map(),miles=el("is-unit").value==="mi";
  if(byDistance){
   const gps=fresh(),origin=gps?fix:center;
   originLabel.textContent=gps?"Nearest first · From your GPS position":"Nearest first · From map center (no current GPS fix)";
   if(gps)distanceTimer=setTimeout(locationChanged,Math.max(1,fix.time+60001-Date.now()));
   const calls=matches.filter(call=>stations.has(call)),coords=[];
   for(const call of calls){const p=stations.get(call);coords.push(p.lat,p.lon);}
   if(calls.length){
    const meters=JSON.parse(Radio.stationDistances(origin.lat,origin.lon,coords));
    meters.forEach((d,i)=>{if(d>=0)distances.set(calls[i],d);});
   }
   matches.sort((a,b)=>(distances.get(a)??Infinity)-(distances.get(b)??Infinity)||a.localeCompare(b));
  }
  const title="Heard stations · "+(query||source!=="all"?matches.length+" of ":"")+(stations.size+unpositioned.size);
  el("sheet-title").textContent=title;
  const list=el("station-list"),empty=el("station-empty");
  const rows=matches.map(call=>{
   const row=document.createElement("li"),button=document.createElement("button");
   button.type="button";button.textContent=call;button.onclick=()=>{
    const point=stations.get(call);
    if(point){center=point;el("follow").checked=false;}stopFollowing();
    el("target-call").replaceChildren(new Option(call,call));stationDetails();show("station");
   };
   if(byDistance){
    const d=distances.get(call),label=document.createElement("span");
    label.style.cssFloat="right";
    label.textContent=d===undefined?"No position":(d/(miles?1609.344:1000)).toFixed(1)+(miles?" mi":" km");
    button.append(label);
   }
   const p=entry(call);
   const secondary={time:heard(p)?new Date(heard(p)).toLocaleTimeString():"",coordinates:Number.isFinite(p.lat)?p.lat.toFixed(5)+", "+p.lon.toFixed(5):"",comment:p.comment,source:p.source}[el("station-secondary").value];
   if(secondary){const sub=document.createElement("small");sub.style.display="block";sub.textContent=secondary;button.append(sub);}
   row.append(button);return row;
  });
  list.replaceChildren(...rows);
  empty.textContent=(stations.size+unpositioned.size)?"No stations match. Check the callsign or choose All sources.":"No stations heard. Check APRS-IS or your TNC in Menu.";
  empty.hidden=matches.length>0;
 }
 function remember(){
  try{localStorage.mapSession=JSON.stringify({trip,start,place,center,scale,progress,followCall,bothStations,resumeCamera});}catch(_){}
 }
 function closePanel(){document.activeElement?.blur();show("map");}
 function fresh(){return fix && Number.isFinite(fix.time) && Date.now()-fix.time>=-2000 && Date.now()-fix.time<60000;}
 function since(time){const minutes=Math.max(0,Math.floor((Date.now()-time)/60000));return minutes===0?"just now":minutes<60?minutes+" min ago":Math.floor(minutes/60)+" h ago";}
 function fromLabel(){return start?.label || "My location";}
 function clearLine(){path=[];cues=[];maneuverList=[];remainingKm=[];progress=0;offRoute=0;spoken=-1;}
 function tripStatus(message){
  el("directions").textContent=message;el("from-name").textContent=fromLabel();
  el("to-name").textContent=trip?.place.label||"Select a destination";
  const guided=trip?.phase==="active",ready=trip?.phase==="preview"||trip?.phase==="paused";
  el("begin-trip").hidden=!ready;el("begin-trip").textContent=trip?.phase==="paused"?"Resume guidance":"Start guidance";
  el("overview").hidden=!path.length;el("mute").hidden=!guided;el("mute").textContent=muted?"Unmute":"Mute";
  el("guidance").hidden=!guided;el("trip-bar").hidden=!trip;
  el("trip-return").textContent=(guided?"Guidance":ready?"Route preview":"Directions")+" · "+(trip?.place.label||"");
  el("drive").setAttribute("aria-pressed",String(trip?.mode==="drive"));el("route").setAttribute("aria-pressed",String(trip?.mode==="walk"));
  el("route-import").hidden=trip?.phase!=="coverage";el("trip-recenter").hidden=!guided;
  if(trip)trip.message=message;
 }
 function pick(p,label,call=null){
  if(!validLocation(p))return;
  place={lat:p.lat,lon:p.lon,label:label||coordinateText(p),call,heard:p.heard||0};
  center=place;el("follow").checked=false;stopFollowing();
  el("place-title").textContent=place.label;el("place-where").textContent=coordinateText(place)+" · "+fieldMap.grid(place)+(place.heard?" · Last heard "+since(place.heard):"");
  show("place");remember();
 }
 function fit(){
  if(!path.length)return;
  let south=90,north=-90,west=180,east=-180;
  for(const p of path){south=Math.min(south,p.lat);north=Math.max(north,p.lat);west=Math.min(west,p.lon);east=Math.max(east,p.lon);}
  mapView.fitPair({lat:south,lon:west},{lat:north,lon:east});draw();
 }
 function build(from){
  clearLine();
  const network=trip.mode==="walk"?graph:driving,a=snap(from,network),b=snap(trip.place,network);
  if(!a||!b){trip.phase="coverage";tripStatus("No routable "+(trip.mode==="walk"?"path":"road")+" near "+(!a&&!b?"either endpoint":!a?"the start":"the destination")+". Import an OSM road region covering the trip.");return false;}
  const [points,length]=route(a,b,network);
  if(points.length<2){trip.phase=points.length?"arrived":"coverage";tripStatus(points.length?"Start and destination meet at the same mapped point.":"No connected route in this road region.");return false;}
  path=points;remainingKm[path.length-1]=0;
  for(let i=path.length-2;i>=0;i--)remainingKm[i]=remainingKm[i+1]+km(path[i],path[i+1]);
  let last="";
  for(let i=0;i<path.length-1;i++){
   const p=path[i],q=path[i+1],street=streetNames.get(p.id+"/"+q.id)|| (trip.mode==="walk"?"the path":"the road");
   const turn=i?(bearing(p,q)-bearing(path[i-1],p)+540)%360-180:0;
   if(!i||street!==last||Math.abs(turn)>55)maneuverList.push({i,text:(!i?"Start on ":turn>30?"Turn right onto ":turn< -30?"Turn left onto ":"Continue on ")+street});
   last=street;
  }
  maneuverList.push({i:path.length-1,text:"Arrive at "+trip.place.label});
  trip.from={lat:from.lat,lon:from.lon};trip.phase="preview";
  const saved=entries().find(area=>coveragePoints(area,path));
  tripStatus(length.toFixed(2)+" km · "+(trip.mode==="walk"?"Walking":"Driving")+" · "+maneuverList[0].text+
   (saved?" · Route inside saved area "+saved.name:" · Offline road route available"));
  return true;
 }
 function plan(mode,point=place){
  if(!point)return;
  requestFix=false;clearLine();trip={place:{...point},mode,phase:"planning"};show("trip");
  const from=start||(fresh()?fix:null);
  if(!from){requestFix=true;tripStatus("Getting your location. You can also search for a place and choose Use as start.");Radio.locateMap();}
  else if(build(from))fit();
  draw();remember();
 }
 function speak(text){if(!muted)Radio.speak(text);}
 function begin(){
  if(!path.length)return;
  trip.phase="active";stopFollowing();el("follow").checked=true;
  if(el("gps").textContent!=="Stop GPS")Radio.track();
  tripStatus("Guidance active");el("maneuver").textContent=maneuverList.find(m=>m.i>=progress)?.text||"Continue";
  el("remaining").textContent=fresh()?"Waiting for the next GPS fix":"Waiting for GPS";closePanel();remember();
 }
 function update(){
  if(!trip||trip.phase!=="active"||!fresh()||path.length<2)return;
  const last=path.length-1;
  let best=progress,d=Infinity;
  for(let i=progress;i<=Math.min(last-1,progress+2);i++){const candidate=distanceToSegment(fix,path[i],path[i+1]);if(candidate<d){best=i;d=candidate;}}
  if(d>.08){
   if(++offRoute>=3&&Date.now()-lastReplan>15000){
    lastReplan=Date.now();if(build(fix)){trip.phase="active";tripStatus("Route recalculated");speak("Route recalculated");}else{show("trip");draw();}
    remember();
   }return;
  }
  offRoute=0;progress=best;
  if(progress===last-1&&km(fix,path[last])<.025){
   trip.phase="arrived";tripStatus("Arrived at "+trip.place.label);speak(trip.message);show("trip");remember();return;
  }
  const next=maneuverList.find(m=>m.i>progress)||maneuverList[maneuverList.length-1];
  const left=km(fix,path[progress+1])+remainingKm[progress+1],toTurn=Math.max(0,left-remainingKm[next.i]);
  el("maneuver").textContent=next.text;el("remaining").textContent=(toTurn<1?Math.round(toTurn*1000)+" m":toTurn.toFixed(1)+" km")+" · "+left.toFixed(1)+" km remaining";
  if(spoken!==next.i&&toTurn<.15){spoken=next.i;speak(next.text);}
  remember();
 }
 function resultFix(){
  if(requestFix&&trip){requestFix=false;if(build(fix))fit();remember();return true;}
  return false;
 }
 function fixError(message){if(requestFix&&trip){requestFix=false;tripStatus(message+" Choose Use GPS to retry or set a start from search.");remember();}}
 function restore(){
  let s;
  try{s=JSON.parse(localStorage.mapSession||"null");}catch(_){}
  // Existing installations keep their previous map session until the first change.
  const saved=Radio.read("station-follow");
  if(saved){
   try{
    const target=JSON.parse(saved);
    s={...s,followCall:target.followCall,bothStations:target.bothStations,resumeCamera:target.resumeCamera};
   }catch(_){}
  }
  if(!s){fieldMap.startHome();return;}
  if(validLocation(s.center)&&Number.isFinite(s.scale)){center=s.center;scale=s.scale;}
  start=validLocation(s.start)?s.start:null;place=validLocation(s.place)?s.place:null;resumeCamera=s.resumeCamera;
  if(s.followCall)startFollowing(s.followCall,!!s.bothStations);
  if(validLocation(s.trip?.place)&&["drive","walk"].includes(s.trip.mode)){
   trip=s.trip;
   if(trip.from && ["active","paused","preview"].includes(trip.phase)){
    const active=trip.phase!=="preview";if(build(trip.from)&&active){trip.phase="paused";progress=Math.min(path.length-2,Math.max(0,s.progress||0));tripStatus("Trip restored · resume when ready");}
   }else tripStatus(trip.message||"Choose a start");
  }
  if(!trip&&!followCall)fieldMap.startHome();
  cameraButton();draw();
  if(saved)remember();
 }
 function pausedCamera(){
  if(!followCall)return;
  resumeCamera={name:followCall,both:bothStations};
  stopFollowing(true);
  remember();
 }
 function cameraButton(){
  const b=el("camera-mode");
  el("camera-actions").hidden=el("camera-stop").hidden=el("unfollow").hidden=b.hidden=!followCall&&!resumeCamera;
  if(b.hidden){b.textContent="";return;}
  b.textContent=followCall?(bothStations?"Co-follow · ":"Following · ")+followCall:"Resume · "+(resumeCamera?.name||"");
 }
 function label(name,x,y,width){
  const chosen=name===followCall||name===selectedCall;
  if(labels==="selected"&&!chosen)return false;
  const left=x+fieldMap.size()/2;const rect=[left,y-9,left+4+width,y+9];
  if(labels==="auto"&&!chosen && occupied.some(r=>rect[0]<r[2]&&rect[2]>r[0]&&rect[1]<r[3]&&rect[3]>r[1]))return false;
  occupied.push(rect);return true;
 }
 function markers(){
  occupied=[];
  const pin=panel==="place"?place:(trip?.place||place);if(!pin)return;
  const [x,y]=xy(pin);ctx.fillStyle="#c65425";ctx.strokeStyle="white";ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y-7,7,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(x,y+2);ctx.lineTo(x-4,y-3);ctx.lineTo(x+4,y-3);ctx.fill();
 }
 function entries(){try{return JSON.parse(localStorage.areaFrames||"[]");}catch(_){return [];}}
 function showArea(a){
  el("area-preset").value=String(a.miles||0);el("area-hint").textContent=a.miles?"Pan to move the "+a.miles+"-mile circle.":"Pan and zoom to fit the area inside the outline.";
  center=a.center;scale=a.scale;el("zoom-low").value=a.low;el("zoom-high").value=a.high;el("area-name").value=a.name;
  stopFollowing();el("follow").checked=false;el("offline-panel").open=true;initializedZoom=true;draw();
 }
 function coveragePoints(a,points){
  if(a.miles)return points.every(p=>{
   const rad=Math.PI/180,dLat=(p.lat-a.center.lat)*rad,dLon=(p.lon-a.center.lon)*rad;
   const h=Math.sin(dLat/2)**2+Math.cos(p.lat*rad)*Math.cos(a.center.lat*rad)*Math.sin(dLon/2)**2;
   return 2*3958.7613*Math.asin(Math.sqrt(Math.min(1,h)))<=a.miles;
  });
  const f=p=>Math.asinh(Math.tan(Math.min(85.05113,Math.max(-85.05113,p.lat))*Math.PI/180));
  return points.every(p=>Math.abs(((p.lon-a.center.lon+540)%360)-180)*a.scale<=a.w/2
    && Math.abs(f(p)-f(a.center))*180/Math.PI*a.scale<=a.h/2);
 }
 function areas(){
  const list=el("area-list");list.replaceChildren();
  for(const a of entries()){
   const card=document.createElement("article"),heading=document.createElement("strong"),detail=document.createElement("p"),actions=document.createElement("div");
   heading.textContent=a.name;
   const roadsHere=snap(a.center,driving)||snap(a.center,graph);
   detail.textContent=(a.partial?"Partial download · ":"")+(a.miles?a.miles+"-mile radius":"Map frame")+" · zoom "+a.low+"–"+a.high+" · "+(roadsHere?"Road data near center":"No road data near center");
   actions.className="row";
   function action(text,handle){const b=document.createElement("button");b.textContent=text;b.onclick=handle;actions.append(b);return b;}
   action("View & verify",()=>{showArea(a);verifyCoverage([a.center.lat,a.center.lon,a.scale*360,a.w,a.h,a.low,a.high,a.miles||0]);});
   action("Fill missing tiles",()=>{beginDownload(a,[a.center.lat,a.center.lon,a.scale*360,a.w,a.h,a.low,a.high,a.miles||0]);});
   const remove=action("Remove",()=>{if(remove.textContent==="Remove"){remove.textContent="Confirm removal";return;}
    Radio.removeArea(JSON.stringify(a),JSON.stringify(entries().filter(e=>e.name!==a.name)));});
   card.append(heading,detail,actions);list.append(card);
  }
  if(!list.children.length)list.textContent="No named areas saved yet.";
 }
 function setCoverageFrame(args){
  const frame=JSON.stringify(args);
  if(coverageFrame===frame)return;
  coverageFrame=frame;coverageRequest="";el("coverage-state").textContent="";
 }
 function verifyCoverage(args=downloadArgs()){
  setCoverageFrame(downloadArgs());
  coverageRequest=Date.now()+"-"+Math.random();
  el("coverage-state").textContent="Checking saved coverage…";
  Radio.verifyTiles(...args,coverageRequest);
 }
 function coverageResult([request,message]){
  if(request===coverageRequest)el("coverage-state").textContent=message;
 }
 function beginDownload(area,args){
  const status=el("download-state");
  if(downloadArea || !Radio.downloadTiles(...args)){
   if(!downloadArea)status.textContent="A map operation is already running.";
   status.scrollIntoView({block:"center"});
   return;
  }
  downloadArea=area;localStorage.pendingArea=JSON.stringify(area);
  el("coverage-state").textContent="";
  status.textContent="Starting download…\nMeasuring Mbps · Estimating time…";
  el("tile-progress").hidden=false;
  el("download-start").disabled=true;
  status.scrollIntoView({block:"center"});
 }
 function download(){
  const args=downloadArgs(),name=el("area-name").value.trim()||("Map at "+coordinateText(center));
  beginDownload({name,center:{lat:center.lat,lon:center.lon},scale,w:args[3],h:args[4],low:args[5],high:args[6],miles:args[7]},args);
 }
 function downloaded(message){
  const bar=el("tile-progress"),counts=message.match(/^Downloading (\d+) \/ (\d+)/);
  bar.hidden=!message.startsWith("Downloading");
  if(counts && +counts[2]>0){bar.max=+counts[2];bar.value=+counts[1];}
  else bar.removeAttribute("value");
  if(bar.hidden){estimateKey="";estimateDownload();}
  else el("download-start").disabled=true;
  if(!downloadArea){try{downloadArea=JSON.parse(localStorage.pendingArea||"null");}catch(_){}}
  if(message.startsWith("Saved ") || message.startsWith("Area removed")){coverageRequest="";el("coverage-state").textContent="";}
  const incomplete=message.startsWith("Canceled")||message.startsWith("Stopped after");
  if(downloadArea&&(incomplete || message.startsWith("Saved ")&&!message.startsWith("Saved coverage"))){
   downloadArea.partial=incomplete;
   const items=entries().filter(a=>a.name!==downloadArea.name);items.unshift(downloadArea);localStorage.areaFrames=JSON.stringify(items);downloadArea=null;delete localStorage.pendingArea;areas();
  }
 }
 function install(){
  document.querySelectorAll("[data-nav]").forEach(b=>b.onclick=()=>{document.activeElement?.blur();if(b.dataset.nav==="messages")showMessagesInbox();else show(b.dataset.nav);});
  el("dismiss").onclick=closePanel;
  el("offline-open").onclick=()=>{stopFollowing();el("follow").checked=false;show("offline");el("offline-panel").open=true;};
  el("download-start").onclick=download;el("sheet").addEventListener("scroll",markVisibleChat,{passive:true});
  el("density").value=labels;el("density").onchange=()=>{labels=el("density").value;localStorage.mapLabels=labels;draw();};
  el("place-open").onclick=()=>{const r=locationResults[el("places").value];if(r)pick(r.p,r.label);};
  el("places").onchange=()=>{showLocationPreview();el("place-open").click();};
  el("query").onfocus=()=>show("search");
  el("query").oninput=()=>{show("search");search();};
  const submit=()=>{el("query").blur();show("search");findLocation();if(locationResults.length===1&&!locationBusy)el("place-open").click();};
  el("search-bar").onsubmit=e=>{e.preventDefault();submit();};el("find-location").onmousedown=e=>e.preventDefault();el("find-location").onclick=null;el("query").onkeydown=null;
  el("place-route").onclick=()=>plan("drive");el("drive").onclick=()=>plan("drive",trip?.place||place);el("route").onclick=()=>plan("walk",trip?.place||place);
  el("start").onclick=()=>{if(!place)return;start={...place};if(trip)plan(trip.mode,trip.place);else{el("query").value="";show("search");el("query").focus();search();}remember();};
  el("origin-gps").onclick=()=>{start=null;if(trip)plan(trip.mode,trip.place);};
  el("begin-trip").onclick=begin;el("mute").onclick=()=>{muted=!muted;localStorage.voiceMuted=muted;tripStatus(trip.message);};
  el("overview").onclick=()=>{el("follow").checked=false;closePanel();fit();remember();};
  el("trip-return").onclick=()=>show("trip");el("trip-recenter").onclick=()=>{el("follow").checked=true;if(fresh()){center=fix;draw();}else Radio.locateMap();};
  el("end-trip").onclick=()=>{trip=null;start=null;place=null;requestFix=false;clearLine();tripStatus("");closePanel();remember();};
  el("route-import").onclick=()=>Radio.region();
  el("station-nav").onclick=()=>{const p=stations.get(el("target-call").value);if(p){pick(p,p.name,p.name);plan("drive");}};
  for(const id of ["station-sort","station-secondary","station-source"]){
   const field=el(id);field.value=localStorage[id]||field.value;
   field.onchange=()=>{localStorage[id]=field.value;el("station-list").scrollTop=0;renderStations();};
  }
  el("station-search").oninput=()=>{el("station-list").scrollTop=0;renderStations();};
  el("camera-mode").onclick=()=>{if(resumeCamera&&!followCall){startFollowing(resumeCamera.name,resumeCamera.both);draw();}else show("stations");};
  window.addEventListener("pagehide",remember);document.addEventListener("visibilitychange",()=>{if(document.hidden)remember();});
  new ResizeObserver(()=>draw()).observe(el("map-stage"));
  setInterval(()=>{if(fix)draw();},30000);
  show("map");if(!Radio.hasImportedRegion())restore();
 }
 return {removed(name){localStorage.areaFrames=JSON.stringify(entries().filter(a=>a.name!==name));areas();mapView.refreshOffline();},show,pick,install,renderStations,locationChanged,update,resultFix,fixError,restore,remember,fresh,since,pausedCamera,cameraButton,label,markers,downloaded,verifyCoverage,setCoverageFrame,coverageResult,back(){if(el("map-symbols").open){el("map-symbols").close();return true;}if(el("symbol-picker").open){el("symbol-picker").close();return true;}if(panel==="map")return false;if(panel==="messages" && !el("qso-panel").hidden)showMessagesInbox();else closePanel();return true;},selectCall(name){selectedCall=name;}};
})();
