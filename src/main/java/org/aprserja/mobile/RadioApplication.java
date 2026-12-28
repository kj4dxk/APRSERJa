// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile;

import android.app.Application;
import android.os.Handler;
import android.os.Looper;
import java.util.LinkedHashMap;
import java.util.Set;
import java.util.function.BiConsumer;

public final class RadioApplication extends Application {
    private static final Set<String> STATE=new java.util.HashSet<>(java.util.Arrays.asList("status","tncStatus","hfStatus","stations","gps","tracking","gpsAvailability","diagnostic","regionReady","history","inbox","beaconResult","downloadStatus"));
    private final Handler main=new Handler(Looper.getMainLooper());
    private final LinkedHashMap<String,String> latest=new LinkedHashMap<>();
    private BiConsumer<String,String> screen;
    MobileAprs aprs;
    OfflineMaps maps;
    boolean startupHandled,setupOpen;

    @Override public void onCreate() {
        super.onCreate();
        getSystemService(android.app.NotificationManager.class).createNotificationChannel(new android.app.NotificationChannel("qsos","Incoming APRS messages",android.app.NotificationManager.IMPORTANCE_DEFAULT));
        maps=new OfflineMaps(this,text->{publish("downloadStatus",text);return kotlin.Unit.INSTANCE;});
        aprs=new MobileAprs(this,(type,data)->{publish(type,data);return kotlin.Unit.INSTANCE;});
    }

    void publish(String type,String data) {
        Runnable deliver=()->{
            if(type.equals("incomingQso")){
                try{
                    org.json.JSONObject q=new org.json.JSONObject(data);
                    String account=q.getString("account"),peer=q.getString("peer"),group=q.optString("group"),key=account+"/"+peer+"/"+group;
                    android.app.NotificationManager manager=getSystemService(android.app.NotificationManager.class);
                    android.content.Intent open=new android.content.Intent(this,Main.class).setAction("org.aprserja.QSO."+key)
                        .putExtra("qsoAccount",account).putExtra("qsoPeer",peer).putExtra("qsoGroup",group).addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP|android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    android.app.PendingIntent target=android.app.PendingIntent.getActivity(this,0,open,android.app.PendingIntent.FLAG_IMMUTABLE|android.app.PendingIntent.FLAG_UPDATE_CURRENT);
                    if(manager.areNotificationsEnabled()) manager.notify(key,2,new android.app.Notification.Builder(this,"qsos").setSmallIcon(android.R.drawable.sym_action_chat)
                        .setContentTitle(group.isEmpty()?"APRS message from "+peer:"ANSRVR group "+group).setContentText(q.optString("body")).setStyle(new android.app.Notification.BigTextStyle().bigText(q.optString("body")))
                        .setCategory(android.app.Notification.CATEGORY_MESSAGE).setVisibility(android.app.Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(target).build());
                }catch(org.json.JSONException ignored){}
                return;
            }
            if(STATE.contains(type)) latest.put(type,data);
            if(screen!=null) screen.accept(type,data);
        };
        if(Looper.myLooper()==Looper.getMainLooper()) deliver.run();
        else main.post(deliver);
    }

    void attach(BiConsumer<String,String> receiver) {
        screen=receiver;
        latest.forEach(receiver);
    }

    void detach(BiConsumer<String,String> receiver) {
        if(screen==receiver) screen=null;
    }
}
