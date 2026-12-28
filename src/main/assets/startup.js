// SPDX-License-Identifier: AGPL-3.0-only
const stationStrip={tracking:false,availability:"GPS off",lastFix:0,internet:"Disconnected",notice:"",noticeType:"",expires:0};
let stripTimer;
function gpsStatusText(){
 const s=stationStrip;
 return s.tracking && !s.availability.startsWith("GPS off")
   ? (s.lastFix && Date.now()-s.lastFix<60000?"GPS active":"GPS waiting for fix") : s.availability;
}
function drawStrip(){
 const s=stationStrip,gps=gpsStatusText();
 if(!cameraFeedback && el("gps-state").textContent!==gps)el("gps-state").textContent=gps;
 const internet=s.internet==="Receiving"?(Radio.read("is-pass")==="-1"?"receive only":"unverified · check passcode"):s.internet;
 const transient=s.notice && Date.now()<s.expires;
 const value=transient?s.notice:gps+" · APRS-IS "+internet;
 const strip=el("live-summary");
 if(strip.textContent!==value)strip.textContent=value;
 strip.parentElement.dataset.alert=String(Boolean(transient || gps.startsWith("GPS off") || /disconnected|reconnecting|unverified/i.test(internet)));
}
function showStripNotice(type,message){
 const s=stationStrip;
 clearTimeout(stripTimer);
 s.notice=message;s.noticeType=type;s.expires=Date.now()+8500;
 stripTimer=setTimeout(drawStrip,8500);drawStrip();
}
function updateStrip(type,data){
 const s=stationStrip;
 if(type==="restoreSignIn"){showSignin();return;}
 if(type==="startup"){startInternet();return;}
 if(type==="tracking"){s.tracking=data==="on";s.lastFix=0;s.availability=s.tracking?"GPS waiting for fix":"GPS off";cameraFeedback="";}
 else if(type==="gpsAvailability"){el("gps-settings").hidden=!/permission|enable device/i.test(data);s.availability=data;cameraFeedback="";if(data.startsWith("GPS off"))s.lastFix=0;}
 else if(type==="gps"){s.lastFix=JSON.parse(data).time;if(cameraFeedback==="error")cameraFeedback="";if(s.noticeType==="mapLocationError")s.expires=0;}
 else if(type==="status")s.internet=data;
 else if(type==="mapLocation"){if(s.noticeType==="mapLocationError")s.expires=0;}
 else if(type==="tncDevices"){if(s.noticeType==="tncDeviceError")s.expires=0;}
 else if(["chatError","mapLocationError","tncDeviceError","tncConflict","beaconHint"].includes(type) ||
      (["beaconResult","diagnostic","downloadStatus","tncStatus","hfStatus","setupReading"].includes(type) &&
      /fail|error|denied|unavailable|unable|disconnect|retry|stopped|connect a|wait for|waiting for|timed out/i.test(data))){
   showStripNotice(type,type==="tncDeviceError"?JSON.parse(data).message:data);return;
 }else if(s.noticeType===type || type==="beaconResult" && s.noticeType==="beaconHint")s.expires=0;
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
