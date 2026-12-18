package org.aprserja.mobile

import kotlin.test.*

class TileProgressTest {
    @Test fun timeAndRateUseOnlyNewTiles() {
        assertEquals("Downloading 2 / 65\n1.00 Mbps · ~1m 3s remaining", tileProgress(2,65,250000,2000))
        assertTrue(tileProgress(0,5,0,0).contains("Estimating"))
        assertTrue(tileProgress(1,3602,200,1000).endsWith("<0.01 Mbps · ~1h 0m remaining"))
        assertTrue(tileProgress(5,5,10000,1000).endsWith("~0s remaining"))
    }
}
