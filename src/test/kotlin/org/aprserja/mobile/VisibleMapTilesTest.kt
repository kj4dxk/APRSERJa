package org.aprserja.mobile

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class VisibleMapTilesTest {
    @Test fun worldViewAvoidsDuplicateRequests() {
        assertEquals("0/0", VisibleMapTiles.ordered(0.0, 0.0, 256.0, 1080, 720, 0))
    }
    @Test fun datelineStartsAtCenterAndWrapsEastward() {
        val tiles=VisibleMapTiles.ordered(0.0, 179.99, 2048.0, 600, 400, 3).split(" ")
        assertEquals("7/4", tiles.first())
        assertTrue("0/4" in tiles)
        assertEquals(tiles.size, tiles.toSet().size)
    }
    @Test fun closestZoomUsesSharedHighestDetailTiles() {
        assertTrue(VisibleMapTiles.ordered(85.0, -179.9, 134217728.0, 412, 400, 18).isNotEmpty())
    }
}
