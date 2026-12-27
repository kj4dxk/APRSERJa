// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import org.aprsfoundation.core.AprsFilters

internal data class ReceiveSettings(val km: Int = 100, val mode: String = "range", val terms: String = "") {
    init {
        require(mode != "custom" || terms.isNotBlank())
        require(!terms.startsWith("filter ", true) && !terms.startsWith("#filter", true))
        // Leave enough space for a new GPS location and a full callsign on recenter.
        compose("N0TEST-15", -0.00012345678901234567, -0.00012345678901234567)
    }
    fun compose(call: String, lat: Double, lon: Double) = AprsFilters.compose(call,lat,lon,km,mode,terms)

    companion object {
        @JvmStatic fun valid(km: Int, mode: String, terms: String) =
            runCatching { ReceiveSettings(km,mode,terms) }.isSuccess
    }
}
