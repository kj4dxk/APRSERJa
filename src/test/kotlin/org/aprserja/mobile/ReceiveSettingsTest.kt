package org.aprserja.mobile

import org.aprsfoundation.core.*
import kotlin.test.*

class ReceiveSettingsTest {
    @Test fun defaultsAndGpsRecenter() {
        assertEquals("r/20.0/-80.0/100 g/N0ABC", ReceiveSettings().compose("N0ABC",20.0,-80.0))
        val choice=ReceiveSettings(161,"range","b/N0DEF*")
        for(lat in listOf(28.0,29.0)) {
            val filter=choice.compose("N0ABC-9",lat,-80.0)
            assertEquals("r/$lat/-80.0/161 b/N0DEF* g/N0ABC-9",filter)
            assertTrue(AprsProtocol.login("N0ABC-9","-1",filter).contains("filter $filter"))
        }
    }
    @Test fun customAndMoving() {
        assertEquals("m/500 g/N0ABC",ReceiveSettings(500,"moving").compose("N0ABC",0.0,0.0))
        assertEquals("t/w -b/N0XYZ g/N0ABC",ReceiveSettings(1,"custom","t/w -b/N0XYZ").compose("N0ABC",0.0,0.0))
        for(bad in listOf("","filter t/w","#filter t/w","t/w\n#filter m/10","a".repeat(421)))
            assertFalse(ReceiveSettings.valid(100,"custom",bad))
        for(km in listOf(0,501))assertFalse(ReceiveSettings.valid(km,"range",""))
    }
}
