// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import org.aprsfoundation.core.*

/** Retain the outer transport even when the position is inside a third-party packet. */
internal class RadioPositions {
    private val store = AprsStationStore()
    private val sources = mutableMapOf<String,Pair<AprsStation,String>>()

    @Synchronized fun receive(packet:RadioPacket, now:Long):List<Pair<AprsStation,String>> {
        store.receive(packet.line(),now)
        return rows(now,packet)
    }

    @Synchronized fun snapshot(now:Long)=rows(now,null)

    private fun rows(now:Long, packet:RadioPacket?):List<Pair<AprsStation,String>> {
        val positions=store.snapshot(now)
        sources.keys.retainAll(positions.mapTo(hashSetOf()) { it.callsign })
        // Only replaced positions belong to this packet. Non-position traffic and
        // object kills must not relabel a different position with the same timestamp.
        return positions.map { station ->
            val previous=sources[station.callsign]
            if(previous!=null && previous.first===station) previous
            else {
                val source=when {
                    packet==null -> "TNC"
                    packet.payload.startsWith('}') -> "TNC · third-party"
                    !AprsSpatial.heardOnRadio(packet) -> "TNC · Internet path"
                    packet.source!=station.callsign -> "RF · object or item"
                    AprsSpatial.directlyHeard(packet) -> "RF · direct"
                    else -> "RF · digipeated"
                }
                (station to source).also { sources[station.callsign]=it }
            }
        }
    }
}
