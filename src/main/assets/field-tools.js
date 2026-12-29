// SPDX-License-Identifier: AGPL-3.0-only
let resumeCamera=null,followCall="",bothStations=false,coTimer=0,coRequest=false;
let initializedZoom=false;
let shownRows=[],trailCall="",trail=[],trailLast=0;
let cameraFeedback="";
function setCameraFeedback(message,kind){cameraFeedback=kind;el("gps-state").textContent=message;}
function clearCameraFeedback(){
 if(!cameraFeedback)return;
 cameraFeedback="";el("gps-state").textContent=gpsStatusText();
}
function showFollowState(message){
 el("follow-state").textContent=message;
 if(cameraFeedback==="follow")setCameraFeedback(message,"follow");
}
// WebView can defer localStorage writes until after Android kills the process.
function saveFollowTarget(){
 if(!Radio.save("station-follow",JSON.stringify({followCall,bothStations,resumeCamera})))
  setCameraFeedback("Could not save follow settings","error");
}
function stopFollowing(paused=false){
 const changed=!!(followCall||resumeCamera);
 if(!paused)resumeCamera=null;
 clearCameraFeedback();
 followCall="";bothStations=false;clearInterval(coTimer);showFollowState("");
 atlas.cameraButton();
 if(changed)saveFollowTarget();
}
function updateFollow(){
 const station=stations.get(followCall);
 if(!station){if(followCall)showFollowState("Waiting for "+followCall);return;}
 if(trailCall!==followCall){trailCall=followCall;trail=[];trailLast=0;}
 if(station.heard!==trailLast){
  if(!trail.length||trail[trail.length-1].lat!==station.lat||trail[trail.length-1].lon!==station.lon)trail.push(station);
  if(trail.length>100)trail.shift();trailLast=station.heard;
 }
 if(bothStations && fix){if(map.clientWidth&&map.clientHeight)mapView.fitPair(station,fix);}else center=station;
 showFollowState(bothStations?(fix?"Co-following ":"Waiting for your location · ")+followCall:"Following "+followCall);
}
function startFollowing(name,both){
 stopFollowing();followCall=name;bothStations=both;el("follow").checked=false;
 if(both){
  const refresh=()=>{if(!coRequest && !document.hidden && el("gps").textContent!=="Stop GPS"){coRequest=true;Radio.locateMap();}};
  refresh();coTimer=setInterval(refresh,8000);
 }
 updateFollow();atlas.show("map");atlas.cameraButton();saveFollowTarget();atlas.remember();draw();
}
function paintTrail(line){
 if(!followCall||!mapAllows(stations.get(followCall))||trailCall!==followCall||trail.length<2)return;
 ctx.beginPath();for(let i=1;i<trail.length;i++)line(trail[i-1],trail[i]);
 ctx.strokeStyle="#7b328c";ctx.lineWidth=2;ctx.stroke();
}
function stationMenu(x,y){
 const hits=[];
 for(const [name,p] of stations){
  if(!mapAllows(p))continue;
  const [sx,sy]=xy(p),dx=x-sx,dy=y-sy;
  if(Math.hypot(dx,dy)<=Math.max(23,fieldMap.size()/2+4) || (dx>=10 && dx<=fieldMap.size()/2+9+ctx.measureText(name).width && Math.abs(dy)<=14))
   hits.push({name,distance:Math.hypot(dx,dy)});
 }
 if(!hits.length){atlas.pick(mapView.coordinates(x,y),"Dropped pin");return;}
 hits.sort((a,b)=>a.distance-b.distance);
 el("target-call").replaceChildren(...hits.map(hit=>new Option(hit.name,hit.name)));
 atlas.show("station");stationDetails();
}
function stationDetails(){
 const call=el("target-call").value, positioned=stations.get(call), p=positioned||unpositioned.get(call);
 atlas.selectCall(call);fieldMap.stationSymbol(positioned);
 for(const id of ["station-nav","station-follow","station-both"])el(id).disabled=!positioned;
 const info=el("station-info");info.replaceChildren();
 if(!p){info.textContent="Station no longer in range";return;}
 const fmt=v=>v.toLocaleString(undefined,{maximumFractionDigits:2});
 const line=text=>{const row=document.createElement("div");row.textContent=text;info.append(row);};
 const timestamp=t=>new Date(t).toLocaleString();
 line(positioned?[p.source,p.device,fieldMap.relative(p),Number.isFinite(p.altitudeMeters)?fmt(p.altitudeMeters)+" m altitude":"",p.lat.toFixed(5)+", "+p.lon.toFixed(5),p.comment].filter(Boolean).join(" · "):"Position not reported");
 if(p.heard)line("Heard "+timestamp(p.heard));
 if(p.weatherAt){
  line("Weather · "+timestamp(p.weatherAt));
  const us=el("station-weather-units").value==="us";
  const value=(key,label,unit,mult=1,offset=0)=>line(label+" · "+(Number.isFinite(p[key])?fmt(p[key]*mult+offset)+unit:"—"));
  value("temperature","Temperature",us?" °F":" °C",us?1.8:1,us?32:0);
  value("direction","Wind direction","°");value("wind","Wind",us?" mph":" km/h",us?0.621371:1);
  value("gust","Gust",us?" mph":" km/h",us?0.621371:1);value("humidity","Humidity","% RH");
  value("pressure","Pressure",us?" inHg":" hPa",us?0.02953:1);
  for(const [key,label] of [["rainHour","Rain · last hour"],["rainDay","Rain · last 24 hours"],["rainMidnight","Rain · since midnight"]])value(key,label,us?" in":" mm",us?1/25.4:1);
 }
 if(p.telemetryAt){
  line("Telemetry · "+timestamp(p.telemetryAt)+" · Sequence "+p.sequence);
  for(let i=0;i<5;i++)line((p.names[i]||"A"+(i+1))+" "+(p.analog[i]==null?"—":fmt(p.analog[i]))+(p.units[i]?" "+p.units[i]:""));
  line("Digital bits: "+(p.bits??"not reported"));
  if(p.bits)Array.from(p.bits).forEach((bit,i)=>line((p.names[i+5]||"Digital "+(i+1))+" · "+(p.sense?(p.sense[i]===bit?"On":"Off")+" (bit "+bit+")":bit)));
 }
}
let activeGroup="";
function showMessagesInbox(){
 document.activeElement?.blur();
 rememberDraft();
 el("qso-panel").hidden=true;el("inbox").hidden=false;
 atlas.show("messages");
}
function openChat(peer,group=""){
 document.activeElement?.blur();
 rememberDraft();
 activeGroup=group;
 el("peer").value=peer;
 el("inbox").hidden=true;el("qso-panel").hidden=false;
 el("thread-name").textContent=group || (peer==="ANSRVR"?"Server replies":peer);
 el("thread-kind").textContent=group?"ANSRVR · Internet only":peer==="ANSRVR"?"ANSRVR":"Direct APRS";
 el("group-actions").hidden=!group;
 history();
 restoreDraft();
 atlas.show("messages");
 el("thread-name").setAttribute("tabindex","-1");el("thread-name").focus();
 requestAnimationFrame(markVisibleChat);
}
function markVisibleChat(){
 if(el("sheet").hidden||el("qso-panel").closest("section").hidden||document.hidden||el("qso-panel").hidden||!shownRows.length)return;
 const pane=el("history").getBoundingClientRect();
 const ids=[...el("history").querySelectorAll("[data-unread=true]")].filter(p=>{
  const r=p.getBoundingClientRect();return r.height && r.bottom>pane.top && r.top<pane.bottom;
 }).map(p=>p.dataset.id);
 if(ids.length && selectedChat)Radio.displayed(selectedChat.account,selectedChat.peer,selectedChat.group,ids.join(","));
}
function showInbox(data){
 if(data.account!==callsign("call"))return;
 const unread=data.items.reduce((sum,item)=>sum+item.unread,0);
 el("inbox-open").textContent=unread?"Messages · "+unread:"Messages";
 el("inbox-open").setAttribute("aria-label",unread?"Messages, "+unread+" unread":"Messages");
 const buttons=data.items.map(item=>{
  const button=document.createElement("button"), name=document.createElement("strong");
  const details=document.createElement("span"),preview=document.createElement("span");
  button.type="button";button.className="conversation";
  name.textContent=item.group || (item.peer==="ANSRVR"?"ANSRVR server replies":item.peer);
  details.textContent=[item.group?"ANSRVR":"",item.unread?item.unread+" unread":""].filter(Boolean).join(" · ");
  details.className=item.unread?"unread":"conversation-meta";
  preview.className="conversation-preview";preview.textContent=item.body;
  button.append(name,details,preview);button.onclick=()=>openChat(item.peer,item.group);
  return button;
 });
 el("inbox-list").replaceChildren(...(buttons.length?buttons:["No conversations for this callsign."]));
}
function downloadArgs(){
 return [center.lat,center.lon,scale*360,Math.max(1,Math.round(map.clientWidth*.76)),Math.max(1,Math.round(map.clientHeight*.76)),
   +el("zoom-low").value,+el("zoom-high").value,+el("area-preset").value];
}
let estimateKey="",estimateTimer=0,lastEstimate="";
function chooserVisible(){return el("workspace").dataset.screen==="offline" && el("offline-panel").open;}
function estimateDownload(){
 if(!chooserVisible()||!center)return;
 el("zoom-low-value").textContent=el("zoom-low").value;
 el("zoom-high-value").textContent=el("zoom-high").value;
 const args=downloadArgs(),key=JSON.stringify(args);
 atlas.setCoverageFrame(args);
 if(key===estimateKey)return;
 estimateKey=key;clearTimeout(estimateTimer);
 el("download-start").disabled=true;
 el("map-download-estimate").textContent=lastEstimate?lastEstimate+" · updating…":"Estimating tiles and MB…";
 el("download-estimate").textContent="Estimating coverage…";
 estimateTimer=setTimeout(()=>Radio.estimateTiles(...args,key),150);
}
function showEstimate([key,count,saved,bytes]){
 if(key!==estimateKey || !chooserVisible())return;
 const limited=count>2500&&!Radio.unlimitedMaps(),remaining=count-saved;
 const mb=bytes/1000000;
 const size=bytes>0 && mb<0.01?"<0.01 MB":mb.toLocaleString(undefined,{maximumFractionDigits:mb<1?2:1})+" MB";
 lastEstimate=count<0?"":count.toLocaleString()+" tiles · ≈ "+size;
 el("map-download-estimate").textContent=lastEstimate||"Estimate unavailable";
 el("download-estimate").textContent=count<0?"Estimate unavailable. Adjust the selection and try again.":saved.toLocaleString()+" saved · "+remaining.toLocaleString()+" to download"+
    (limited?" · 2,500-tile limit: reduce the area or maximum zoom.":"");
 el("download-start").textContent=remaining===0 && count>0?"Save area":"Download";
 el("download-start").disabled=count<1||limited||!el("tile-progress").hidden;
}
function presetChanged(){
 const miles=+el("area-preset").value;
 if(miles){
  initializedZoom=true;
  el("zoom-low").value=miles===5?10:0;el("zoom-high").value=miles===5?15:16;
  const frame=Math.min(map.clientWidth,map.clientHeight)*.76;
  const world=frame*Math.PI*3958.7613*Math.cos(center.lat*Math.PI/180)/miles;
  scale=Math.max(256,Math.min(256*2**18,world))/360;
 }
 el("area-hint").textContent=miles?"Pan the map to move the "+miles+"-mile circle.":"Tap to center, then pan or zoom to fit the outline.";
 draw();
}
function paintDownloadArea(){
 if(!chooserVisible())return;
 const [lat,lon,,w,h,,,miles]=downloadArgs();
 ctx.save();ctx.beginPath();
 if(!miles)ctx.rect((map.clientWidth-w)/2,(map.clientHeight-h)/2,w,h);
 else{
  const arc=miles/3958.7613,phi=lat*Math.PI/180;
  for(let i=0;i<=120;i++){
   const angle=i*Math.PI/60,py=Math.asin(Math.sin(phi)*Math.cos(arc)+Math.cos(phi)*Math.sin(arc)*Math.cos(angle));
   const dx=Math.atan2(Math.sin(angle)*Math.sin(arc)*Math.cos(phi),Math.cos(arc)-Math.sin(phi)*Math.sin(py));
   const point=xy({lat:py*180/Math.PI,lon:lon+dx*180/Math.PI});
   if(i)ctx.lineTo(...point);else ctx.moveTo(...point);
  }
 }
 ctx.lineWidth=4;ctx.strokeStyle="#163f37";ctx.stroke();ctx.lineWidth=2;ctx.strokeStyle="white";ctx.stroke();ctx.restore();
}
function installFieldTools(){
 el("tools-chats").onclick=showMessagesInbox;
 el("earlier-chat").onclick=()=>{if(selectedChat)Radio.earlierChat(selectedChat.account,selectedChat.peer,selectedChat.group);};
 for(const id of ["history","sheet"])el(id).addEventListener("scroll",markVisibleChat,{passive:true});
 el("station-weather-units").value=localStorage.stationWeatherUnits||"si";
 el("station-weather-units").onchange=e=>{localStorage.stationWeatherUnits=e.target.value;stationDetails();};
 el("target-call").onchange=stationDetails;
 for(const [id,both] of [["station-follow",false],["station-both",true]])el(id).onclick=()=>{startFollowing(el("target-call").value,both);el("station-menu").hidden=true;};
 el("station-chat").onclick=()=>{el("station-menu").hidden=true;openChat(el("target-call").value);};
 el("station-close").onclick=()=>atlas.show("map");
 el("camera-stop").onclick=el("unfollow").onclick=()=>{stopFollowing();atlas.remember();draw();};
 el("follow").onchange=()=>{if(el("follow").checked){stopFollowing();if(fix){center=fix;draw();}}};
 el("beacon-now").onclick=()=>Radio.beaconNow();
 el("back-inbox").onclick=showMessagesInbox;
 el("notify-qso").onclick=()=>Radio.qsoNotifications();
 el("direct-chat").onsubmit=event=>{
  event.preventDefault();const input=el("peer"),call=callsign("peer");
  input.setCustomValidity(validStation(call)&&call!==callsign("call")?"":"Enter another station’s callsign.");
  if(input.reportValidity())openChat(call);
 };
 el("groups-open").onclick=()=>{
  const picker=el("group-picker");picker.hidden=!picker.hidden;
  el("groups-open").setAttribute("aria-expanded",String(!picker.hidden));
 };
 el("group-chat").onsubmit=event=>{event.preventDefault();openChat("ANSRVR",callsign("group-name"));};
 el("group-server").onclick=()=>openChat("ANSRVR");
 for(const button of document.querySelectorAll("[data-group]"))button.onclick=()=>queueMessage(button.dataset.group);
 window.addEventListener("scroll",markVisibleChat,{passive:true});document.addEventListener("visibilitychange",markVisibleChat);
 el("area-preset").onchange=presetChanged;
 const low=el("zoom-low"),high=el("zoom-high");
 for(const slider of [low,high])slider.oninput=()=>{
  if(+low.value>+high.value)slider.value=slider===low?high.value:low.value;
  estimateDownload();
 };
 el("offline-panel").ontoggle=()=>{
  if(el("offline-panel").open&&!initializedZoom){
   const z=Math.min(18,Math.max(0,Math.round(Math.log2(scale*360/256))));
   el("zoom-low").value=Math.max(0,z-2);el("zoom-high").value=z;initializedZoom=true;
  }
  estimateKey="";draw();
 };
 el("download-check").onclick=()=>atlas.verifyCoverage();
 el("download-cancel").onclick=()=>Radio.cancelTiles();
}
