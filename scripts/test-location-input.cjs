// Headless tests for the route-input state machine; no browser or Android device required.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../src/main/assets/app.js'),'utf8');
const elements={query:{value:''},'find-location':{},'location-status':{},directions:{},places:{
 options:[],selectedIndex:-1,
 replaceChildren(...options){this.options=options;this.selectedIndex=options.length?0:-1;},
 get value(){return this.options[this.selectedIndex]?.value??'';}
}};
const requests=[];
const context=vm.createContext({el:id=>elements[id],fix:null,center:{lat:42.36,lon:-71.06},places:[],
 Option:class {constructor(label,value){this.label=label;this.value=String(value);}},
 Radio:{parseLocation(text){return JSON.stringify(text==='42.36,-71.06'?
  {results:[{label:'Coordinate',lat:42.36,lon:-71.06}],needsLookup:false}:
  text==='95,100'?{results:[],needsLookup:false,error:'Invalid latitude'}:{results:[],needsLookup:!!text});},
  findLocation(input,lat,lon,requestId){requests.push({input,requestId});}}
});
vm.runInContext(source.slice(source.indexOf('let locationResults='),source.indexOf('function snap(')),context);
const run=code=>vm.runInContext(code,context);
elements.query.value='42.36,-71.06';run('search()');
assert.equal(run('selected().lat'),42.36);assert.equal(run('selected().lon'),-71.06);
assert.match(elements['location-status'].textContent,/42\.360000, -71\.060000/);
assert.equal(run('locationLabel({label:"42.360000, -71.060000",p:{lat:42.36,lon:-71.06}})'), '42.360000, -71.060000');
elements.query.value='20 First Street, Boston';run('search();findLocation()');
assert.ok(!run('selected()'));const old=requests.at(-1);
elements.query.value='30 Second Street, Boston';run('search();findLocation()');const current=requests.at(-1);
context.reply={...old,results:[{label:'Old destination',lat:1,lon:2}]};run('receiveLocationResults(reply)');
assert.ok(!run('selected()'));assert.equal(elements['find-location'].disabled,true);
context.reply={...current,results:[{label:'First match',lat:42.35,lon:-71.05},{label:'Second match',lat:42.37,lon:-71.07}]};run('receiveLocationResults(reply)');
assert.ok(!run('selected()'),'An ambiguous address needs a selection');
elements.places.selectedIndex=1;run('showLocationPreview()');
assert.equal(run('selected().lat'),42.37);assert.match(elements['location-status'].textContent,/Second match/);
elements.query.value='95,100';run('search()');
assert.ok(!run('selected()'));assert.equal(elements['location-status'].textContent,'Invalid latitude');
context.reply={...current,results:[{label:'Late old match',lat:42,lon:-71}]};run('receiveLocationResults(reply)');
assert.ok(!run('selected()'));
elements.query.value='Some place';run('search();findLocation()');
context.reply={...requests.at(-1),results:[{label:'Broken point',lat:200,lon:300}]};run('receiveLocationResults(reply)');
assert.ok(!run('selected()'),'Out-of-range service results cannot reach the router');
// Feed a resolved address through the existing OSM graph/snap/turn-cue path.
context.draw=()=>{};context.Radio.speak=()=>{};
context.start={id:'1',lat:42.36,lon:-71.06};context.end={id:'2',lat:42.361,lon:-71.059};
context.driving=new Map([[context.start,[context.end]],[context.end,[context.start]]]);
context.graph=context.driving;context.restrictions=new Map();context.driveWays=new Map();
context.streetNames=new Map([['1/2','Test Street']]);context.path=[];context.cues=[];
vm.runInContext('const km=(a,b)=>111.2*Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos((a.lat+b.lat)*Math.PI/360));',context);
vm.runInContext(source.slice(source.indexOf('function snap('),source.indexOf('function xy(')),context);
vm.runInContext(source.slice(source.indexOf('function bearing('),source.indexOf('el("gps").onclick')),context);
vm.runInContext(source.slice(source.indexOf('function driveFrom('),source.indexOf('const tncSettings=')),context);
elements.query.value='A complete address';run('search();findLocation()');
context.reply={...requests.at(-1),results:[{label:'Resolved address',lat:context.end.lat,lon:context.end.lon}]};
run('receiveLocationResults(reply);driveFrom(start,selected())');
assert.equal(run('path.length'),2);assert.match(elements.directions.textContent,/Arrive at destination/);
run('driveFrom(start,{lat:0,lon:0})');
assert.equal(run('path.length'),0);assert.match(elements.directions.textContent,/OSM region/);
console.log('PASS: coordinate preview, stale-response rejection, ambiguous-result selection, invalid-input clearing and resolved-address OSM routing');
