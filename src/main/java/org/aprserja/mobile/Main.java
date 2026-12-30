package org.aprserja.mobile;

import android.app.*;
import android.content.*;
import android.os.Bundle;
import android.webkit.*;
import java.io.*;
import org.json.JSONObject;

public class Main extends Activity {
    private WebView view;
    private final AppUpdates appUpdates=new AppUpdates(this);
    private final java.util.concurrent.ThreadPoolExecutor locationSearch = new java.util.concurrent.ThreadPoolExecutor(
        1,1,0,java.util.concurrent.TimeUnit.SECONDS,new java.util.concurrent.ArrayBlockingQueue<>(1),
        new java.util.concurrent.ThreadPoolExecutor.DiscardOldestPolicy());
    private static MapLocation locationReference(double lat,double lon) {
        try{return new MapLocation(lat,lon);}catch(IllegalArgumentException invalid){return null;}
    }
    @JavascriptInterface public String parseLocation(String text,double lat,double lon) {
        return DestinationLookup.toJson(DestinationInput.prepare(text==null?"":text,locationReference(lat,lon)));
    }
    @JavascriptInterface public String locationSearchUrl() {
        String saved=read("location-search-url");if(!saved.trim().isEmpty())return saved;
        java.util.Properties defaults=new java.util.Properties();
        try(InputStream input=getAssets().open("navigation.properties")){defaults.load(input);}
        catch(IOException error){return "";}
        return defaults.getProperty("place_search_url","");
    }
    @JavascriptInterface public String setLocationSearchUrl(String value) {
        try {DestinationLookup.validateEndpoint(value.trim());save("location-search-url",value.trim());return "";}
        catch(Exception error){return error.getMessage();}
    }
    @JavascriptInterface public void findLocation(String text,double lat,double lon,int requestId) {
        if(text==null || text.length()>4096)return;
        locationSearch.execute(()->{
            JSONObject result;
            try {
                result=new JSONObject(DestinationLookup.toJson(new DestinationLookup(locationSearchUrl()).resolve(text,locationReference(lat,lon))));
            }catch(Exception error){result=new JSONObject();try{result.put("results",new org.json.JSONArray());result.put("error","Location lookup failed. Check your connection or paste coordinates. "+error.getMessage());}catch(org.json.JSONException ignored){}}
            try {result.put("requestId",requestId);result.put("input",text);}catch(org.json.JSONException ignored){}
            event("locationResults",result.toString());
        });
    }
    private android.speech.tts.TextToSpeech tts;
    private boolean voiceReady;
    private RadioApplication session;
    private final java.util.function.BiConsumer<String,String> screen=this::event;
    @JavascriptInterface public String visibleTiles(double lat,double lon,double world,int width,int height,int level){
        return VisibleMapTiles.INSTANCE.ordered(lat,lon,world,width,height,level);
    }
    @JavascriptInterface public double distanceMeters(double lat,double lon,double targetLat,double targetLon){
        return org.aprsfoundation.core.AdaptiveBeaconPolicy.Companion.distance(
            new org.aprsfoundation.core.AprsFix(lat,lon,0L,0.0),
            new org.aprsfoundation.core.AprsFix(targetLat,targetLon,0L,0.0));
    }
    // Pass a flat coordinate array once per refresh, never cross the WebView bridge in a comparator.
    @JavascriptInterface public String stationDistances(double lat,double lon,double[] coordinates){
        if(coordinates==null || coordinates.length%2!=0)return "[]";
        double[] distances=new double[coordinates.length/2];
        for(int i=0;i<distances.length;i++){
            try {
                double meters=distanceMeters(lat,lon,coordinates[i*2],coordinates[i*2+1]);
                distances[i]=Double.isFinite(meters)?meters:-1;
            } catch(IllegalArgumentException invalid){distances[i]=-1;}
        }
        return java.util.Arrays.toString(distances);
    }
    @JavascriptInterface public boolean unlimitedMaps(){return session.maps.unlimited();}
    @JavascriptInterface public void earlierChat(String call,String peer,String group){aprs.earlier(call,peer,group);}
    @JavascriptInterface public void estimateTiles(double lat,double lon,double world,int w,int h,int low,int high,int miles,String request){
        session.maps.estimate(lat,lon,world,w,h,low,high,miles,(total,saved,bytes)->{
            event("tileEstimate",new org.json.JSONArray().put(request).put(total).put(saved).put(bytes).toString());
            return kotlin.Unit.INSTANCE;
        });
    }
    @JavascriptInterface public boolean downloadTiles(double lat,double lon,double world,int w,int h,int low,int high,int miles){return session.maps.start(lat,lon,world,w,h,low,high,miles);}
    @JavascriptInterface public void verifyTiles(double lat,double lon,double world,int w,int h,int low,int high,int miles,String request){
        session.maps.verify(lat,lon,world,w,h,low,high,miles,text->{event("coverageStatus",new org.json.JSONArray().put(request).put(text).toString());return kotlin.Unit.INSTANCE;});
    }
    @JavascriptInterface public void removeArea(String area,String others){session.maps.remove(area,others,name->{session.publish("areaRemoved",name);return kotlin.Unit.INSTANCE;});}
    @JavascriptInterface public void cancelTiles(){session.maps.cancel();}
    @JavascriptInterface public void beaconNow(){aprs.beaconNow();}
    @JavascriptInterface public void displayed(String account,String peer,String group,String ids){aprs.displayed(account,peer,group,ids);}
    @JavascriptInterface public void qsoNotifications(){runOnUiThread(()->{
        if(android.os.Build.VERSION.SDK_INT>=33 && !locationAllowed(android.Manifest.permission.POST_NOTIFICATIONS))
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},13);
        else startActivity(new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()).putExtra(android.provider.Settings.EXTRA_CHANNEL_ID,"qsos"));
    });}
    private boolean pageReady;
    private void openPendingQso(){
        Intent intent=getIntent();
        if(!pageReady || !intent.hasExtra("qsoPeer"))return;
        String peer=intent.getStringExtra("qsoPeer"),account=intent.getStringExtra("qsoAccount");
        String group=intent.getStringExtra("qsoGroup");
        intent.removeExtra("qsoPeer");intent.removeExtra("qsoAccount");intent.removeExtra("qsoGroup");
        if(peer!=null && account!=null)event("openQso",new org.json.JSONArray().put(account).put(peer).put(group==null?"":group).toString());
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);openPendingQso();}
    private static final int MAP_PERMISSION=12;
    private final android.os.Handler mapHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private android.location.LocationListener mapListener;
    private final Runnable mapTimeout=()->finishMapLocation(null,"No location fix yet. Check device location and try again.");

    private boolean locationAllowed(String permission){
        return checkSelfPermission(permission)==android.content.pm.PackageManager.PERMISSION_GRANTED;
    }
    @JavascriptInterface public void locateMap(){runOnUiThread(()->{
        if(!locationAllowed(android.Manifest.permission.ACCESS_COARSE_LOCATION)){
            requestPermissions(new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION,android.Manifest.permission.ACCESS_FINE_LOCATION},MAP_PERMISSION);
        }else requestMapLocation();
    });}
    private void cancelMapLocation(){
        mapHandler.removeCallbacks(mapTimeout);
        if(mapListener!=null){
            getSystemService(android.location.LocationManager.class).removeUpdates(mapListener);
            mapListener=null;
        }
    }
    private void finishMapLocation(android.location.Location location,String error){
        cancelMapLocation();
        if(location==null)event("mapLocationError",error);
        else event("mapLocation","{\"lat\":"+location.getLatitude()+",\"lon\":"+location.getLongitude()+",\"time\":"+(System.currentTimeMillis()-(android.os.SystemClock.elapsedRealtimeNanos()-location.getElapsedRealtimeNanos())/1_000_000L)+"}");
    }
    private void requestMapLocation(){
        cancelMapLocation();
        android.location.LocationManager manager=getSystemService(android.location.LocationManager.class);
        mapListener=new android.location.LocationListener(){
            public void onLocationChanged(android.location.Location p){if(mapListener==this)finishMapLocation(p,null);}
            public void onStatusChanged(String p,int status,Bundle extras){}
            public void onProviderDisabled(String p){}
            public void onProviderEnabled(String p){}
        };
        boolean waiting=false;
        for(String provider:new String[]{android.location.LocationManager.GPS_PROVIDER,android.location.LocationManager.NETWORK_PROVIDER}){
            if(provider.equals(android.location.LocationManager.GPS_PROVIDER)&&!locationAllowed(android.Manifest.permission.ACCESS_FINE_LOCATION))continue;
            try{
                if(!manager.isProviderEnabled(provider))continue;
                android.location.Location cached=manager.getLastKnownLocation(provider);
                if(cached!=null && android.os.SystemClock.elapsedRealtimeNanos()-cached.getElapsedRealtimeNanos()<5_000_000_000L){
                    finishMapLocation(cached,null);return;
                }
                manager.requestSingleUpdate(provider,mapListener,getMainLooper());waiting=true;
            }catch(IllegalArgumentException | SecurityException unavailable){ /* Try the next available provider. */ }
        }
        if(waiting)mapHandler.postDelayed(mapTimeout,30000);
        else finishMapLocation(null,"Enable device location to center the map.");
    }

    @JavascriptInterface public void track(){runOnUiThread(()->{
        if(checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)!=android.content.pm.PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION,android.Manifest.permission.ACCESS_FINE_LOCATION},9);return;}
        try{TrackingService.command(this,TrackingService.GPS_ON);}
        catch(IllegalStateException|SecurityException e){event("gpsAvailability","GPS off · reopen the app and tap Start GPS");return;}
        askForTrackingNotifications();
    });}
    private void askForTrackingNotifications() {
        SharedPreferences settings=getSharedPreferences("radio",MODE_PRIVATE);
        if(android.os.Build.VERSION.SDK_INT>=33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED &&
            !settings.getBoolean("asked-tracking-notifications",false)) {
            settings.edit().putBoolean("asked-tracking-notifications",true).apply();
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},11);
        }
    }
    @JavascriptInterface public void stopTracking(){runOnUiThread(()->TrackingService.command(this,TrackingService.GPS_OFF));}
    public void onRequestPermissionsResult(int code,String[] names,int[] results){super.onRequestPermissionsResult(code,names,results);if(code==9&&checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)==android.content.pm.PackageManager.PERMISSION_GRANTED)track();
        if(code==9&&!locationAllowed(android.Manifest.permission.ACCESS_FINE_LOCATION))event("gpsAvailability","GPS off · precise location permission needed");
        if(code==MAP_PERMISSION){if(locationAllowed(android.Manifest.permission.ACCESS_COARSE_LOCATION))requestMapLocation();else event("mapLocationError","Allow location access to center the map.");}
        if (code == BLUETOOTH_TNC_PERMISSION && pendingTncDiscovery != null) {
            String kind = pendingTncDiscovery;
            pendingTncDiscovery = null;
            if (tncPermissions(kind).length == 0) aprs.listTncDevices(kind);
            else tncDeviceError(kind, "Grant Android permission to find Bluetooth TNCs");
        }
    }
    private static final int BLUETOOTH_TNC_PERMISSION = 10;

    private String pendingTncDiscovery;

    private String[] tncPermissions(String kind) {
        java.util.List<String> permissions = new java.util.ArrayList<>();
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            permissions.add(android.Manifest.permission.BLUETOOTH_CONNECT);
            if (kind.equals("ble")) permissions.add(android.Manifest.permission.BLUETOOTH_SCAN);
        } else if (kind.equals("ble")) {
            permissions.add(android.Manifest.permission.ACCESS_FINE_LOCATION);
        }
        return permissions.stream()
            .filter(permission -> checkSelfPermission(permission) != android.content.pm.PackageManager.PERMISSION_GRANTED)
            .toArray(String[]::new);
    }

    private void tncDeviceError(String kind, String message) {
        event("tncDeviceError", "{\"kind\":" + JSONObject.quote(kind) + ",\"message\":" + JSONObject.quote(message) + "}");
    }

    @JavascriptInterface public void listTncDevices(String kind) {
        runOnUiThread(() -> {
            if (kind.equals("bluetooth") || kind.equals("ble")) {
                String[] missing = tncPermissions(kind);
                if (missing.length != 0) {
                    pendingTncDiscovery = kind;
                    if (android.os.Build.VERSION.SDK_INT < 31) {
                        missing = new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION,
                            android.Manifest.permission.ACCESS_FINE_LOCATION};
                    }
                    requestPermissions(missing, BLUETOOTH_TNC_PERMISSION);
                    return;
                }
            }
            aprs.listTncDevices(kind);
        });
    }

    @JavascriptInterface public void connectTnc(boolean hf,String kind, String protocol, String device, String host, int port,
            int baud, int channel, String call, String path, boolean transmit) {
        runOnUiThread(() -> {
            TrackingService.command(this,TrackingService.RADIO_ON);
            aprs.connectTnc(hf,kind,protocol,device,host,port,baud,channel,call,path,transmit);
            askForTrackingNotifications();
        });
    }

    @JavascriptInterface public void speak(String words){runOnUiThread(()->{if(voiceReady)tts.speak(words,android.speech.tts.TextToSpeech.QUEUE_FLUSH,null,"navigation");});}
    private MobileAprs aprs;
    private void event(String type,String data){
        runOnUiThread(()->{if(!isDestroyed())view.evaluateJavascript("receive("+JSONObject.quote(type)+","+JSONObject.quote(data)+")",null);});
    }
    public void onCreate(Bundle state){
        super.onCreate(state);appUpdates.restoreState(state);session=(RadioApplication)getApplication();tts=new android.speech.tts.TextToSpeech(this,status->{if(status==0){for(android.speech.tts.Voice voice:tts.getVoices()==null?java.util.Collections.<android.speech.tts.Voice>emptySet():tts.getVoices()){if(!voice.isNetworkConnectionRequired()&&voice.getLocale().getLanguage().equals("en")){voiceReady=tts.setVoice(voice)==0;break;}}}});
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0); view=new WebView(this);
        android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
        frame.setBackgroundColor(android.graphics.Color.rgb(18,58,52));
        frame.addView(view);
        if(android.os.Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets safe=insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                v.setPadding(safe.left,safe.top,safe.right,safe.bottom);
                return insets;
            });
        }
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setUserAgentString(view.getSettings().getUserAgentString()+" APRSERJa/"+BuildConfig.VERSION_NAME+" (github.com/kj4dxk/APRSERJa)");
        view.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            public void onPageFinished(WebView v,String url){if(!isDestroyed()){pageReady=true;session.attach(screen);if(session.setupOpen)event("restoreSignIn","");startStation();openPendingQso();}}
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request) {
                WebResourceResponse offline=session.maps.response(request.getUrl());
                if(offline!=null)return offline;
                if(!REGION_URL.equals(request.getUrl().toString())) return null;
                java.util.Map<String,String> headers=java.util.Collections.singletonMap("Access-Control-Allow-Origin","*");
                try {
                    return new WebResourceResponse("application/xml","UTF-8",200,"OK",headers,
                        new FileInputStream(new File(getFilesDir(),"region.osm")));
                } catch(FileNotFoundException missing) {
                    return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",headers,null);
                }
            }
        });
        aprs=session.aprs;
        view.addJavascriptInterface(this,"Radio");
        setContentView(frame);
        view.loadUrl("file:///android_asset/index.html");
    }
    private boolean foreground;
    private boolean mapVisible, charging;
    private final BroadcastReceiver battery = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1);
            charging = intent.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, 0) != 0 &&
                (status == android.os.BatteryManager.BATTERY_STATUS_CHARGING ||
                 status == android.os.BatteryManager.BATTERY_STATUS_FULL);
            updateMapScreen();
        }
    };
    private void updateMapScreen() {
        view.setKeepScreenOn(MapScreen.keepAwake(read("screen-awake"), foreground, mapVisible, charging));
    }
    @Override protected void onResume(){
        super.onResume();
        foreground=true;
        registerReceiver(battery, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        updateMapScreen();
        startStation();
    }
    @Override protected void onPause(){
        foreground=false;
        unregisterReceiver(battery);
        charging=false;
        updateMapScreen();
        super.onPause();
    }
    private void startStation(){
        if(!foreground || !pageReady || session.startupHandled)return;
        session.startupHandled=true;
        event("startup","");
        track();
    }
    @JavascriptInterface public void signInVisible(boolean visible){runOnUiThread(()->session.setupOpen=visible);}
    @JavascriptInterface public void locationSettings(){runOnUiThread(()->{
        String action=locationAllowed(android.Manifest.permission.ACCESS_FINE_LOCATION)?
            android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS:android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS;
        Intent target=new Intent(action);
        if(action.equals(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS))target.setData(android.net.Uri.parse("package:"+getPackageName()));
        try{startActivity(target);}catch(ActivityNotFoundException e){event("diagnostic","Open Location in Android Settings.");}
    });}
    @JavascriptInterface public void passcodeGuide(){runOnUiThread(()->{
        try{startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse("https://github.com/kj4dxk/APRSIS32/blob/main/docs/manual/doc-passcode.md")));}
        catch(ActivityNotFoundException e){event("diagnostic","No browser available for passcode instructions.");}
    });}
    private static final String REGION_URL="https://maps.aprserja.invalid/region.osm";
    @JavascriptInterface public boolean hasImportedRegion(){return new File(getFilesDir(),"region.osm").isFile();}
    @JavascriptInterface public void region(){runOnUiThread(()->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),1));}
    @JavascriptInterface public void importPositions(){runOnUiThread(()->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),3));}
    @JavascriptInterface public void updates(){runOnUiThread(appUpdates::checkNow);}
    @JavascriptInterface public String version(){return BuildConfig.VERSION_NAME;}
    protected void onActivityResult(int req,int result,Intent data){
        super.onActivityResult(req,result,data);
        if(req==41){appUpdates.permissionReturned();return;}
        if(result!=RESULT_OK||data==null||data.getData()==null)return;
        if(req==2){aprs.exportGpx(this,data.getData());return;}
        if(req==3){
            final android.net.Uri source=data.getData();
            new Thread(()->{
                try(InputStream in=getContentResolver().openInputStream(source)) {
                    if(in==null)throw new IOException("Cannot open the selected POS file");
                    ByteArrayOutputStream bytes=new ByteArrayOutputStream();byte[] buffer=new byte[8192];int n;
                    while((n=in.read(buffer))!=-1){if(bytes.size()+n>20_000_000)throw new IOException("POS file exceeds 20 MB");bytes.write(buffer,0,n);}
                    org.aprsfoundation.core.AprsPosContent report=org.aprsfoundation.core.AprsPosFiles.INSTANCE.parseReport(bytes.toString("UTF-8"),20000);
                    java.util.List<org.aprsfoundation.core.AprsStation> points=report.getPoints();
                    if(points.isEmpty()&&report.getInvalidEntries()>0)throw new IOException(report.getProblems().get(0));
                    org.json.JSONArray json=new org.json.JSONArray();
                    for(org.aprsfoundation.core.AprsStation point:points)json.put(new JSONObject()
                        .put("name",point.getCallsign()).put("lat",point.getLatitude()).put("lon",point.getLongitude())
                        .put("table",String.valueOf(point.getSymbolTable())).put("symbol",String.valueOf(point.getSymbol())).put("comment",point.getComment()));
                    String status="Imported "+points.size()+" locations"+(report.getInvalidEntries()==0?"":"; skipped "+report.getInvalidEntries()+" invalid entries: "+report.getProblems().get(0));
                    getSharedPreferences("radio",0).edit().putString("pos_points",json.toString()).putString("pos_status",status).commit();
                    session.publish("positions",json.toString());
                    session.publish("positionsStatus",status);
                } catch(Exception e){event("diagnostic","POS import failed: "+e.getMessage());}
            },"pos-import").start();return;
        }
        if(req!=1)return;
        final android.net.Uri source=data.getData();
        new Thread(()->{
            File temporary=null;
            try {
                temporary=File.createTempFile("osm-",".tmp",getFilesDir());
                try(InputStream in=getContentResolver().openInputStream(source);
                    OutputStream out=new FileOutputStream(temporary)) {
                    if(in==null) throw new IOException("Cannot open the selected region");
                    byte[] buffer=new byte[8192];
                    int size=0,n;
                    while((n=in.read(buffer))!=-1) {
                        size+=n;
                        if(size>20_000_000) throw new IOException("Choose an OSM XML extract under 20 MB");
                        out.write(buffer,0,n);
                    }
                }
                try(InputStream in=new FileInputStream(temporary)){
                    org.xmlpull.v1.XmlPullParser parser=android.util.Xml.newPullParser();
                    parser.setInput(in,"UTF-8");
                    if(parser.nextTag()!=org.xmlpull.v1.XmlPullParser.START_TAG || !"osm".equals(parser.getName()))
                        throw new IOException("Choose an OpenStreetMap XML extract");
                    while(parser.next()!=org.xmlpull.v1.XmlPullParser.END_DOCUMENT) {}
                }
                java.nio.file.Files.move(temporary.toPath(),new File(getFilesDir(),"region.osm").toPath(),
                    java.nio.file.StandardCopyOption.REPLACE_EXISTING,java.nio.file.StandardCopyOption.ATOMIC_MOVE);
                session.publish("regionReady","");
            } catch(Exception e) {event("diagnostic","Map import failed: "+e.getMessage());}
            finally {if(temporary!=null) temporary.delete();}
        },"osm-import").start();
    }
    private String readRegion(InputStream in)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;
        while((n=in.read(buf))!=-1){if(out.size()+n>4000000)throw new IOException("Choose an OSM XML extract under 4 MB");out.write(buf,0,n);}
        return out.toString("UTF-8");
    }
    @JavascriptInterface public boolean saveReceiveFilter(String host,String port,int km,String unit,String mode,String terms){
        if(!ReceiveSettings.valid(km,mode,terms) || !("mi".equals(unit)||"km".equals(unit)))return false;
        return getSharedPreferences("radio",0).edit().putString("is-host",host).putString("is-port",port).putString("is-radius",String.valueOf(km))
            .putString("is-unit",unit).putString("is-mode",mode).putString("is-terms",terms).commit();
    }
    @JavascriptInterface public String read(String key){return getSharedPreferences("radio",0).getString(key,"");}
    @JavascriptInterface public boolean saveRadioFields(boolean hf,String raw){
        try{
            JSONObject values=new JSONObject(raw);
            SharedPreferences.Editor editor=getSharedPreferences("radio",0).edit();
            for(java.util.Iterator<String> names=values.keys();names.hasNext();){
                String name=names.next();
                if(!name.startsWith("tnc-"))return false;
                editor.putString((hf?"hf-":"")+name,values.getString(name));
            }
            return editor.commit();
        }catch(org.json.JSONException malformed){return false;}
    }
    @JavascriptInterface public boolean save(String key,String value){return getSharedPreferences("radio",0).edit().putString(key,value).commit();}
    @JavascriptInterface public String sample(){try(InputStream in=getAssets().open("boston.osm")){return readRegion(in);}catch(Exception e){return "";}}
    @JavascriptInterface public void importChats(String chats,String outbox){aprs.importLegacy(chats,outbox);}
    @JavascriptInterface public void selectChat(String call,String peer,String group){aprs.select(call,peer,group);}
    @JavascriptInterface public void queueChat(String call,String peer,String body,String group,String action,String request){aprs.enqueue(call,peer,body,group,action,request);}
    @JavascriptInterface public void exportGpx(){runOnUiThread(()->startActivityForResult(
        new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/gpx+xml")
            .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"APRSERJa.gpx"),2));}
    @JavascriptInterface public void querySetup(boolean hf){aprs.querySetup(hf);}
    @JavascriptInterface public void discoverNetwork(){runOnUiThread(()->{
        android.net.nsd.NsdManager manager=getSystemService(android.net.nsd.NsdManager.class);
        android.net.nsd.NsdManager.DiscoveryListener listener=new android.net.nsd.NsdManager.DiscoveryListener(){
            public void onServiceFound(android.net.nsd.NsdServiceInfo info){manager.resolveService(info,new android.net.nsd.NsdManager.ResolveListener(){
                public void onResolveFailed(android.net.nsd.NsdServiceInfo i,int error){event("diagnostic","Discovery resolution failed: "+error);}
                public void onServiceResolved(android.net.nsd.NsdServiceInfo i){event("networkTnc",new org.json.JSONArray().put(i.getServiceName()).put(i.getHost().getHostAddress()).put(i.getPort()).toString());}
            });}
            public void onServiceLost(android.net.nsd.NsdServiceInfo i){}
            public void onDiscoveryStarted(String t){}
            public void onDiscoveryStopped(String t){}
            public void onStartDiscoveryFailed(String t,int error){event("diagnostic","Network discovery failed: "+error);}
            public void onStopDiscoveryFailed(String t,int error){}
        };
        manager.discoverServices(org.aprsfoundation.core.MobileRadio.kissService,android.net.nsd.NsdManager.PROTOCOL_DNS_SD,listener);
        new android.os.Handler(getMainLooper()).postDelayed(()->{try{manager.stopServiceDiscovery(listener);}catch(IllegalArgumentException ignored){}},5000);
    });}
    @JavascriptInterface public void disconnect(){aprs.disconnectInternet();}
    @JavascriptInterface public void disconnectTnc(boolean hf){runOnUiThread(()->{
        if(aprs.disconnectRadio(hf)) TrackingService.command(this,TrackingService.RADIO_OFF);
    });}
    @JavascriptInterface public boolean saveStation(String account,String pass){
        if(!org.aprsfoundation.core.AprsProtocol.INSTANCE.validCallsign(account)||!pass.matches("-1|[0-9]{1,5}"))return false;
        return getSharedPreferences("radio",MODE_PRIVATE).edit().putString("call",account).putString("is-account",account).putString("is-pass",pass).commit();
    }
    @JavascriptInterface public void connectOnStartup(String host,int port,String account,String pass,double lat,double lon){
        aprs.connect(host,port,account,pass,lat,lon,true);
    }
    @JavascriptInterface public void connect(String host,int port,String call,String pass,double lat,double lon){aprs.connect(host,port,call,pass,lat,lon);}
    private android.window.OnBackInvokedCallback panelBack;
    @JavascriptInterface public void panelOpen(boolean open, boolean onMap){
        runOnUiThread(()->{
            if(isDestroyed())return;
            mapVisible=onMap;
            updateMapScreen();
            if(android.os.Build.VERSION.SDK_INT<33)return;
            if(open && panelBack==null){
                panelBack=()->view.evaluateJavascript("atlas.back()",null);
                getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,panelBack);
            }else if(!open && panelBack!=null){
                getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(panelBack);panelBack=null;
            }
        });
    }
    @android.annotation.SuppressLint("GestureBackNavigation") // API 26-32 dispatch the legacy Back button here.
    @Override public void onBackPressed(){
        if(!pageReady||android.os.Build.VERSION.SDK_INT>=33){super.onBackPressed();return;}
        view.evaluateJavascript("atlas.back()",handled->{if(!"true".equals(handled))super.onBackPressed();});
    }
    @Override protected void onSaveInstanceState(Bundle state){super.onSaveInstanceState(state);appUpdates.saveState(state);}
    protected void onDestroy(){appUpdates.close();cancelMapLocation();locationSearch.shutdownNow();session.detach(screen);tts.shutdown();super.onDestroy();}
}
