// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/** Explicit, bounded online lookup. The routing engine still consumes only validated coordinates. */
class DestinationLookup(private val endpoint:String) {
    fun resolve(input:String,reference:MapLocation?):DestinationRequest =
        DestinationInput.resolve(input,reference,::search,::expand)

    private fun search(query:String):List<DestinationCandidate> {
        validateEndpoint(endpoint)
        val response=read(URI(endpoint+"?limit=5&q="+URLEncoder.encode(query,"UTF-8")))
        return readCandidates(response)
    }

    private fun expand(link:String):String {
        var uri=URI(link)
        repeat(5) {
            require(uri.scheme=="https" && uri.rawUserInfo==null && DestinationInput.isGoogleHost(uri.host)){"The shared map link left Google Maps. Copy the address or coordinates instead."}
            if(!DestinationInput.isShortLink(uri))return uri.toString()
            val connection=open(uri)
            try {
                val status=connection.responseCode
                require(status in listOf(301,302,303,307,308)){"This shared link could not be expanded. Open it in Google Maps and copy the address, pin coordinates or Plus Code."}
                val target=connection.getHeaderField("Location") ?: error("The map link has no redirect destination.")
                uri=uri.resolve(target)
            } finally {connection.disconnect()}
        }
        error("The shared map link redirects too many times. Copy its address or coordinates instead.")
    }

    private fun open(uri:URI)=(uri.toURL().openConnection() as HttpURLConnection).apply {
        connectTimeout=8000;readTimeout=8000;instanceFollowRedirects=false
        setRequestProperty("User-Agent","APRSERJa/${BuildConfig.VERSION_NAME}")
        setRequestProperty("Accept","application/json")
        setRequestProperty("Accept-Language",Locale.getDefault().toLanguageTag())
    }
    private fun read(uri:URI):String {
        val connection=open(uri)
        try {
            check(connection.responseCode==200){"Address search returned HTTP ${connection.responseCode}. Try again or paste coordinates."}
            return connection.inputStream.use {stream->
                val bytes=java.io.ByteArrayOutputStream();val buffer=ByteArray(8192)
                while(true){val count=stream.read(buffer);if(count<0)break
                    require(bytes.size()+count<=256*1024){"Address search response is too large."};bytes.write(buffer,0,count)}
                bytes.toString("UTF-8")
            }
        } finally {connection.disconnect()}
    }

    companion object {
        @JvmStatic fun validateEndpoint(value:String) {
            val uri=URI(value)
            require(uri.scheme=="https" && !uri.host.isNullOrBlank() && uri.rawUserInfo==null && uri.rawQuery==null && uri.rawFragment==null){"Enter an HTTPS Photon search endpoint without a query or login."}
        }
        internal fun readCandidates(body:String):List<DestinationCandidate> {
            val features=JSONObject(body).getJSONArray("features")
            return (0 until minOf(features.length(),10)).mapNotNull {index->runCatching {
                val feature=features.getJSONObject(index);val geometry=feature.getJSONObject("geometry")
                require(geometry.getString("type")=="Point")
                val coordinates=geometry.getJSONArray("coordinates")
                val location=MapLocation(coordinates.getDouble(1),coordinates.getDouble(0))
                val props=feature.getJSONObject("properties")
                fun field(key:String)=props.optString(key,"").trim().takeIf {it.isNotEmpty() && it!="null"}
                val street=listOfNotNull(field("housenumber"),field("street")).joinToString(" ")
                val label=(listOfNotNull(field("name"),street.takeIf {it.isNotBlank()},field("city") ?: field("locality"),field("state"),field("postcode"),field("country"))).distinct().joinToString(", ")
                DestinationCandidate(label.ifBlank {location.display()},location)
            }.getOrNull()}.distinctBy {it.location}.take(5)
        }
        @JvmStatic fun toJson(result:DestinationRequest):String {
            val candidates=JSONArray()
            result.candidates.forEach {c->candidates.put(JSONObject().put("label",c.label).put("lat",c.location.latitude).put("lon",c.location.longitude).put("explanation",c.explanation))}
            return JSONObject().put("results",candidates).put("error",result.error)
                .put("needsLookup",result.query!=null || result.link!=null).toString()
        }
    }
}
