// SPDX-License-Identifier: AGPL-3.0-only
// Keep the RF/IS station collection intact. Only filter map drawing and hit testing.
let visibleSymbols=null;
try{
 const saved=JSON.parse(Radio.read("map-symbols")||"null");
 if(Array.isArray(saved))visibleSymbols=new Set(saved);
}catch(_){}
function mapAllows(p){
 return !!p && (!visibleSymbols || visibleSymbols.has((!p.table||p.table==="/" ? "/" : "\\")+(p.symbol||"/")));
}
function installMapChooser(choices,fill,label){
 const dialog=el("map-symbols"),search=el("map-symbol-search"),list=el("map-symbol-list");
 const groups={"All":choices,"None":[],"WX":["/_","\\_"],"Digis":["/#","\\#"],"IGates":["\\&"],"HF":["/&","\\-"]};
 let draft;
 function status(){
  el("map-filter-status").textContent=visibleSymbols?"Map filter · "+visibleSymbols.size+" of "+choices.length+" symbols":"Showing all map symbols";
 }
 function update(){
  for(const b of list.children) b.setAttribute("aria-pressed",String(draft.has(b.value)));
  for(const b of el("map-groups").children){
   const group=groups[b.value];
   b.setAttribute("aria-pressed",String(group.length?group.every(c=>draft.has(c)) && (b.value==="All"||draft.size!==choices.length):!draft.size));
  }
  el("map-selection").textContent=draft.size+" of "+choices.length+" selected";
 }
 function render(){
  const text=search.value.trim();
  list.replaceChildren();
  for(const code of choices){
   if(text && !(/^[/\\]/.test(text)?code.startsWith(text):label(code).toLowerCase().includes(text.toLowerCase())))continue;
   const b=document.createElement("button");b.value=code;fill(b,code);
   b.onclick=()=>{draft.has(code)?draft.delete(code):draft.add(code);update();};
   list.append(b);
  }
  if(!list.children.length)list.textContent="No matching symbols";
  list.scrollTop=0;update();
 }
 for(const [name,codes] of Object.entries(groups)){
  const b=document.createElement("button");b.value=name;b.textContent=name;
  b.onclick=()=>{
   if(name==="All"||name==="None"||draft.size===choices.length)draft=new Set(codes);
   else{
    const remove=codes.every(c=>draft.has(c));
    for(const c of codes)remove?draft.delete(c):draft.add(c);
   }
   search.value="";render();
  };
  el("map-groups").append(b);
 }
 el("map-symbols-open").onclick=()=>{
  draft=new Set(visibleSymbols||choices);search.value="";render();dialog.showModal();
 };
 search.oninput=render;
 el("map-cancel").onclick=()=>dialog.close();
 el("map-apply").onclick=()=>{
  const all=draft.size===choices.length;
  if(!Radio.save("map-symbols",all?"":JSON.stringify([...draft]))){
   el("map-selection").textContent="Could not save. Try again.";return;
  }
  visibleSymbols=all?null:draft;
  dialog.close();status();draw();
 };
 status();
}
function installReceive(){
 const radius=el("is-radius"),unit=el("is-unit"),mode=el("is-mode");
 const km=Number(Radio.read("is-radius"))||100;
 unit.value=Radio.read("is-unit")==="mi"?"mi":"km";
 mode.value=Radio.read("is-mode")||"range";
 el("is-terms").value=Radio.read("is-terms");
 function display(value){
  const miles=unit.value==="mi";
  radius.min=miles?"0.6":"1";radius.max=miles?"310.7":"500";
  radius.value=miles?Math.round(value/1.609344*10)/10:value;
 }
 display(km);
 unit.onchange=()=>{
  display(Math.min(500,Math.max(1,Math.round(Number(radius.value)*(unit.value==="km"?1.609344:1))||km)));
  saveReceive();
 };
 for(const id of ["host","port","is-radius","is-terms","is-mode"]){
  const input=el(id);
  let timer;
  input.addEventListener("change",()=>{clearTimeout(timer);saveReceive();});
  if(input!==mode)input.addEventListener("input",()=>{
   clearTimeout(timer);el("is-save").textContent="Editing…";
   timer=setTimeout(saveReceive,300);
  });
 }
 describeReceive();
}
function describeReceive(){
 const mode=el("is-mode").value;
 el("range-fields").hidden=mode==="custom";
 el("is-description").textContent={
  range:"1–500 km (up to 310.7 miles). Startup recenters on your first GPS fix.",
  moving:"1–500 km. The server uses your last reported position. Requires a position beacon.",
  custom:"Use APRS-IS terms alone, for example t/w for weather."
 }[mode];
 el("connect").textContent=mode==="range"?"Connect near map center":"Connect with filter";
}
function saveReceive(){
 describeReceive();
 const note=el("is-save"),host=el("host").value.trim(),port=el("port");
 function fail(text){note.textContent=text;return false;}
 if(!/^[A-Za-z0-9.:-]{1,253}$/.test(host)||!port.checkValidity()||!port.value)return fail("Check the server name and port (1–65535).");
 const unit=el("is-unit").value,mode=el("is-mode").value,terms=el("is-terms").value.trim(),radius=el("is-radius");
 const km=Math.round(Number(radius.value)*(unit==="mi"?1.609344:1));
 if(mode!=="custom"&&!radius.checkValidity())return fail("Enter a radius from "+radius.min+" to "+radius.max+" "+unit+".");
 if(mode==="custom"&&!terms)return fail("Enter at least one custom filter term.");
 if(!Radio.saveReceiveFilter(host,port.value,mode==="custom"?Number(Radio.read("is-radius"))||100:km,unit,mode,terms))
  return fail("Check filter length and use plain text without the filter prefix.");
 note.textContent="Saved · tap Connect to apply now, or restart.";
 return true;
}
