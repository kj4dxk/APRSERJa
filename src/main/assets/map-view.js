// SPDX-License-Identifier: AGPL-3.0-only
// Normalized Web Mercator coordinates shared by raster tiles and all map overlays.
const mapView = (() => {
 const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
 const wrap=n=>((n%1)+1)%1;
 function project(p){
  const lat=clamp(p.lat,-85.05112878,85.05112878)*Math.PI/180;
  return [(p.lon+180)/360,(1-Math.asinh(Math.tan(lat))/Math.PI)/2];
 }
 function unproject(x,y){
  return {lon:wrap(x)*360-180,lat:Math.atan(Math.sinh(Math.PI*(1-2*clamp(y,0,1))))*180/Math.PI};
 }
 function screen(p){
  const [cx,cy]=project(center),[x,y]=project(p),world=360*scale;
  return [map.clientWidth/2+(wrap(x-cx+.5)-.5)*world,map.clientHeight/2+(y-cy)*world];
 }
 function coordinates(x,y){const [cx,cy]=project(center);return unproject(cx+(x-map.clientWidth/2)/(360*scale),cy+(y-map.clientHeight/2)/(360*scale));}
 function transform(from,to,factor){
  const [x,y]=project(center),old=360*scale;
  scale=clamp(scale*factor,256/360,256*2**19/360);
  const world=360*scale;
  center=unproject(x+(from.x-map.clientWidth/2)/old-(to.x-map.clientWidth/2)/world,
                   y+(from.y-map.clientHeight/2)/old-(to.y-map.clientHeight/2)/world);
 }
 const cache=new Map(), pointers=new Map();
 let plannedView="",orderedTiles=[];
 let nextPaint=0,retryTimer=0;
 function paintSoon(){if(!nextPaint)nextPaint=requestAnimationFrame(()=>{nextPaint=0;draw();});}
 function tiles(){
  clearTimeout(retryTimer);
  const offline=!el("online-map").checked;
  const world=scale*360,z=clamp(Math.round(Math.log2(world/256)),0,18),n=2**z,size=world/n;
  const [cx,cy]=project(center),left=cx*world-map.clientWidth/2,top=cy*world-map.clientHeight/2;
  let saved=0,ready=0,total=0,failed=0,nextRetry=Infinity;
  const view=[center.lat,center.lon,world,map.clientWidth,map.clientHeight].join(",");
  if(plannedView!==view){
   const plan=Radio.visibleTiles(center.lat,center.lon,world,map.clientWidth,map.clientHeight,z);
   orderedTiles=plan?plan.split(" ").map(pair=>pair.split("/").map(Number)):[];
   plannedView=view;
  }
  for(const [column,y] of orderedTiles){
    if((y+1)*size<=top || y*size>=top+map.clientHeight)continue;
    const first=column+n*Math.ceil((Math.floor(left/size)-column)/n);
    const last=(left+map.clientWidth)/size;
    if(first>=last)continue;
    const path=z+"/"+column+"/"+y+".png";
    const source=fieldMap.source();
    const key=(offline?"offline/":"online/"+source.id+"/")+path;
    let tile=cache.get(key);
    if(!tile || (tile.retry && tile.retry<=Date.now())){
     tile={image:new Image(),retry:0};
     tile.image.onload=paintSoon;
     tile.image.onerror=()=>{
      if(!offline&&source.id==="osm"&&!tile.triedSaved){tile.triedSaved=true;tile.image.src="https://maps.aprserja.invalid/offline/"+path;return;}
      tile.retry=Date.now()+30000;paintSoon();
     };
     tile.image.src=(offline?"https://maps.aprserja.invalid/offline/":(source.id==="osm"?"https://tile.openstreetmap.org/":"https://maps.aprserja.invalid/custom/"+source.id+"/"))+path;
    }
    cache.delete(key);cache.set(key,tile);
    total++;
    if(tile.image.complete && tile.image.naturalWidth){
     for(let x=first;x<last;x+=n)ctx.drawImage(tile.image,x*size-left,y*size-top,size+.4,size+.4);
     ready++;if(tile.triedSaved)saved++;
    }else if(tile.retry){failed++;nextRetry=Math.min(nextRetry,tile.retry);}
  }
  while(cache.size>96){cache.delete(cache.keys().next().value);}
  if(failed && !offline)retryTimer=setTimeout(paintSoon,Math.max(1,nextRetry-Date.now()));
  el("tile-state").textContent=offline?"Offline region · "+ready+"/"+total+" saved tiles":"Zoom "+z+" · "+(!total?"No visible tiles":failed?"Some tiles unavailable":ready===total?(saved?"Using saved tiles":"Map loaded"):"Loading map…");
  return ready===total && total>0;
 }
 function fitPair(a,b){
  const [ax,ay]=project(a),[bx,by]=project(b),dx=wrap(bx-ax+.5)-.5,dy=by-ay;
  center=unproject(ax+dx/2,ay+dy/2);
  const world=Math.min((map.clientWidth*.78)/Math.max(1e-9,Math.abs(dx)),(map.clientHeight*.72)/Math.max(1e-9,Math.abs(dy)));
  scale=clamp(world/360,256/360,256*2**16/360);
 }
 function refreshOffline(){for(const key of cache.keys())if(key.startsWith("offline/"))cache.delete(key);paintSoon();}
 let tap=null,completedTap=null;
 function gesture(){
  const [a,b]=pointers.values();
  return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.x-b.x,a.y-b.y)}:a;
 }
 function point(e){const r=map.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
 function install(){
  const mid=()=>({x:map.clientWidth/2,y:map.clientHeight/2});
  el("zin").onclick=()=>{transform(mid(),mid(),2);draw();};
  el("zout").onclick=()=>{transform(mid(),mid(),.5);draw();};
  const online=el("online-map");online.checked=localStorage.onlineMap!=="off";
  online.onchange=()=>{localStorage.onlineMap=online.checked?"on":"off";draw();};
  map.onpointerdown=e=>{completedTap=null;pointers.set(e.pointerId,point(e));map.setPointerCapture(e.pointerId);tap=pointers.size===1?point(e):null;};
  map.onpointermove=e=>{
   if(!pointers.has(e.pointerId))return;
   if(tap && Math.hypot(point(e).x-tap.x,point(e).y-tap.y)<6)return;
   tap=null;atlas.pausedCamera();
   const before=gesture();pointers.set(e.pointerId,point(e));const after=gesture();
   if(before.x===after.x && before.y===after.y && before.span===after.span)return;
   el("follow").checked=false;
   transform(before,after,before.span>1 && after.span>1?after.span/before.span:1);paintSoon();
  };
  map.onpointerup=e=>{completedTap=pointers.has(e.pointerId)?tap:null;tap=null;pointers.delete(e.pointerId);};
  // Open after the synthesized click so it cannot activate a newly exposed sheet button.
  map.onclick=()=>{if(completedTap){if(chooserVisible()){center=coordinates(completedTap.x,completedTap.y);draw();}else stationMenu(completedTap.x,completedTap.y);}completedTap=null;};
  map.onpointercancel=map.onlostpointercapture=e=>{tap=null;pointers.delete(e.pointerId);};
  window.addEventListener("online",()=>{for(const t of cache.values())if(t.retry||t.triedSaved)t.retry=1;paintSoon();});
 }
 return {screen,coordinates,tiles,install,fitPair,refreshOffline};
})();
