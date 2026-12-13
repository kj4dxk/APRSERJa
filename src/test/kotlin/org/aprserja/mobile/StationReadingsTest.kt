package org.aprserja.mobile

import org.aprsfoundation.core.AprsProtocol
import org.json.JSONObject
import kotlin.test.*

class StationReadingsTest {
    @Test fun packetFieldsReachStationDetailsWithoutInventingDigitalReadings() {
        val readings=StationReadings()
        val station=assertNotNull(AprsProtocol.parse("EL-OE4XBJ>APRS:!3627.23N/09406.91W-/A=00009870cm",1))
        fun point()=JSONObject().also { readings.addTo(it,station,2) }
        assertTrue(readings.receive("EL-OE4XBJ>RXTLM-1:T#446,0.00,0.01,0,1,0.0,00000000",1))
        assertEquals("00000000",point().getString("bits"))
        assertEquals(0.01,point().getJSONArray("analog").getDouble(1))
        assertEquals(29.8704,point().getDouble("altitudeMeters"),0.000001)
        assertTrue(readings.receive("EL-OE4XBJ>APLRG1:=L0*pVPq;v# !G|\"R%0|",2))
        assertTrue(point().has("bits") && point().isNull("bits"))
        assertTrue(readings.receive("VE3KSR>APRS:\$ULTW00000000FDDF3A2A----0000000000000375008B018B00000000",2))
        val wx=JSONObject().also { readings.addTo(it,station.copy(callsign="VE3KSR"),2) }
        assertEquals(88.5,wx.getDouble("humidity"))
    }
    @Test fun positionlessTelemetryUsesDefinitionsAcrossTransportsAndKeepsSsidsSeparate() {
        val radio=StationReadings()
        val internet=StationReadings()
        assertTrue(radio.receive("N0CALL-1>APRS:T#003,2,0,0,0,0,10000000",10))
        assertTrue(internet.receive("N0CALL-1>APRS::N0CALL-1 :PARM.Voltage,B,C,D,E,Pump",11))
        assertTrue(internet.receive("N0CALL-1>APRS::N0CALL-1 :UNIT.V",11))
        assertTrue(internet.receive("N0CALL-1>APRS::N0CALL-1 :EQNS.0,2,1,0,1,0,0,1,0,0,1,0,0,1,0",11))
        assertTrue(internet.receive("N0CALL-1>APRS::N0CALL-1 :BITS.10000000",11))
        val point=JSONObject()
        internet.addObservations(point,"N0CALL-1",12,radio)
        assertEquals(5.0,point.getJSONArray("analog").getDouble(0))
        assertEquals("Voltage",point.getJSONArray("names").getString(0))
        assertEquals("V",point.getJSONArray("units").getString(0))
        assertEquals("10000000",point.getString("sense"))
        assertFalse(point.has("lat"))
        val other=JSONObject()
        internet.addObservations(other,"N0CALL-2",12,radio)
        assertFalse(other.has("telemetryAt"))
    }
}
