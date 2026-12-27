// SPDX-License-Identifier: AGPL-3.0-only
(()=>{
 // Station labels follow the Apple picker. The artwork comes from aprs-core.
 const names=[
 {
  "0": "Circle 0",
  "1": "Circle 1",
  "2": "Circle 2",
  "3": "Circle 3",
  "4": "Circle 4",
  "5": "Circle 5",
  "6": "Circle 6",
  "7": "Circle 7",
  "8": "Circle 8",
  "9": "Circle 9",
  "!": "Police/Sheriff",
  "#": "Digipeater",
  "$": "Phone",
  "%": "DX cluster",
  "&": "HF gateway",
  "'": "Small aircraft",
  "(": "Mobile satellite station",
  ")": "Wheelchair",
  "*": "Snowmobile",
  "+": "Red Cross",
  ",": "Boy Scouts",
  "-": "House",
  ".": "X",
  "/": "Red dot",
  ":": "Fire",
  ";": "Campground",
  "<": "Motorcycle",
  "=": "Railroad engine",
  ">": "Car",
  "?": "File server",
  "@": "Hurricane prediction",
  "A": "Aid station",
  "B": "BBS",
  "C": "Canoe",
  "E": "Eyeball event",
  "F": "Tractor",
  "G": "Grid square",
  "H": "Hotel",
  "I": "TCP/IP",
  "K": "School",
  "L": "PC user",
  "M": "MacAPRS",
  "N": "NTS station",
  "O": "Balloon",
  "P": "Police",
  "R": "RV",
  "S": "Space shuttle",
  "T": "SSTV",
  "U": "Bus",
  "V": "ATV",
  "W": "NWS site",
  "X": "Helicopter",
  "Y": "Sailboat",
  "Z": "WinAPRS",
  "[": "Person",
  "\\": "DF station",
  "]": "Post office",
  "^": "Large aircraft",
  "_": "Weather station",
  "`": "Dish antenna",
  "a": "Ambulance",
  "b": "Bicycle",
  "c": "Command post",
  "d": "Fire department",
  "e": "Horse",
  "f": "Fire truck",
  "g": "Glider",
  "h": "Hospital",
  "i": "IOTA",
  "j": "Jeep",
  "k": "Truck",
  "l": "Laptop",
  "m": "Mic-E repeater",
  "n": "Node",
  "o": "EOC",
  "p": "Rover (dog)",
  "q": "Grid square (128 m)",
  "r": "Repeater",
  "s": "Power boat",
  "t": "Truck stop",
  "u": "Semi truck",
  "v": "Van",
  "w": "Water station",
  "x": "xAPRS (Unix)",
  "y": "Yagi at QTH"
 },
 {
  "0": "Circle (IRLP/EchoLink/WIRES)",
  "8": "Network node (802.11)",
  "9": "Gas station",
  "!": "Emergency",
  "#": "Digipeater (overlay)",
  "$": "Bank or ATM",
  "%": "Power plant",
  "&": "Gateway (overlay)",
  "'": "Crash site",
  "(": "Cloudy",
  ")": "Firenet",
  "*": "Snow",
  "+": "Church",
  ",": "Girl Scouts",
  "-": "House (HF)",
  ".": "Ambiguous position",
  "/": "Waypoint",
  ":": "Hail",
  ";": "Park/picnic",
  "<": "Advisory",
  "=": "APRStt (DTMF)",
  ">": "Car (overlay)",
  "?": "Info kiosk",
  "@": "Hurricane/tropical storm",
  "A": "Box (DTMF/RFID)",
  "B": "Blowing snow",
  "C": "Coast Guard",
  "D": "Drizzle",
  "E": "Smoke",
  "F": "Freezing rain",
  "G": "Snow shower",
  "H": "Haze",
  "I": "Rain shower",
  "J": "Lightning",
  "K": "Kenwood HT",
  "L": "Lighthouse",
  "M": "MARS",
  "N": "Navigation buoy",
  "O": "Rocket",
  "P": "Parking",
  "Q": "Earthquake",
  "R": "Restaurant",
  "S": "Satellite",
  "T": "Thunderstorm",
  "U": "Sunny",
  "V": "VORTAC",
  "W": "NWS site (overlay)",
  "X": "Pharmacy",
  "Y": "Radio/device",
  "[": "Wall cloud",
  "^": "Aircraft (overlay)",
  "_": "Weather site (overlay)",
  "`": "Rain",
  "a": "ARES/RACES",
  "b": "Blowing dust/sand",
  "c": "Civil defense",
  "d": "DX spot",
  "e": "Sleet",
  "f": "Funnel cloud",
  "g": "Gale flags",
  "h": "Store",
  "i": "Point of interest",
  "j": "Work zone",
  "k": "SUV",
  "l": "Area",
  "m": "Value signpost",
  "n": "Triangle (overlay)",
  "o": "Small circle",
  "p": "Partly cloudy",
  "r": "Restrooms",
  "s": "Boat (overlay)",
  "t": "Tornado",
  "u": "Truck (overlay)",
  "v": "Van (overlay)",
  "w": "Flooding",
  "x": "Wreck/obstruction",
  "y": "Skywarn",
  "z": "Shelter",
  "{": "Fog"
 }
];
 const picker=el("symbol-picker"),filter=el("symbol-filter"),list=el("symbol-list");
 const overlay=el("beacon-overlay"),preview=el("symbol-preview"),key="beacon-symbol";
 const choices=[];
 for(const table of ["/","\\"])for(let i=33;i<=126;i++)choices.push(table+String.fromCharCode(i));
 for(const code of "\\0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ")overlay.add(new Option(code==="\\"?"None":code,code));
 let draft="";
 function saved(){
  const code=Radio.read(key);
  return /^[\/\\A-Z0-9][!-~]$/.test(code)?code:"";
 }
 function label(code){return names[code[0]==="/"?0:1][code[1]]||"Unassigned";}
 function describe(code){return label(code)+" · "+code;}
 function fill(node,code){
  const img=new Image(32,32);
  img.alt="";img.src=fieldMap.symbol({table:code[0],symbol:code[1]});
  node.replaceChildren(img,document.createTextNode(describe(code)));
 }
 function summary(){
  const code=saved();
  el("beacon-symbol-state").textContent=code?"Beacon symbol: "+describe(code):"Defaults: APRS-IS car · RF house";
 }
 function select(code){
  draft=code;
  el("overlay-label").hidden=!code||code[0]==="/";
  overlay.value=code&&code[0]!=="/"?code[0]:"\\";
  el("symbol-save").disabled=!code;
  if(code)fill(preview,code);else preview.textContent="Select a symbol for APRS-IS and RF.";
  for(const item of list.children)item.setAttribute("aria-pressed",String(item.value===(code&&code[0]!=="/"?"\\"+code[1]:code)));
 }
 function render(){
  const term=filter.value.trim();
  list.replaceChildren();
  for(const code of choices){
   if(term && !(term.startsWith("/")||term.startsWith("\\")?code.startsWith(term):label(code).toLowerCase().includes(term.toLowerCase())))continue;
   const b=document.createElement("button");
   b.value=code;fill(b,code);
   b.onclick=()=>{filter.blur();select(code);};
   list.append(b);
  }
  if(!list.children.length)list.textContent="No matching symbols.";
  list.scrollTop=0;select(draft);
 }
 el("choose-symbol").onclick=()=>{
  draft=saved();filter.value="";render();picker.showModal();
  list.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest"});
 };
 filter.oninput=render;
 overlay.onchange=()=>select(overlay.value+draft[1]);
 el("symbol-cancel").onclick=()=>picker.close();
 el("symbol-save").onclick=()=>{
  if(!draft||!Radio.save(key,draft)){preview.textContent="Could not save symbol. Try again.";return;}
  summary();picker.close();
 };
 summary();
 installMapChooser(choices,fill,label);
})();
