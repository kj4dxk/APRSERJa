package org.aprserja.mobile

import kotlin.test.*
import org.aprsfoundation.core.*

class StationBeaconTest {
    private val fix = AprsFix(28.5,-81.2,1000)
    private fun symbol(line: String): String {
        val station = assertNotNull(AprsProtocol.parse(line.trimEnd(),1000))
        return station.symbolTable.toString() + station.symbol
    }
    @Test fun bothTransportsKeepSelectedTableAndCode() {
        for (value in listOf("/R", "/l", "/$", "/_", "\\Q", "2_", "A#")) {
            val selected = StationBeacon(value)
            val internet=selected.internet("W1AAA",fix)
            assertTrue(internet.startsWith("W1AAA>APRS,TCPIP*:="))
            assertTrue(internet.endsWith("APRSERJa\r\n"))
            assertTrue(StationCapabilities.messageCapable(internet.substringAfter(':')))
            assertTrue(StationCapabilities.messageCapable(selected.radio("W1AAA",BeaconPosition(fix)).substringAfter(':')))
            assertEquals(value, symbol(internet))
            assertEquals(value, symbol(selected.radio("W1AAA",BeaconPosition(fix))))
        }
    }
    @Test fun missingOrInvalidSettingKeepsLegacyDefaults() {
        for (value in listOf(null,"", "R", "xR", "/ ", "/R extra")) {
            val selected = StationBeacon(value)
            assertEquals("/>", symbol(selected.internet("W1AAA",fix)))
            assertEquals("/-", symbol(selected.radio("W1AAA",BeaconPosition(fix))))
        }
    }
}
