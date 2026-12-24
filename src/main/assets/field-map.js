// SPDX-License-Identifier: AGPL-3.0-only
const fieldMap=(()=>{
 const standard={id:"osm",name:"OpenStreetMap",credit:"© OpenStreetMap contributors"};
 let saved=[],active=standard,home=null,iconSize=24;
 function grid(p){
  const x=Math.min(359.999999999,Math.max(0,p.lon+180))/2;
  const y=Math.min(179.999999999,Math.max(0,p.lat+90));
  const letter=v=>String.fromCharCode(65+Math.floor(v/10));
  const sub=v=>String.fromCharCode(97+Math.floor((v%1)*24));
  return letter(x)+letter(y)+Math.floor(x%10)+Math.floor(y%10)+sub(x)+sub(y);
 }
 function symbol(p){
  const code=(p.symbol||"/").charCodeAt(0);
  return "aprs-symbols/"+(p.table&&p.table!=="/"?"alternate":"primary")+"/"+code.toString(16)+".svg";
 }
 function stationSymbol(p){
  el("station-emblem").hidden=!p;
  if(p){el("station-symbol").src=symbol(p);el("station-overlay").textContent=/^[A-Z0-9]$/.test(p.table)?p.table:"";}
 }
 function relative(p){
  if(!atlas.fresh())return "Distance and bearing need a current GPS fix";
  const radians=Math.PI/180,a=fix.lat*radians,b=p.lat*radians,d=(p.lon-fix.lon)*radians;
  const angle=Math.atan2(Math.sin(d)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d));
  const meters=Radio.distanceMeters(fix.lat,fix.lon,p.lat,p.lon);
  return meters<1?"At your location":(meters/1000).toFixed(1)+" km · "+(Math.round(angle/radians+360)%360)+"° true from you";
 }
 function homeView(){
  if(!home)return;
  atlas.pausedCamera();el("follow").checked=false;center={lat:home.lat,lon:home.lon};scale=home.scale;
  atlas.show("map");atlas.remember();draw();
 }
 function homeStatus(){
  el("home-status").textContent=home?"Home · "+coordinateText(home)+" · "+grid(home):"Choose a point on the map to set home.";
  el("go-home").disabled=el("home-start").disabled=!home;
 }
 function choose(id){
  active=saved.find(s=>s.id===id)||standard;
  localStorage.tileSource=active.id;el("tile-source").value=active.id;
  el("source-remove").disabled=active===standard;
  el("source-status").textContent="Using "+active.name;
  draw();
 }
 function options(){el("tile-source").replaceChildren(...[standard,...saved].map(s=>new Option(s.name,s.id)));}
 function saveSource(){
  const name=el("source-name").value.trim(),credit=el("source-credit").value.trim();
  const template=el("source-template").value.trim().replace(/&amp;/gi,"&").replace(/%([zxy])/gi,(_,k)=>"{"+k.toLowerCase()+"}");
  try{
   if(!name||!["{z}","{x}","{y}"].every(k=>template.includes(k)))throw Error("Enter a name and a URL containing z, x and y placeholders.");
   const sample=new URL(template.replace(/\{[zxy]\}/g,"0"));
   if(!["https:","http:"].includes(sample.protocol)||sample.username||sample.password||sample.hash||!sample.hostname||/[{}]/.test(template.replace(/\{[zxy]\}/g,""))||/[{}]/.test(template.split("/")[2]))throw Error("Use an HTTP or HTTPS tile URL with placeholders in its path or query.");
   if(name.toLowerCase()===standard.name.toLowerCase())throw Error("Choose a different source name.");
   const item={id:Date.now().toString(36),name,template,credit};
   const next=[...saved.filter(s=>s.name.toLowerCase()!==name.toLowerCase()),item];
   if(!Radio.save("tile_sources",JSON.stringify(next)))throw Error("Could not save tile source.");
   saved=next;options();choose(item.id);
   for(const id of ["source-name","source-template","source-credit"])el(id).value="";
  }catch(e){el("source-status").textContent=e.message;}
 }
 function lines(w,h){
  const west=mapView.coordinates(0,h/2).lon,south=mapView.coordinates(0,h).lat,north=mapView.coordinates(0,0).lat;
  // Select field, square or subsquare boundaries according to their pixel spacing.
  const step=scale/12>=48?1/24:scale*2>=48?1:10;
  const dx=step*2;
  ctx.beginPath();
  const first=Math.ceil((west+180)/dx)*dx-180;
  for(let x=(first-west)*scale;x<w;x+=dx*scale){ctx.moveTo(x,0);ctx.lineTo(x,h);}
  for(let lat=Math.ceil((south+90)/step)*step-90;lat<=north;lat+=step){const y=xy({lat,lon:center.lon})[1];ctx.moveTo(0,y);ctx.lineTo(w,y);}
  ctx.strokeStyle="rgba(48,76,114,.65)";ctx.lineWidth=1;ctx.stroke();
 }
 function paint(){
  const w=map.clientWidth,h=map.clientHeight;if(!w||!h)return;
  ctx.save();if(el("grid-lines").checked)lines(w,h);
  const rows=[];
  if(el("crosshair").checked){
   ctx.beginPath();ctx.moveTo(w/2-10,h/2);ctx.lineTo(w/2+10,h/2);ctx.moveTo(w/2,h/2-10);ctx.lineTo(w/2,h/2+10);
   ctx.lineWidth=4;ctx.strokeStyle="white";ctx.stroke();ctx.lineWidth=2;ctx.strokeStyle="#123a34";ctx.stroke();
   rows.push("Center "+grid(center)+" · "+coordinateText(center));
  }
  if(el("gps-grid").checked)rows.push((fix?(atlas.fresh()?"GPS ":"Last GPS ")+grid(fix):"Waiting for GPS")+" · "+new Date().toISOString().slice(11,19)+" UTC");
  ctx.restore();
  const readout=el("field-readout");readout.hidden=!rows.length;readout.textContent=rows.join("\n");
  el("credit").textContent=el("online-map").checked?(active.credit||active.name):standard.credit;
 }
 function install(){
  try{saved=JSON.parse(Radio.read("tile_sources")||"[]");home=JSON.parse(localStorage.mapHome||"null");}catch(_){}
  for(const id of ["pos-visible","home-start","crosshair","grid-lines","gps-grid"]){
   const box=el(id);box.checked=localStorage[id]==="on"||(id==="pos-visible"&&localStorage[id]!=="off");
   box.onchange=()=>{localStorage[id]=box.checked?"on":"off";draw();};
  }
  const awake=el("screen-awake"), stored=Radio.read("screen-awake");
  awake.value=["always","system"].includes(stored)?stored:"charging";
  awake.onchange=()=>{
   const previous=Radio.read("screen-awake");
   const saved=Radio.save("screen-awake",awake.value);
   if(!saved)awake.value=previous||"charging";
   el("awake-status").textContent=saved?"Saved · "+awake.selectedOptions[0].textContent:"Could not save. Try again.";
  };
  iconSize=Number(localStorage.symbolSize)||24;el("symbol-size").value=String(iconSize);
  el("symbol-size").onchange=e=>{iconSize=Number(e.target.value);localStorage.symbolSize=iconSize;draw();};
  el("save-home").onclick=()=>{home={lat:center.lat,lon:center.lon,scale};localStorage.mapHome=JSON.stringify(home);homeStatus();};
  el("go-home").onclick=homeView;homeStatus();
  options();choose(localStorage.tileSource);
  el("tile-source").onchange=e=>choose(e.target.value);el("source-save").onclick=saveSource;
  el("source-remove").onclick=()=>{const next=saved.filter(s=>s.id!==active.id);if(Radio.save("tile_sources",JSON.stringify(next))){saved=next;options();choose("osm");}};
  setInterval(()=>{if(!document.hidden&&el("gps-grid").checked&&center)paintReadout();},1000);
 }
 function paintReadout(){const r=el("field-readout");r.textContent=r.textContent.replace(/\d\d:\d\d:\d\d UTC/,new Date().toISOString().slice(11,19)+" UTC");}
 return {install,paint,grid,symbol,stationSymbol,relative,source:()=>active,size:()=>iconSize,startHome(){if(home&&el("home-start").checked)homeView();}};
})();
