// SPDX-License-Identifier: AGPL-3.0-only
const vm=require("node:vm"),fs=require("node:fs"),assert=require("node:assert/strict");
let now=1800000000000, storage, prefs="",flush;
const fields={},stations=new Map();
function testMap(){
 const el=id=>fields[id]??={value:"",reportValidity:()=>true};
 for(const [id,value] of Object.entries({time:"60",mode:"follow",width:"3",color:"#ccc"}))el("tail-"+id).value=value;
 Object.assign(el("tail-own"),{type:"checkbox",checked:true});
 const context={el,Date:{now:()=>now},Radio:{save:(k,v)=>!!(prefs=v),read:()=>prefs},
  localStorage:{getItem:()=>storage,setItem:(k,v)=>storage=v},document:{addEventListener(){}},
  ctx:{save(){},restore(){},beginPath(){},stroke(){}},window:{addEventListener:(k,f)=>flush=f},
  stations,followCall:"A",mapAllows:p=>p&&!p.hidden,setInterval(){},draw(){}};
 const tails=vm.runInNewContext(fs.readFileSync(__dirname+"/../src/main/assets/tracks.js","utf8")+";tails",context);
 tails.install();return tails;
}
let tails=testMap();
function segments(n){let count=0;tails.paint(()=>count++);assert.equal(count,n);}
function sample(age,lat){
 const p={lat,lon:0,time:now-age,heard:now-age};
 tails.gps(p);for(const name of ["A","B"])stations.set(name,{...p});
 tails.receive(stations);tails.receive(stations);
}
sample(3700000,10);sample(120000,11);sample(0,12);segments(2);
fields["tail-mode"].value="all";fields["tail-mode"].onchange();segments(3);
stations.get("B").hidden=true;segments(2);flush();tails=testMap();segments(2);
now+=3600001;segments(0);
fields["tail-time"].value="180";fields["tail-time"].onchange();segments(4);
fields["tail-clear"].onclick();tails.receive(stations);segments(0);
now+=100;sample(0,15);segments(0);
fields["tail-time"].value="0";sample(0,16);segments(0);
console.log("PASS time window, visibility, deduplication, persistence, clear, off");
