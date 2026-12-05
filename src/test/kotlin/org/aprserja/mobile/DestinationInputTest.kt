package org.aprserja.mobile
import kotlin.test.*

class DestinationInputTest {
    private val mountainView=MapLocation(37.42,-122.08)
    private fun point(input:String,lat:Double=37.4220625,lon:Double = -122.0840625) {
        val request=DestinationInput.prepare(input,mountainView)
        assertTrue(request.error.isEmpty(),request.error)
        val p=request.candidates.single().location
        assertEquals(lat,p.latitude,1e-6,input);assertEquals(lon,p.longitude,1e-6,input)
    }
    @Test fun coordinateAndFullCodeInputsStayOffline() {
        for(value in listOf("849VCWC8+R9","849VCWC8+R9 Mountain View, California","849VCWC8+R9,Mountain View, California","849vcwc8 + r9"))point(value)
        point("37.4220625, -122.0840625")
        val result=DestinationInput.resolve("849VCWC8+R9",null,{error("No geocoder should be called")},{error("No link expansion should be called")})
        assertEquals(1,result.candidates.size)
        assertTrue(DestinationInput.prepare("CWC8+R9",null).error.isNotEmpty())
        point("CWC8+R9")
    }
    @Test fun namedShortCodeUsesItsLocalityEvenWhenCurrentPositionIsFarAway() {
        var queried=""
        val result=DestinationInput.resolve("CWC8+R9 Mountain View, California",MapLocation(28.5,-81.2),{
            queried=it;listOf(DestinationCandidate("Mountain View, California",mountainView))
        },{error("No link")})
        assertEquals("Mountain View, California",queried)
        val c=result.candidates.single();assertEquals(37.4220625,c.location.latitude,1e-6)
        assertEquals(-122.0840625,c.location.longitude,1e-6)
        assertTrue(c.explanation.contains("849VCWC8+R9"))
        val missing=DestinationInput.resolve("CWC8+R9 Unmapped Town",mountainView,{emptyList()},{it})
        assertTrue(missing.candidates.isEmpty());assertTrue(missing.error.isNotBlank())
    }
    @Test fun fullAddressesAreNotMistakenForCoordinateNumbers() {
        for(address in listOf("1600 Amphitheatre Parkway, Mountain View, CA 94043, USA","20 Main Street, Boston, MA 02108","10 Downing Street, London SW1A 2AA, UK","München, Marienplatz 1")) {
            val result=DestinationInput.prepare(address,mountainView)
            assertEquals(address,result.query);assertTrue(result.candidates.isEmpty());assertTrue(result.error.isEmpty())
        }
        for(value in listOf("95, 100","28 60 N 81 W","NaN,NaN","Infinity, 81","28.5, -181")) {
            val result=DestinationInput.prepare(value,mountainView)
            assertTrue(result.candidates.isEmpty(),value)
            assertNull(result.query,value)
            assertTrue(result.error.isNotEmpty(),value)
        }
    }
    @Test fun copiedGoogleMapLinksPreservePlusCodesAndChooseTheDestination() {
        for(url in listOf(
            "https://www.google.com/maps/search/?api=1&query=849VCWC8%2BR9",
            "https://maps.google.com/?q=849VCWC8+R9",
            "https://maps.google.com/?q=849VCWC8+R9,Mountain+View",
            "https://www.google.com/maps/place/849VCWC8%2BR9/",
            "https://www.google.com/maps/place/849VCWC8+R9+Mountain+View/",
            "https://www.google.com/maps/search/?query=CWC8%2BR9+Mountain+View"
        )) {
            val prepared=DestinationInput.prepare(url,mountainView)
            if(prepared.shortCode!=null)assertEquals("CWC8+R9",prepared.shortCode) else point(url)
        }
        point("https://www.google.com/maps/dir/?api=1&origin=0,0&destination=37.4220625,-122.0840625&center=28,-81")
        point("https://www.google.com/maps/place/example/@28,-81,9z/data=!3d37.4220625!4d-122.0840625")
        point("https://maps.google.com/?q=ignored/data=!3d37.4220625!4d-122.0840625")
        point("https://www.google.com/url?q=https%3A%2F%2Fmaps.google.com%2F%3Fq%3D37.4220625%2C-122.0840625")
        point("Google Maps pin\nhttps://maps.google.com/?q=37.4220625,-122.0840625")
        point("geo:0,0?q=37.4220625,-122.0840625(Test pin)")
        point("http://maps.google.com/?q=37.4220625,-122.0840625")
        val address=DestinationInput.prepare("https://www.google.co.uk/maps/place/10+Downing+Street,+London/@51,-0.1,15z",null)
        assertEquals("10 Downing Street, London",address.query)
        assertEquals("1600 Amphitheatre Parkway",DestinationInput.prepare("https://www.google.com/maps/?q=1600+Amphitheatre+Parkway",null).query)
    }
    @Test fun linksAreBoundedAndDoNotUseUnrelatedMapCenters() {
        for(value in listOf("https://evil.example/?q=37,-122","https://google.com.evil.example/maps?q=37,-122","https://evil@maps.google.com/?q=37,-122","https://www.google.com/maps/dir/start/end/@28,-81,10z","https://www.google.com/maps/data=!3d28!4d-81!3d30!4d-80","https://www.google.com/maps/?q=place_id:abc","x".repeat(4097))) {
            val result=DestinationInput.prepare(value,mountainView)
            assertTrue(result.error.isNotEmpty(),value.take(120));assertTrue(result.candidates.isEmpty());assertNull(result.query)
        }
        val shared=DestinationInput.prepare("https://maps.app.goo.gl/example",mountainView)
        assertNotNull(shared.link)
        val expanded=DestinationInput.resolve(shared.link!!,mountainView,{error("No address search")},{"https://maps.google.com/?q=37.4220625,-122.0840625"})
        assertEquals(37.4220625,expanded.candidates.single().location.latitude,1e-6)
        val rejected=DestinationInput.resolve(shared.link!!,mountainView,{error("No address search")},{"https://evil.example/?q=37,-122"})
        assertTrue(rejected.error.isNotBlank())
        assertFails {DestinationInput.resolve(shared.link!!,mountainView,{emptyList()},{it})}
    }
    @Test fun geocoderConvertsLongitudeFirstAndKeepsTheCompleteAddress() {
        val json="""{"features":[{"geometry":{"type":"Point","coordinates":[-122.0840625,37.4220625]},"properties":{"name":"Test place","housenumber":"1600","street":"Amphitheatre Parkway","city":"Mountain View","state":"California","postcode":"94043","country":"United States"}},{"geometry":{"type":"Point","coordinates":[500,100]},"properties":{"name":"Invalid"}}]}"""
        val candidate=DestinationLookup.readCandidates(json).single()
        assertEquals(-122.0840625,candidate.location.longitude,1e-6)
        assertEquals(37.4220625,candidate.location.latitude,1e-6)
        assertTrue(candidate.label.contains("1600 Amphitheatre Parkway"));assertTrue(candidate.label.contains("94043"))
        assertTrue(DestinationLookup.toJson(DestinationRequest(listOf(candidate))).contains("\"needsLookup\":false"))
        DestinationLookup.validateEndpoint("https://photon.komoot.io/api/")
        for(url in listOf("http://example.com/api/","https://user:secret@example.com/api/","https://example.com/api/?q=old"))assertFails {DestinationLookup.validateEndpoint(url)}
    }
}
