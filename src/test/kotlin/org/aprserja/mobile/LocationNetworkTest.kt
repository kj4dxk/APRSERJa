package org.aprserja.mobile
import kotlin.test.*
import org.junit.Assume.assumeTrue

/** Opt-in public-service check; deterministic parsing tests do not require the Internet. */
class LocationNetworkTest {
    @Test fun fullPostalAddressResolvesThroughPhoton() {
        assumeTrue(System.getenv("APRSERJA_LIVE_LOCATION_TEST")=="1")
        val result=DestinationLookup("https://photon.komoot.io/api/").resolve("10 Downing Street, London SW1A 2AA, United Kingdom",null)
        assertTrue(result.error.isBlank(),result.error)
        assertTrue(result.candidates.any {kotlin.math.abs(it.location.latitude-51.5034)<.01 && kotlin.math.abs(it.location.longitude+.1276)<.01})
    }
    @Test fun googleSharedLinkResolvesToThePublishedPin() {
        assumeTrue(System.getenv("APRSERJA_LIVE_LOCATION_TEST")=="1")
        // Public Smithsonian BiodiversiTREE directions, not a tester's location.
        val result=DestinationLookup("https://photon.komoot.io/api/").resolve("https://maps.app.goo.gl/gwV2AuswTaqtbf83A",null)
        assertTrue(result.error.isBlank(),result.error)
        val pin=result.candidates.single().location
        assertEquals(38.869750,pin.latitude,.01);assertEquals(-76.550563,pin.longitude,.01)
    }
}
