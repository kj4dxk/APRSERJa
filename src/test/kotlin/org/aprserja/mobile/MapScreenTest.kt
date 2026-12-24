package org.aprserja.mobile

import kotlin.test.*

class MapScreenTest {
    @Test fun awakeOnlyForForegroundMap() {
        for (mode in listOf("", "unknown", "charging", "always", "system"))
            for (powered in listOf(true,false)) {
                assertFalse(MapScreen.keepAwake(mode,false,true,powered))
                assertFalse(MapScreen.keepAwake(mode,true,false,powered))
                val expected = mode == "always" || (powered && mode != "system")
                assertEquals(expected,MapScreen.keepAwake(mode,true,true,powered),mode)
            }
    }
}
