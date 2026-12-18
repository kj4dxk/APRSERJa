// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import java.util.Locale
import kotlin.math.ceil

internal fun tileProgress(fetched: Long, missing: Long, bytes: Long, elapsedMs: Long): String {
    val count = "Downloading $fetched / $missing"
    if (elapsedMs <= 0 || fetched == 0L) return "$count\nMeasuring Mbps · Estimating time…"
    val rate = bytes * 0.008 / elapsedMs
    val speed = if (rate < 0.01) "<0.01" else String.format(Locale.ROOT, "%.2f", rate)
    val seconds = ceil((missing - fetched).coerceAtLeast(0) * elapsedMs.toDouble() / (1000.0 * fetched)).toLong()
    val eta = when {
        seconds >= 3600 -> "${seconds / 3600}h ${seconds / 60 % 60}m"
        seconds >= 60 -> "${seconds / 60}m ${seconds % 60}s"
        else -> "${seconds}s"
    }
    return "$count\n$speed Mbps · ~$eta remaining"
}
