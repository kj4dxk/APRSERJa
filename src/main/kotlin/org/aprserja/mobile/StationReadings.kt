package org.aprserja.mobile

import org.aprsfoundation.core.AprsObservations
import org.aprsfoundation.core.AprsSpatial
import org.aprsfoundation.core.AprsStation
import org.aprsfoundation.core.AprsWeather
import org.aprsfoundation.core.TelemetrySample
import org.json.JSONArray
import org.json.JSONObject

/** Latest observations for a transport. Only positioned stations become map features. */
internal class StationReadings {
    private val weather = linkedMapOf<String, AprsWeather>()
    private val telemetry = linkedMapOf<String, TelemetrySample>()

    data class Reading(val sample: TelemetrySample?, val report: AprsWeather?)

    companion object {
        fun decode(line: String, time: Long) = Reading(
            AprsObservations.telemetry(line, time), AprsObservations.weather(line, time)
        )
    }

    fun receive(line: String, time: Long) = accept(decode(line, time))

    fun accept(reading: Reading): Boolean {
        val (sample, report) = reading
        if (sample != null) keep(telemetry, sample.call, sample)
        if (report != null) keep(weather, report.call, report)
        return sample != null || report != null
    }

    private fun <T> keep(values: MutableMap<String,T>, call: String, value:T) {
        values.remove(call)
        values[call] = value
        if (values.size > 1000) values.remove(values.keys.first())
    }

    fun clear() { weather.clear(); telemetry.clear() }

    fun addTo(point: JSONObject, station: AprsStation, now: Long, other: StationReadings? = null) {
        point.put("altitudeMeters", AprsSpatial.details(station).altitudeMeters)
        listOfNotNull(weather[station.callsign],other?.weather?.get(station.callsign)).maxByOrNull { it.time }?.takeIf { now-it.time in 0..3_600_000L }?.let {
            point.put("humidity", it.humidity)
        }
        listOfNotNull(telemetry[station.callsign],other?.telemetry?.get(station.callsign)).maxByOrNull { it.time }?.takeIf { now-it.time in 0..3_600_000L }?.let {
            point.put("analog", JSONArray(it.analog))
            point.put("bits", it.bits ?: JSONObject.NULL)
        }
    }
}
