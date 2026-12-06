// SPDX-License-Identifier: AGPL-3.0-only
const stationStrip={tracking:false,availability:"GPS off",lastFix:0,internet:"Disconnected",notice:"",expires:0};
function drawStrip(){
 const s=stationStrip;
 const gps=s.tracking && !s.availability.startsWith("GPS off")
   ? (s.lastFix && Date.now()-s.lastFix<60000?"GPS active":"GPS waiting for fix") : s.availability;
 const internet=s.internet==="Receiving"?(Radio.read("is-pass")==="-1"?"receive only":"unverified · check passcode"):s.internet;
 const transient=s.notice && Date.now()<s.expires;
 const value=transient?s.notice:gps+" · APRS-IS "+internet;
 const strip=el("live-summary");
 if(strip.textContent!==value)strip.textContent=value;
 strip.parentElement.dataset.alert=String(Boolean(transient || gps.startsWith("GPS off") || /disconnected|reconnecting|unverified/i.test(internet)));
}
function updateStrip(type,data){
 const s=stationStrip;
 if(type==="restoreSignIn"){showSignin();return;}
 if(type==="startup"){startInternet();return;}
 if(type==="tracking"){s.tracking=data==="on";s.lastFix=0;s.availability=s.tracking?"GPS waiting for fix":"GPS off";}
 else if(type==="gpsAvailability"){el("gps-settings").hidden=!/permission|enable device/i.test(data);el("gps-state").textContent=data;s.availability=data;if(data.startsWith("GPS off"))s.lastFix=0;}
 else if(type==="gps")s.lastFix=JSON.parse(data).time;
 else if(type==="status")s.internet=data;
 else if(["chatError","mapLocationError","tncDeviceError"].includes(type) ||
      (["beaconResult","diagnostic","downloadStatus","tncStatus","setupReading"].includes(type) &&
      /fail|error|denied|unavailable|unable|disconnect|retry|stopped|connect a|wait for|timed out/i.test(data))){
   s.notice=type==="tncDeviceError"?JSON.parse(data).message:data;s.expires=Date.now()+8500;
 }else return;
 drawStrip();
}
function validStation(account){return /^[A-Z0-9]{3,6}(-[1-9A-Z][0-9A-Z]?)?$/.test(account)&&account.length<=9;}
function showSignin(){
 const saved=callsign("call").split("-");
 el("signin-call").value=saved[0];
 const ssid=el("signin-ssid");
 ssid.replaceChildren(...Array.from({length:16},(_,n)=>new Option(n?"-"+n:"0 (no suffix)",n?String(n):"")));
 if(saved[1] && !Array.from(ssid.options).some(o=>o.value===saved[1]))ssid.add(new Option("-"+saved[1],saved[1]));
 ssid.value=saved[1]||"";
 const pass=Radio.read("is-pass"),owner=Radio.read("is-account").split("-")[0];
 const matches=!owner || owner===saved[0];
 el("signin-pass").value=matches&&pass!=="-1"?pass:"";
 el("signin-rx").checked=matches&&pass==="-1";el("signin-rx").onchange();
 el("signin-status").textContent="";if(!el("signin").open)el("signin").showModal();Radio.signInVisible(true);
}
function startInternet(){
 const account=callsign("call"),pass=Radio.read("is-pass"),owner=Radio.read("is-account");
 if(!validStation(account)||!/^(-1|[0-9]{1,5})$/.test(pass)||(owner && owner.split("-")[0]!==account.split("-")[0])){
   showSignin();return;
 }
 const host=el("host"),port=el("port");
 if(!host.value.trim()||!port.value||!port.checkValidity()){
   atlas.show("tools");host.closest("details").open=true;stationStrip.internet="check server and port";drawStrip();return;
 }
 const position=fix||center||{lat:0,lon:0};
 Radio.connectOnStartup(host.value.trim(),+port.value,account,pass,position.lat,position.lon);
}
el("signin-rx").onchange=()=>el("signin-pass").disabled=el("signin-rx").checked;
el("signin-call").oninput=()=>el("signin-call").setCustomValidity("");
el("signin-call").onchange=()=>{
 const input=el("signin-call"),parts=input.value.trim().toUpperCase().split("-");
 if(parts.length===2 && Array.from(el("signin-ssid").options).some(o=>o.value===parts[1])){
   input.value=parts[0];el("signin-ssid").value=parts[1];
 }
};
el("signin-form").onsubmit=event=>{
 event.preventDefault();
 const field=el("signin-call"),base=field.value.trim().toUpperCase(),ssid=el("signin-ssid").value;
 const account=base+(ssid?"-"+ssid:"");
 if(!/^[A-Z0-9]{3,6}$/.test(base)||!validStation(account)){field.setCustomValidity("Enter your callsign and select its SSID.");field.reportValidity();return;}
 const pass=el("signin-rx").checked?"-1":el("signin-pass").value;
 if(!Radio.saveStation(account,pass)){el("signin-status").textContent="Could not save station settings. Try again.";return;}
 el("call").value=account;el("pass").value=pass;history();el("signin").close();startInternet();
};
el("signin").onclose=()=>Radio.signInVisible(false);
el("gps-settings").onclick=()=>Radio.locationSettings();
el("signin-later").onclick=()=>el("signin").close();
el("pass-guide").onclick=()=>Radio.passcodeGuide();
el("station-setup").onclick=showSignin;
setInterval(drawStrip,5000);
