// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import android.content.Context
import android.graphics.BitmapFactory
import android.webkit.WebResourceResponse
import android.net.Uri
import org.aprsfoundation.core.*
import kotlinx.coroutines.*
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.log2

internal class OfflineMaps(context: Context, private val report: (String)->Unit) {
    private val prefs=context.getSharedPreferences("radio",Context.MODE_PRIVATE)
    private val root=File(context.filesDir,"offline-tiles")
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    private var job: Job?=null
    private fun plan(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int,miles:Int):List<TileBand> {
        require(lat in -90.0..90.0 && lon in -180.0..180.0 && world in 256.0..134217728.0 && w in 1..16384 && h in 1..16384)
        require(low in 0..18 && high in low..18)
        require(miles==0 || miles==5 || miles==200)
        if(miles>0)return radiusTiles(lat,lon,miles.toDouble(),low,high)
        return framedTiles(lat,lon,log2(world/512),w.toDouble(),h.toDouble(),low,high)
    }
    private var estimateJob:Job?=null
    @Synchronized fun estimate(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int,miles:Int,result:(Long,Long,Long)->Unit){
        estimateJob?.cancel()
        estimateJob=scope.launch {
            try {
                val bands=plan(lat,lon,world,w,h,low,high,miles)
                val total=bands.sumOf {it.count}
                val sizes=LongArray(19);val counts=LongArray(19)
                var saved=0L
                for(file in savedTiles(bands)){
                    ensureActive()
                    val size=file.length()
                    if(size>0){val z=file.parentFile!!.parentFile!!.name.toInt();saved++;sizes[z]+=size;counts[z]++}
                }
                val typical=if(saved>0)sizes.sum()/saved else 20L*1024
                val bytes=bands.groupBy {it.z}.entries.sumOf {(z,level)->
                    (level.sumOf {it.count}-counts[z])*(if(counts[z]>0)sizes[z]/counts[z] else typical)
                }
                ensureActive();result(total,saved,bytes)
            }catch(e:CancellationException){throw e}
             catch(e:Exception){result(-1,0,0)}
        }
    }
    fun unlimited()=Regex("KJ4DXK(?:-[A-Z0-9]{1,2})?",RegexOption.IGNORE_CASE).matches(prefs.getString("call","").orEmpty().trim())

    // The shared planner returns bands in north-to-south order within each zoom.
    // At the date line, two longitude ranges can cover the same tile row.
    private class TileRegion(bands:List<TileBand>) {
        val levels=bands.groupBy {it.z}
        fun contains(z:Int,x:Int,y:Int):Boolean {
            val ranges=levels[z] ?: return false
            var i=ranges.binarySearch {band->when {
                y<band.y.first->1
                y>band.y.last->-1
                else->0
            }}
            if(i<0)return false
            while(i>0 && y in ranges[i-1].y)i--
            while(i<ranges.size && y in ranges[i].y){
                if(x in ranges[i].x)return true
                i++
            }
            return false
        }
    }

