// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

internal object MapScreen {
    @JvmStatic fun keepAwake(mode: String, foreground: Boolean, mapVisible: Boolean, charging: Boolean) =
        foreground && mapVisible && when (mode) {
            "always" -> true
            "system" -> false
            else -> charging
        }
}
