// SPDX-License-Identifier: AGPL-3.0-only
let followCall="",bothStations=false,coTimer=0,coRequest=false;
let initializedZoom=false;
let shownRows=[],trailCall="",trail=[],trailLast=0;
function stopFollowing(){
 followCall="";bothStations=false;clearInterval(coTimer);el("follow-state").textContent="";
 el("unfollow").hidden=true;atlas.cameraButton();
}
function updateFollow(){
 const station=stations.get(followCall);
 if(!station){if(followCall)el("follow-state").textContent="Waiting for "+followCall;return;}
 if(trailCall!==followCall){trailCall=followCall;trail=[];trailLast=0;}
 if(station.heard!==trailLast){
  if(!trail.length||trail[trail.length-1].lat!==station.lat||trail[trail.length-1].lon!==station.lon)trail.push(station);
  if(trail.length>100)trail.shift();trailLast=station.heard;
 }
 if(bothStations && fix)mapView.fitPair(station,fix);else center=station;
 el("follow-state").textContent=bothStations?(fix?"Co-following ":"Waiting for your location · ")+followCall:"Following "+followCall;
}
function startFollowing(name,both){
 stopFollowing();followCall=name;bothStations=both;el("follow").checked=false;el("unfollow").hidden=false;
 if(both){
  const refresh=()=>{if(!coRequest && !document.hidden && el("gps").textContent!=="Stop GPS"){coRequest=true;Radio.locateMap();}};
  refresh();coTimer=setInterval(refresh,8000);
 }
 updateFollow();atlas.show("map");atlas.cameraButton();atlas.remember();draw();
}
function paintTrail(line){
 if(!followCall||trailCall!==followCall||trail.length<2)return;
 ctx.beginPath();for(let i=1;i<trail.length;i++)line(trail[i-1],trail[i]);
 ctx.strokeStyle="#7b328c";ctx.lineWidth=2;ctx.stroke();
}
function stationMenu(x,y){
 const hits=[];
 for(const [name,p] of stations){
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
 const p=stations.get(el("target-call").value);atlas.selectCall(el("target-call").value);
 fieldMap.stationSymbol(p);
 el("station-info").textContent=p?[p.source,fieldMap.relative(p),p.lat.toFixed(5)+", "+p.lon.toFixed(5),p.heard?"Heard "+new Date(p.heard).toLocaleTimeString():"",p.comment].filter(Boolean).join(" · "):"Station no longer in range";
}
function openChat(peer){
 atlas.show("messages");el("inbox").open=false;el("qso-panel").open=true;el("peer").value=peer;history();
 el("message").focus();el("qso-panel").scrollIntoView({block:"start"});markVisibleChat();
}
function markVisibleChat(){
 if(el("sheet").hidden||el("qso-panel").closest("section").hidden||document.hidden||!el("qso-panel").open||!shownRows.length)return;
 const pane=el("history").getBoundingClientRect(), sheet=el("sheet").getBoundingClientRect();
 const ids=[...el("history").children].filter(p=>{
  const r=p.getBoundingClientRect();return p.dataset.unread==="true" && r.height && r.bottom>Math.max(0,pane.top,sheet.top) && r.top<Math.min(innerHeight,pane.bottom,sheet.bottom);
 }).map(p=>p.dataset.id);
 if(ids.length)Radio.displayed(callsign("call"),callsign("peer"),ids.join(","));
}
function showInbox(data){
 if(data.account!==callsign("call"))return;
 const unread=data.items.reduce((sum,item)=>sum+item.unread,0);
 el("inbox-open").textContent="Chats"+(unread?" ("+unread+" unread)":"");
 const buttons=data.items.map(item=>{
  const b=document.createElement("button");b.type="button";b.textContent=item.peer+" · "+(item.unread?item.unread+" unread · ":"")+item.body+" · "+item.status.toLowerCase();
  b.onclick=()=>openChat(item.peer);return b;
 });
 el("inbox-list").replaceChildren(...(buttons.length?buttons:["No conversations for this callsign."]));
}
function downloadArgs(){return [center.lat,center.lon,scale*360,map.clientWidth,map.clientHeight,+el("zoom-low").value,+el("zoom-high").value];}
function estimateDownload(){
 if(!el("offline-panel").open||!center)return;
 const count=Radio.tileCount(...downloadArgs());
 el("download-estimate").textContent=count<0?"Choose a valid zoom range.":count+" tiles · about "+(count*18/1024).toFixed(1)+" MiB (estimate)";
 el("download-start").disabled=count<1||(count>2500&&!Radio.unlimitedMaps());
 if(count>2500&&!Radio.unlimitedMaps())el("download-estimate").textContent+=" · limit 2,500";
}
function installFieldTools(){
 el("tools-chats").onclick=()=>atlas.show("messages");
 el("earlier-chat").onclick=()=>Radio.earlierChat(callsign("call"),callsign("peer"));
 for(const id of ["history","sheet"])el(id).addEventListener("scroll",markVisibleChat,{passive:true});
 el("target-call").onchange=stationDetails;
 for(const [id,both] of [["station-follow",false],["station-both",true]])el(id).onclick=()=>{startFollowing(el("target-call").value,both);el("station-menu").hidden=true;};
 el("station-chat").onclick=()=>{el("station-menu").hidden=true;openChat(el("target-call").value);};
 el("station-close").onclick=()=>atlas.show("map");
 el("unfollow").onclick=()=>{stopFollowing();draw();};
 el("follow").onchange=()=>{if(el("follow").checked){stopFollowing();if(fix){center=fix;draw();}}};
 el("beacon-now").onclick=()=>Radio.beaconNow();
 el("inbox-open").onclick=()=>{el("inbox").open=true;el("inbox").scrollIntoView();};
 el("notify-qso").onclick=()=>Radio.qsoNotifications();
 for(const b of document.querySelectorAll("[data-group]"))b.onclick=()=>{
  const body=Radio.groupCommand(b.dataset.group,el("group-name").value.trim(),b.dataset.group==="CQ"?el("group-text").value:"");
  if(!body){el("group-status").textContent="Enter a group name and a valid APRS message.";return;}
  openChat("ANSRVR");el("message").value=body;queueMessage();
 };
 window.addEventListener("scroll",markVisibleChat,{passive:true});document.addEventListener("visibilitychange",markVisibleChat);
 el("qso-panel").ontoggle=markVisibleChat;
 el("zoom-low").oninput=el("zoom-high").oninput=estimateDownload;
 el("offline-panel").ontoggle=()=>{
  if(el("offline-panel").open&&!initializedZoom){
   const z=Math.min(18,Math.max(0,Math.round(Math.log2(scale*360/256))));
   el("zoom-low").value=Math.max(0,z-2);el("zoom-high").value=z;initializedZoom=true;
  }
  estimateDownload();
 };
 el("download-check").onclick=()=>Radio.verifyTiles(...downloadArgs());
 el("download-start").onclick=()=>Radio.downloadTiles(...downloadArgs());
 el("download-cancel").onclick=()=>Radio.cancelTiles();
}