    private fun savedTiles(bands:List<TileBand>):Sequence<File>{
        val region=TileRegion(bands)
        return region.levels.keys.asSequence().flatMap {z->
            File(root,z.toString()).walkTopDown().filter {file->
                val x=file.parentFile?.name?.toIntOrNull()
                val y=file.nameWithoutExtension.toIntOrNull()
                file.extension=="png" && x!=null && y!=null && region.contains(z,x,y)
            }
        }
    }
    fun verify(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int,miles:Int,coverage:(String)->Unit){
        scope.launch {
            try{
                val bands=plan(lat,lon,world,w,h,low,high,miles)
                val total=bands.sumOf {it.count}
                var saved=0L;var bytes=0L
                for(file in savedTiles(bands)){
                    ensureActive()
                    val size=file.length()
                    if(size>0){saved++;bytes+=size}
                }
                coverage("Saved coverage: $saved / $total tiles, $bytes bytes on device.")
            }catch(e:Exception){coverage("Coverage check: "+e.message)}
        }
    }
    @Synchronized fun start(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int,miles:Int):Boolean {
        if(job?.isCompleted==false)return false
        job=scope.launch {
            var done=0L
            try {
                val bands=plan(lat,lon,world,w,h,low,high,miles)
                val total=bands.sumOf {it.count}
                require(total>0 && (unlimited() || total<=2500)) {"Choose a smaller area or fewer zoom levels (limit 2,500 tiles)."}
                report("Downloading · Checking saved tiles…")
                var saved=0L
                for(file in savedTiles(bands)){
                    ensureActive()
                    if(file.length()>0)saved++
                }
                val missing=total-saved
                val start=android.os.SystemClock.elapsedRealtime()
                var last=start
                var bytes=0L
                var fetched=0L
                report(tileProgress(0,missing,0,0))
                for(tile in spiralTiles(bands,lat,lon)){
                    ensureActive()
                    val path="${tile.z}/${tile.x}/${tile.y}.png"
                    val dest=File(root,path)
                    if(dest.length()==0L){
                        fetch(path,dest)
                        bytes+=dest.length()
                        fetched++
                        val now=android.os.SystemClock.elapsedRealtime()
                        if(fetched==1L || now-last>=400 || fetched==missing){
                            report(tileProgress(fetched,missing,bytes,now-start))
                            last=now
                        }
                    }
                    done++
                }
                report("Saved $done tiles. Turn off Online map tiles to verify coverage.")
            }catch(e:CancellationException){report("Canceled. Completed tiles are available offline.");throw e}
             catch(e:Exception){report("Stopped after $done tiles: "+e.message+". Download again to resume.")}
        }
        return true
    }
    @Synchronized fun remove(encoded:String,others:String,removed:(String)->Unit){
        if(job?.isCompleted==false){report("Finish the current map operation first.");return}
        job=scope.launch {
            try{
                fun bandsFor(area:org.json.JSONObject):List<TileBand>{
                    val center=area.getJSONObject("center")
                    val lat=center.getDouble("lat");val lon=center.getDouble("lon")
                    val bands=plan(lat,lon,area.getDouble("scale")*360,area.getInt("w"),area.getInt("h"),area.getInt("low"),area.getInt("high"),area.optInt("miles",0))
                    return bands
                }
                val target=org.json.JSONObject(encoded)
                val keep=org.json.JSONArray(others)
                val protected=(0 until keep.length()).map {TileRegion(bandsFor(keep.getJSONObject(it)))}
                for(file in savedTiles(bandsFor(target))){
                    ensureActive()
                    val z=file.parentFile!!.parentFile!!.name.toInt();val x=file.parentFile!!.name.toInt();val y=file.nameWithoutExtension.toInt()
                    if(protected.any {it.contains(z,x,y)})continue
                    check(file.delete()){"Unable to remove tile"}
                }
                removed(target.getString("name"));report("Area removed. Tiles shared with other named areas were kept.")
            }catch(e:Exception){report("Could not remove area: "+e.message)}
        }
    }
    @Synchronized fun cancel(){job?.cancel()}
    private fun fetch(path:String,dest:File){
        dest.parentFile!!.mkdirs()
        val tmp=File(dest.parentFile,dest.name+".part")
        val connection=URL("http://pdeffenb.homeip.net:82/raster/light/$path").openConnection() as HttpURLConnection
        try {
            connection.connectTimeout=7000;connection.readTimeout=10000
            connection.instanceFollowRedirects=false
            connection.setRequestProperty("User-Agent","APRSERJa/"+BuildConfig.VERSION_NAME)
            check(connection.responseCode==200){"Tile server returned HTTP ${connection.responseCode}"}
            connection.inputStream.use {input->tmp.outputStream().use {out->
                val buffer=ByteArray(8192);var bytes=0
                while(true){val n=input.read(buffer);if(n<0)break;bytes+=n;check(bytes<=1024*1024){"Oversized tile"};out.write(buffer,0,n)}
            }}
            val info=BitmapFactory.Options().apply{inJustDecodeBounds=true}
            BitmapFactory.decodeFile(tmp.path,info)
            check(info.outWidth==256 && info.outHeight==256 && info.outMimeType=="image/png"){"Invalid tile"}
            check(tmp.renameTo(dest)){"Unable to save tile"}
        } finally {connection.disconnect();tmp.delete()}
    }
    private fun customTile(uri:Uri):WebResourceResponse {
        return try {
            val parts=uri.pathSegments
            require(parts.size==5 && parts[1].matches(Regex("[a-z0-9]+")))
            val z=parts[2].toInt(); val x=parts[3].toInt(); val y=parts[4].removeSuffix(".png").toInt()
            require(z in 0..18 && x in 0 until (1 shl z) && y in 0 until (1 shl z))
            val sources=org.json.JSONArray(prefs.getString("tile_sources","[]"))
            val source=(0 until sources.length()).map {sources.getJSONObject(it)}.first {it.getString("id")==parts[1]}
            val address=source.getString("template").replace("{z}",z.toString()).replace("{x}",x.toString()).replace("{y}",y.toString())
            val url=java.net.URI(address)
            require(url.scheme in setOf("https","http") && !url.host.isNullOrBlank() && url.userInfo==null)
            val conn=url.toURL().openConnection() as HttpURLConnection
            try {
                conn.connectTimeout=5000;conn.readTimeout=8000;conn.instanceFollowRedirects=false
                conn.setRequestProperty("User-Agent","APRSERJa/"+BuildConfig.VERSION_NAME)
                check(conn.responseCode==200)
                val bytes=java.io.ByteArrayOutputStream()
                conn.inputStream.use { input ->
                    val buf=ByteArray(8192)
                    while(true){val n=input.read(buf);if(n<0)break;require(bytes.size()+n<=2097152);bytes.write(buf,0,n)}
                }
                val data=bytes.toByteArray()
                val info=BitmapFactory.Options().apply{inJustDecodeBounds=true}
                BitmapFactory.decodeByteArray(data,0,data.size,info)
                require(info.outWidth in 1..2048 && info.outHeight in 1..2048 && info.outMimeType in setOf("image/png","image/jpeg","image/webp"))
                WebResourceResponse(info.outMimeType,null,data.inputStream())
            }finally{conn.disconnect()}
        }catch(e:Exception){WebResourceResponse("text/plain","UTF-8",404,"Tile unavailable",emptyMap(),null)}
    }
    fun response(uri:Uri):WebResourceResponse? {
        if(uri.host=="maps.aprserja.invalid" && uri.path.orEmpty().startsWith("/custom/"))return customTile(uri)
        if(uri.host!="maps.aprserja.invalid" || !uri.path.orEmpty().startsWith("/offline/"))return null
        val path=uri.path.orEmpty().removePrefix("/offline/")
        val file=File(root,path)
        val stream=if(path.matches(Regex("""\d{1,2}/\d{1,6}/\d{1,6}\.png""")))runCatching {file.inputStream()}.getOrNull() else null
        return WebResourceResponse("image/png",null,if(stream==null)404 else 200,if(stream==null)"Missing" else "OK",mapOf("Cache-Control" to "no-store"),stream)
    }
}
