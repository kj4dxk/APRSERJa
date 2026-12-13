package org.aprserja.mobile

import org.aprsfoundation.core.AprsObservations
import org.aprsfoundation.core.AprsSpatial
import org.aprsfoundation.core.AprsStation
import org.aprsfoundation.core.AprsWeather
import org.aprsfoundation.core.TelemetryDefinition
import org.aprsfoundation.core.TelemetrySample
import org.json.JSONArray
import org.json.JSONObject

/** Latest observations for a transport. Only positioned stations become map features. */
internal class StationReadings {
    private val weather = linkedMapOf<String, AprsWeather>()
    private val telemetry = linkedMapOf<String, TelemetrySample>()

    private val definitions = linkedMapOf<String, Map<String, Pair<Long,TelemetryDefinition>>>()
    val calls: Set<String> get() = weather.keys + telemetry.keys

    data class Reading(val sample: TelemetrySample?, val report: AprsWeather?, val definition: TelemetryDefinition?, val time: Long)

    companion object {
        fun decode(line: String, time: Long) = Reading(
            AprsObservations.telemetry(line, time), AprsObservations.weather(line, time),
            AprsObservations.definition(line), time
        )
    }

    fun receive(line: String, time: Long) = accept(decode(line, time))

    fun accept(reading: Reading): Boolean {
        val (sample, report) = reading
        if (sample != null) keep(telemetry, sample.call, sample)
        if (report != null) keep(weather, report.call, report)
        reading.definition?.let { d ->
            keep(definitions,d.call,definitions[d.call].orEmpty() + (d.kind to (reading.time to d)))
        }
        return sample != null || report != null || reading.definition != null
    }

    private fun <T> keep(values: MutableMap<String,T>, call: String, value:T) {
        values.remove(call)
        values[call] = value
        if (values.size > 1000) values.remove(values.keys.first())
    }

    fun clear() { weather.clear(); telemetry.clear(); definitions.clear() }

    fun addTo(point: JSONObject, station: AprsStation, now: Long, other: StationReadings? = null) {
        point.put("altitudeMeters", AprsSpatial.details(station).altitudeMeters)
        addObservations(point,station.callsign,now,other)
    }

    fun addObservations(point: JSONObject, call: String, now: Long, other: StationReadings?) {
        listOfNotNull(weather[call],other?.weather?.get(call)).maxByOrNull { it.time }?.takeIf { now-it.time in 0..3_600_000L }?.let {
            point.put("humidity", it.humidity)
            point.put("weatherAt",it.time).put("temperature",it.temperatureC).put("wind",it.windKph)
                .put("direction",it.windDegrees).put("gust",it.gustKph).put("pressure",it.pressureHpa)
                .put("rainHour",it.rainHourMm).put("rainDay",it.rainDayMm).put("rainMidnight",it.rainMidnightMm)
        }
        listOfNotNull(telemetry[call],other?.telemetry?.get(call)).maxByOrNull { it.time }?.takeIf { now-it.time in 0..3_600_000L }?.let {
            fun definition(kind: String) = listOfNotNull(definitions[call]?.get(kind), other?.definitions?.get(call)?.get(kind)).maxByOrNull { entry -> entry.first }?.second
            val equation = definition("EQNS")
            point.put("telemetryAt",it.time).put("sequence",it.sequence)
            point.put("names",JSONArray(definition("PARM")?.values.orEmpty()))
            point.put("units",JSONArray(definition("UNIT")?.values.orEmpty()))
            point.put("sense",definition("BITS")?.values?.firstOrNull())
            point.put("analog", JSONArray(it.analog.mapIndexed { i, value -> AprsObservations.engineering(value,i,equation) }))
            point.put("bits", it.bits ?: JSONObject.NULL)
        }
    }
}
