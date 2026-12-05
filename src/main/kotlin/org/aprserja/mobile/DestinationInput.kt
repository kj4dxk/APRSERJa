// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import com.google.openlocationcode.OpenLocationCode
import java.net.URI
import java.net.URLDecoder
import java.util.Locale

data class DestinationCandidate(val label:String,val location:MapLocation,val explanation:String="")
data class DestinationRequest(val candidates:List<DestinationCandidate> = emptyList(),val query:String?=null,
    val shortCode:String?=null,val link:String?=null,val error:String="")

/** Keep address lookup separate from offline parsing; never guess a destination from unrelated numbers. */
object DestinationInput {
    private val code=Regex("(?i)^([23456789CFGHJMPQRVWX0]{0,8})\\s*\\+\\s*([23456789CFGHJMPQRVWX]{0,7})(?:[\\s,;]+(.+))?$")
    private val link=Regex("https?://[^\\s<>]+",RegexOption.IGNORE_CASE)
    private val pair=Regex("!3d([+-]?[0-9.]+)!4d([+-]?[0-9.]+)")

    @JvmStatic fun prepare(input:String,reference:MapLocation?):DestinationRequest=prepare(input,reference,0)
    private fun prepare(input:String,reference:MapLocation?,depth:Int):DestinationRequest {return try {
        require(depth<5){"This map link contains too many nested destinations."}
        require(input.length<=4096){"Location text is too long. Paste the address, code or map link alone."}
        var text=input.trim()
        require(text.isNotBlank()){"Enter an address, coordinates, Plus Code or Google Maps link."}
        val urls=link.findAll(text).toList()
        require(urls.size<=1){"Paste one destination at a time."}
        if(urls.isNotEmpty()) {
            val url=urls.single().value.trimEnd('.',',')
            val uri=URI(url.replace(" ","%20"))
            require(uri.scheme.lowercase(Locale.ROOT) in listOf("http","https") && uri.rawUserInfo==null && isGoogleHost(uri.host)) {"Use a Google Maps link, an address or coordinates."}
            if(isShortLink(uri)) return DestinationRequest(link=url.replaceFirst(Regex("(?i)^http:"),"https:"))
            text=googleTarget(uri)
            if(text.startsWith("https://",true) || text.startsWith("http://",true))return prepare(text,reference,depth+1)
        } else if(text.startsWith("geo:",true)) {
            val parts=text.substring(4).split('?',limit=2)
            text=parts.getOrNull(1)?.let {queryValues(it)["q"]} ?: parts[0].substringBefore(';')
            val withoutLabel=text.replace(Regex("\\s*\\([^()]*\\)\\s*$"),"")
            if(CoordinateInput.parse(withoutLabel,reference).location!=null) text=withoutLabel
        } else require(!text.contains(Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://"))){"Paste an address, coordinates or a Google Maps link."}
        val c=code.matchEntire(text)
        if(c!=null) {
            val value=(c.groupValues[1]+"+"+c.groupValues[2]).uppercase(Locale.ROOT)
            val olc=OpenLocationCode(value)
            val place=c.groupValues[3].trim()
            if(!olc.isFull && place.isNotEmpty()) return DestinationRequest(query=place,shortCode=value)
            val parsed=CoordinateInput.parse(value,reference)
            return parsed.location?.let {DestinationRequest(listOf(DestinationCandidate(it.display(),it,parsed.explanation)))}
                ?: DestinationRequest(error=parsed.error)
        }
        val parsed=CoordinateInput.parse(text,reference)
        parsed.location?.let {return DestinationRequest(listOf(DestinationCandidate(it.display(),it,parsed.explanation)))}
        // Numeric/DMS input must fail as coordinates rather than becoming an unrelated address search.
        val numericParts=text.split(Regex("[,;\\s]+"))
        val specialNumbers=numericParts.size>=2 && numericParts.all {it.toDoubleOrNull()!=null || it.matches(Regex("(?i)[+-]?(?:NaN|Infinity)"))}
        val coordinateLike=specialNumbers || !text.any {it.isLetter()} || text.any {it in "°º′″"} ||
            Regex("(?i)^\\s*[NS]\\s*[+-]?\\d").containsMatchIn(text) ||
            Regex("(?i)\\d\\s*[NS]\\s*[,;/ ]+.*\\d\\s*[EW]\\s*$").containsMatchIn(text)
        require(!coordinateLike){parsed.error}
        require(!text.startsWith("place_id:",true)){"This link contains only a Google place ID. Copy the address, pin coordinates or Plus Code instead."}
        require(text.length in 3..1024 && text.none {it.isISOControl() && !it.isWhitespace()}){"Enter a complete address or place name."}
        DestinationRequest(query=text.replace(Regex("\\s+")," "))
    } catch(e:Exception) {DestinationRequest(error=e.message ?: "Check this destination.")}
    }

    fun resolve(input:String,reference:MapLocation?,search:(String)->List<DestinationCandidate>,expand:(String)->String):DestinationRequest {
        var request=prepare(input,reference)
        repeat(5) {
            val url=request.link ?: return@repeat
            val expanded=expand(url)
            require(expanded!=url){"Open this shared link in Google Maps and copy its address, coordinates or Plus Code."}
            request=prepare(expanded,reference)
        }
        require(request.link==null){"This Google Maps link redirects too many times."}
        if(request.error.isNotEmpty() || request.query==null)return request
        val anchors=search(request.query!!).take(5)
        val candidates=if(request.shortCode!=null) anchors.map {anchor->
            val full=OpenLocationCode(request.shortCode).recover(anchor.location.latitude,anchor.location.longitude)
            val area=full.decode();val point=MapLocation(area.centerLatitude,area.centerLongitude)
            DestinationCandidate(request.shortCode+" "+anchor.label,point,"Plus Code ${full.code}; reference: ${anchor.label}")
        } else anchors
        return DestinationRequest(candidates.distinctBy {it.location},error=if(candidates.isEmpty()) "No matching locations. Add the city, region or postal code, or paste coordinates." else "")
    }

    internal fun isGoogleHost(host:String?):Boolean {
        val h=host?.lowercase(Locale.ROOT) ?: return false
        return h in listOf("maps.app.goo.gl","goo.gl") ||
            h.matches(Regex("(?:(?:www|maps)\\.)?google\\.(?:com|[a-z]{2}|com\\.[a-z]{2}|co\\.[a-z]{2}|cat)"))
    }
    internal fun isShortLink(uri:URI)=uri.host.equals("maps.app.goo.gl",true) ||
        uri.host.equals("goo.gl",true) && uri.path.startsWith("/maps/")
    private fun decode(value:String)=URLDecoder.decode(value.replace("+","%2B"),"UTF-8")
    private fun queryValues(raw:String):Map<String,String> = raw.split('&').mapNotNull {part->
        val at=part.indexOf('=');if(at<1)null else {
            val value=part.substring(at+1);val preserved=decode(value)
            val plus=Regex("(?i)^([23456789CFGHJMPQRVWX0]{0,8}\\+[23456789CFGHJMPQRVWX]{0,7})(?:[+\\s,;]+(.*))?$").matchEntire(preserved)
            decode(part.substring(0,at)) to if(plus!=null) plus.groupValues[1]+plus.groupValues[2].takeIf {it.isNotBlank()}?.let {" "+it.replace('+',' ')}.orEmpty()
                else URLDecoder.decode(value,"UTF-8")
        }
    }.toMap()

    private fun googleTarget(uri:URI):String {
        val query=queryValues(uri.rawQuery.orEmpty())
        // A directions URL's destination takes priority over its origin, waypoints and viewport.
        query["destination"]?.takeIf {it.isNotBlank()}?.let {return it}
        val decoded=decode(uri.toString())
        val pins=pair.findAll(decoded).map {it.groupValues[1]+","+it.groupValues[2]}.distinct().toList()
        require(pins.size<=1){"This link has multiple pins. Copy the destination's address or coordinates."}
        if(pins.size==1)return pins.single()
        for(key in listOf("query","q"))query[key]?.takeIf {it.isNotBlank()}?.let {return it}
        Regex("/maps/(?:place|search)/([^/?#]+)").find(uri.rawPath.orEmpty())?.let {return queryValues("q="+it.groupValues[1].replace("&","%26")).getValue("q")}
        for(key in listOf("ll","center"))query[key]?.let {return it}
        // A place/directions viewport is not necessarily the destination.
        require(!uri.path.contains("/place/") && !uri.path.contains("/dir/")){"Copy the destination's address, coordinates or Plus Code from Google Maps."}
        Regex("@([+-]?[0-9.]+),([+-]?[0-9.]+)").find(decoded)?.let {return it.groupValues[1]+","+it.groupValues[2]}
        error("This link has no destination. Copy its address, coordinates or Plus Code from Google Maps.")
    }
}
