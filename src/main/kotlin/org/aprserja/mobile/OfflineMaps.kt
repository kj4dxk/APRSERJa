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
    private val root=File(context.filesDir,"offline-tiles")
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    private var job: Job?=null
    private fun plan(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int):List<TileBand> {
        require(lat in -90.0..90.0 && lon in -180.0..180.0 && world in 256.0..134217728.0 && w in 1..16384 && h in 1..16384)
        return framedTiles(lat,lon,log2(world/512),w.toDouble(),h.toDouble(),low,high)
    }
    fun count(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int):Long =
        runCatching {plan(lat,lon,world,w,h,low,high).sumOf {it.count}}.getOrDefault(-1L)
    fun verify(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int){
        scope.launch {
            try{
                val bands=plan(lat,lon,world,w,h,low,high)
                val total=bands.sumOf {it.count}
                require(total in 1..2500){"Choose an area of at most 2,500 tiles."}
                var saved=0;var bytes=0L
                for(tile in spiralTiles(bands,lat,lon)){
                    val size=File(root,"${tile.z}/${tile.x}/${tile.y}.png").length()
                    if(size>0){saved++;bytes+=size}
                }
                report("Saved coverage: $saved / $total tiles, $bytes bytes on device.")
            }catch(e:Exception){report("Coverage check: "+e.message)}
        }
    }
    @Synchronized fun start(lat:Double,lon:Double,world:Double,w:Int,h:Int,low:Int,high:Int) {
        if(job?.isCompleted==false){report("A download is already in progress.");return}
        job=scope.launch {
            var done=0
            try {
                val bands=plan(lat,lon,world,w,h,low,high)
                val total=bands.sumOf {it.count}
                require(total in 1..2500) {"Choose a smaller area or fewer zoom levels (limit 2,500 tiles)."}
                report("Downloading 0 / $total")
                for(tile in spiralTiles(bands,lat,lon)){
                    ensureActive()
                    val path="${tile.z}/${tile.x}/${tile.y}.png"
                    val dest=File(root,path)
                    if(!dest.isFile)fetch(path,dest)
                    done++
                    if(done==1 || done%5==0)report("Downloading $done / $total")
                }
                report("Saved $done tiles. Turn off Online map tiles to verify coverage.")
            }catch(e:CancellationException){report("Canceled. Completed tiles are available offline.");throw e}
             catch(e:Exception){report("Stopped after $done tiles: "+e.message+". Download again to resume.")}
        }
    }
    @Synchronized fun remove(encoded:String,others:String,removed:(String)->Unit){
        if(job?.isCompleted==false){report("Finish the current map operation first.");return}
        job=scope.launch {
            try{
                fun tiles(area:org.json.JSONObject):Sequence<Tile>{
                    val center=area.getJSONObject("center")
                    val lat=center.getDouble("lat");val lon=center.getDouble("lon")
                    val bands=plan(lat,lon,area.getDouble("scale")*360,area.getInt("w"),area.getInt("h"),area.getInt("low"),area.getInt("high"))
                    require(bands.sumOf {it.count} in 1..2500)
                    return spiralTiles(bands,lat,lon)
                }
                val target=org.json.JSONObject(encoded)
                val candidates=tiles(target).toMutableSet()
                val keep=org.json.JSONArray(others)
                for(i in 0 until keep.length()){
                    if(candidates.isEmpty())break
                    for(tile in tiles(keep.getJSONObject(i)))candidates.remove(tile)
                }
                for(tile in candidates){
                    val file=File(root,"${tile.z}/${tile.x}/${tile.y}.png")
                    check(!file.exists()||file.delete()){"Unable to remove tile"}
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
    fun response(uri:Uri):WebResourceResponse? {
        if(uri.host!="maps.aprserja.invalid" || !uri.path.orEmpty().startsWith("/offline/"))return null
        val path=uri.path.orEmpty().removePrefix("/offline/")
        val file=File(root,path)
        val stream=if(path.matches(Regex("""\d{1,2}/\d{1,6}/\d{1,6}\.png""")))runCatching {file.inputStream()}.getOrNull() else null
        return WebResourceResponse("image/png",null,if(stream==null)404 else 200,if(stream==null)"Missing" else "OK",mapOf("Cache-Control" to "no-store"),stream)
    }
}
