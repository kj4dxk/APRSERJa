// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import org.aprsfoundation.core.*
import kotlin.test.*

class RadioPositionsTest {
    private val positions=RadioPositions()
    private val body="=3900.00N/08400.00W-test"
    private fun receive(line:String,time:Long=1000)=positions.receive(
        requireNotNull(RadioPacket.parse(line,receiveOnly=true)),time)

    @Test fun distinguishRadioFromForwardedReportsWithoutDroppingPositions() {
        assertEquals("RF · direct", receive("N0ABC>APRS:$body").single().second)
        assertEquals("RF · digipeated", receive("N0ABC>APRS,N1DIG*:$body").single().second)
        for(path in listOf("TCPIP*","TCPXX*","qAR,N1IGT","WIDE1-1*,qAO,N1IGT")) {
            assertEquals("TNC · Internet path", receive("N0ABC>APRS,$path:$body").single().second)
        }
        val wrapped=receive("N1IGT>APRS:}N0ABC>APRS:$body").single()
        assertEquals("N0ABC",wrapped.first.callsign)
        assertEquals("TNC · third-party",wrapped.second)
        assertEquals(wrapped,receive("N0ABC>APRS:>status").single())
        assertTrue(positions.snapshot(1801000).isEmpty())
    }

    @Test fun independentSourcesAndObjectRemoval() {
        receive("N0ABC>APRS:$body")
        val obj=receive("N1ABC>APRS:)TRAIL!3900.00N/08400.00W-test")
        assertEquals("RF · object or item",obj.single {it.first.callsign=="TRAIL"}.second)
        assertEquals("RF · direct",receive("N1ABC>APRS:)TRAIL_3900.00N/08400.00W-test").single().second)
    }
}
