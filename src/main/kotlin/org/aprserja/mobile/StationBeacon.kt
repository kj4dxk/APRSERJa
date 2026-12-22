// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import org.aprsfoundation.core.*

/** One atomic table/code preference for both transports. Until selected, retain each legacy default. */
internal class StationBeacon(selection: String?) {
    private val pair = selection?.takeIf { it.length == 2 && it[0] in "/\\0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ" && it[1].code in 33..126 }

    fun internet(account: String, fix: AprsFix): String =
        AprsProtocol.beacon(account, fix, symbolTable = pair?.get(0) ?: '/', symbol = pair?.get(1) ?: '>')

    fun radio(account: String, position: BeaconPosition): String {
        val format = if (pair == null) BeaconFormat() else BeaconFormat(table = pair[0], symbol = pair[1])
        return BeaconPackets.position(account, position, format)
    }
}
