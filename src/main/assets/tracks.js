// SPDX-License-Identifier: AGPL-3.0-only
const tails=(()=>{
 const tracks=new Map(), day=86400000, limit=25000, key="mapTracks1";
 let count=0, dirty=false, cleared=0, ready=false;
 const control=id=>el("tail-"+id);
 function duration(){return +(control("time").value==="-1"?control("minutes"):control("time")).value*60000;}
 function add(name,p,t,now){
  if(!(t>Math.max(cleared,now-day)&&t<=now+5000&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180))return;
  let list=tracks.get(name);
  if(!list)tracks.set(name,list=[]);
  const last=list[list.length-1];
  if(last&&t<=last.t)return;
  if(last&&last.lat===p.lat&&last.lon===p.lon)last.t=t;
  else {list.push({lat:p.lat,lon:p.lon,t});count++;}
  dirty=true;
 }
 function trim(now){
  let cutoff=now-day;
  if(count>limit){
   const times=Array.from(tracks.values()).flat().map(p=>p.t).sort((a,b)=>a-b);
   cutoff=Math.max(cutoff,times[count-limit]);
  }
  for(const [name,list] of tracks){
   let n=0;
   while(n<list.length&&(list[n].t<cutoff||(count-n>limit&&list[n].t===cutoff)))n++;
   if(n){count-=n;list.splice(0,n);dirty=true;}
   if(!list.length)tracks.delete(name);
  }
 }
 function flush(){
  if(!dirty)return;
  try{localStorage.setItem(key,JSON.stringify([cleared,Array.from(tracks)]));dirty=false;}
  catch{control("state").textContent="Storage full. Tracks are in memory only.";}
 }
 function install(){
  const ids=["time","minutes","own","mode","width","color","fade"];
  let prefs={};
  try{prefs=JSON.parse(Radio.read("tail-options")||"{}");}catch{}
  for(const id of ids){
   const input=control(id),prop=input.type==="checkbox"?"checked":"value";
   if(prefs[id]!=null)input[prop]=prefs[id];
   input.onchange=()=>{
    if(!input.reportValidity()){input[prop]=prefs[id]??60;return;}
    prefs[id]=input[prop];
    control("custom").hidden=control("time").value!=="-1";
    control("state").textContent=Radio.save("tail-options",JSON.stringify(prefs))?"Saved":"Unable to save";
    draw();
   };
  }
  control("custom").hidden=control("time").value!=="-1";
  const now=Date.now();
  try{
   const [since,data]=JSON.parse(localStorage.getItem(key)||"[0,[]]");
   cleared=since;
   for(const [name,list] of data)for(const p of list)add(name,p,p.t,now);
  }catch{control("state").textContent="Could not read saved tracks.";}
  trim(now);ready=true;
  control("clear").onclick=()=>{
   tracks.clear();count=0;cleared=Date.now();dirty=true;control("state").textContent="History cleared";flush();draw();
  };
  setInterval(flush,15000);
  window.addEventListener("pagehide",flush);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)flush();});
  setInterval(()=>{trim(Date.now());if(count&&duration()&&!document.hidden)draw();},30000);
 }
 function gps(p){
  if(!ready||!duration()||!control("own").checked)return;
  const now=Date.now();add("",p,p.time,now);if(count>limit)trim(now);
 }
 function receive(rows){
  if(!ready||!duration()||control("mode").value==="none")return;
  const now=Date.now();
  for(const [name,p] of rows)if(name)add(name,p,p.heard,now);
  if(count>limit)trim(now);
 }
 function paint(line){
  if(!ready||!duration())return;
  const now=Date.now(),span=duration(),mode=control("mode").value,selected=el("target-call").value;
  ctx.save();ctx.lineWidth=+control("width").value;ctx.lineCap="round";
  for(const [name,list] of tracks){
   if(list.length<2)continue;
   if(!name){if(!control("own").checked)continue;}
   else if(mode==="none"||!(mode==="all"||name===followCall||mode==="selected"&&name===selected)||!mapAllows(stations.get(name)))continue;
   ctx.strokeStyle=name?control("color").value:"#005db8";
   for(let i=1;i<list.length;i++){
    const a=list[i-1],b=list[i];
    if(a.t<now-span||Math.abs(a.lon-b.lon)>180)continue;
    ctx.globalAlpha=control("fade").checked?Math.min(1,1-.8*(now-b.t)/span):1;
    ctx.beginPath();line(a,b);ctx.stroke();
   }
  }
  ctx.restore();
 }
 return {install,gps,receive,paint};
})();
