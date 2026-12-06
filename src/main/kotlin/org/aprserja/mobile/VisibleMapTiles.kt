// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import kotlin.math.log2
import org.aprsfoundation.core.framedTiles
import org.aprsfoundation.core.spiralTiles

internal object VisibleMapTiles {
    fun ordered(latitude: Double, longitude: Double, worldPixels: Double, width: Int, height: Int, level: Int): String {
        if (latitude !in -90.0..90.0 || longitude !in -180.0..180.0 ||
            worldPixels !in 256.0..(256.0 * 524288) || width !in 1..16384 || height !in 1..16384 || level !in 0..18) return ""
        // The core expresses camera zoom in 512-pixel worlds; the raster service uses 256-pixel tiles.
        val cameraZoom = log2(worldPixels / 512)
        if (kotlin.math.abs(cameraZoom + 1 - level) > 1.01) return ""
        val bands = framedTiles(latitude, longitude, cameraZoom, width.toDouble(), height.toDouble(), level, level)
        return spiralTiles(bands, latitude, longitude).joinToString(" ") { "${it.x}/${it.y}" }
    }
}
