// SPDX-License-Identifier: AGPL-3.0-only
package org.aprserja.mobile

import android.content.Context
import org.aprsfoundation.core.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import java.io.RandomAccessFile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.aprsfoundation.core.AprsConnectionState
import org.aprsfoundation.core.AprsIsClient
import org.aprsfoundation.core.AprsIsConfig
import org.aprsfoundation.core.AprsMessages
import org.aprsfoundation.core.AprsProtocol
import org.aprsfoundation.core.AprsStation
import org.aprsfoundation.core.AprsTnc
import org.aprsfoundation.core.RadioPacket
import org.aprsfoundation.core.ChatSession
import org.aprsfoundation.core.ChatRow
import org.aprsfoundation.core.AprsServices
import org.aprsfoundation.core.ImportedChat
import org.json.JSONArray
import org.json.JSONObject

/** Application-scoped adapter from the bundled WebView to the shared APRS and chat engine. */
class MobileAprs(context: Context, private val event: (String, String) -> Unit) {
    private data class ThreadAddress(val peer:String, val group:String="")
    private data class Conversation(val account:String, val address:ThreadAddress, val limit:Int=50)
    private val internetOnlyPeers=setOf("ANSRVR")
    private val groupName=Regex("[A-Z0-9_-]{1,20}")

    private fun threadAddress(row:ChatRow):ThreadAddress {
        val name=when {
            !row.outgoing && row.body.startsWith("N:") -> row.body.substringAfter("N:").substringBefore(' ')
            row.outgoing && row.peer=="ANSRVR" -> {
                val parts=row.body.split(' ',limit=3)
                if(parts.firstOrNull() in setOf("CQ","J","U","K","D","?")) parts.getOrNull(1) else null
            }
            else -> null
        }?.uppercase()?.takeIf(groupName::matches)
        return if(name==null) ThreadAddress(row.peer) else ThreadAddress("ANSRVR",name)
    }

    private fun messageText(row:ChatRow, address:ThreadAddress):String {
        if(address.group.isEmpty())return row.body
        return when {
            !row.outgoing -> row.body.substringAfter(' ',row.body)
            row.body.startsWith("CQ ") -> row.body.split(' ',limit=3).getOrElse(2){row.body}
            row.body.startsWith("J ") -> "Quiet join requested"
            row.body.startsWith("U ") -> "Leave requested"
            else -> row.body
        }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val preferences = context.getSharedPreferences("radio", Context.MODE_PRIVATE)
    private val store = MobileChatStore(context.applicationContext)
    private val migration = CompletableDeferred<Unit>()
    private val conversation = MutableStateFlow(Conversation("", ThreadAddress("")))
    private var internetAccount=""
    private var client: AprsIsClient? = null
    private var internetChat: ChatSession? = null
    private var radioChat: ChatSession? = null
    private var radioAccount = ""
    private val rfReadings = StationReadings()
    private val internetReadings = StationReadings()
    private var rfStations=emptyList<Pair<AprsStation,String>>()
    private var internetStations=emptyList<AprsStation>()
    private var observers: Job? = null
    private val tncDevices = AndroidTncDevices(context.applicationContext)
    private var tnc: TncLink? = null
    private var tncJob: Job? = null
    private var discovery: Job? = null
    private var internetRequest = 0L
    private var radioRequest = 0L

    private var tncName=""
    private val callsignListener=android.content.SharedPreferences.OnSharedPreferenceChangeListener { _,key ->
        if(key=="call")scope.launch {
            val link=tnc ?: return@launch
            link.status(tncName)?.let {event("tncStatus",it)}
            if(link.canSend())clearBeaconConnectionWarning(radioAccount)
        }
    }

    init {
        org.aprsfoundation.core.DeviceRegistryFiles.start(scope, context.filesDir.toPath()) {
            val url = java.net.URL(org.aprsfoundation.core.DeviceRegistry.sourceUrl)
            val connection = url.openConnection() as javax.net.ssl.HttpsURLConnection
            try {
                connection.connectTimeout = 15000
                connection.readTimeout = 30000
                require(connection.responseCode == 200)
                connection.inputStream.use { input ->
                    val output = java.io.ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        require(output.size() + count <= 2_000_000)
                        output.write(buffer,0,count)
                    }
                    output.toString("UTF-8")
                }
            } finally { connection.disconnect() }
        }
        preferences.registerOnSharedPreferenceChangeListener(callsignListener)
        scope.launch {
            combine(store.revision, conversation) { _, selected -> selected }.collectLatest { selected ->
                saved("Unable to read chat history") {
                    migration.await()
                    val all = store.rows(selected.account)
                    val inbox = JSONArray()
                    val threads=all.groupBy(::threadAddress)
                    for ((address,messages) in threads.entries.sortedByDescending {it.value.last().time}) {
                        val last=messages.last()
                        inbox.put(JSONObject().put("peer",address.peer).put("group",address.group)
                            .put("body",messageText(last,address)).put("status",last.status)
                            .put("unread",messages.count {it.unread}).put("time",last.time))
                    }
                    event("inbox",JSONObject().put("account",selected.account).put("items",inbox).toString())
                    val notifiedKey="notified-"+selected.account
                    val lastId=preferences.getLong(notifiedKey,0)
                    val unseen=all.filter {it.unread && it.id>lastId}
                    for((address,batch) in unseen.groupBy(::threadAddress)){
                        val latest=batch.maxBy {it.id}
                        event("incomingQso",JSONObject().put("account",selected.account).put("peer",address.peer)
                            .put("group",address.group).put("body",messageText(latest,address)).toString())
                    }
                    unseen.maxOfOrNull {it.id}?.let {preferences.edit().putLong(notifiedKey,it).apply()}
                    val rows = JSONArray()
                    val thread=threads[selected.address].orEmpty()
                    for (row in thread.takeLast(selected.limit)) {
                        rows.put(JSONObject().put("body", messageText(row,selected.address)).put("sender",row.peer).put("outgoing", row.outgoing)
                            .put("status", row.status).put("time",row.time).put("id",row.id).put("unread",row.unread))
                    }
                    event("history", JSONObject().put("account", selected.account).put("peer", selected.address.peer).put("group",selected.address.group)
                        .put("earlier", thread.size>rows.length()).put("rows", rows).toString())
                }
            }
        }
    }

    fun importLegacy(chats: String, outbox: String) {
        scope.launch {
            if (migration.isCompleted) return@launch
            saved("Unable to import existing chats") {
                store.importOnce("webview-radio-v1") {
                    legacyRows(preferences.getString("chats", null).orEmpty().ifEmpty { chats }, false) +
                        legacyRows(preferences.getString("outbox", null).orEmpty().ifEmpty { outbox }, true)
                }
            }
            migration.complete(Unit)
        }
    }

    fun displayed(account:String,peer:String,group:String,ids:String) {
        val selected=conversation.value
        if(selected.account!=account || selected.address!=ThreadAddress(peer,group))return
        val visible=ids.split(',').mapNotNull {it.toLongOrNull()}.toSet()
        scope.launch {if(conversation.value==selected)saved("Unable to mark messages read"){
            val rows=store.rows(account,peer.takeIf {group.isEmpty()})
            if(conversation.value==selected) {
                rows.filter {it.unread && it.id in visible && threadAddress(it)==selected.address}
                    .groupBy {it.peer}.forEach {(sender,seen)->store.markDisplayed(account,sender,seen.map {it.id})}
            }
        }}
    }

    fun earlier(account:String,peer:String,group:String){
        val selected=conversation.value
        if(selected.account==account && selected.address==ThreadAddress(peer,group))
            conversation.value=selected.copy(limit=selected.limit+50)
    }

    fun select(account:String,peer:String,group:String) {
        conversation.value=Conversation(account,ThreadAddress(peer,group))
    }

    fun enqueue(account:String,peer:String,text:String,group:String,action:String,request:String) {
        fun rejected(message:String) = event("chatSendError",JSONObject().put("request",request).put("message",message).toString())
        scope.launch {
            val command=if(group.isEmpty())null else runCatching {
                require(peer=="ANSRVR" && groupName.matches(group) && action in setOf("CQ","J","U"))
                require(action!="CQ" || text.isNotBlank())
                AprsServices.group(action,group,if(action=="CQ")text else "")
            }.getOrNull()
            if(!AprsProtocol.validCallsign(account) || !AprsProtocol.validCallsign(peer) || account==peer ||
                (if(group.isEmpty()) !AprsMessages.validLongText(text) else command==null)) {
                rejected(if(group.isEmpty()) "Enter valid callsigns and a message of up to 300 APRS characters."
                    else "Check the group name and message length.")
                return@launch
            }
            saved("Unable to save the message",::rejected) {
                migration.await()
                if(command!=null)store.enqueueParts(account,peer,listOf(command),internetOnly=true)
                else if(peer in internetOnlyPeers)store.enqueueParts(account,peer,AprsMessages.split(text),internetOnly=true)
                else store.enqueue(account,peer,text)
                event("queued",JSONObject().put("account",account).put("peer",peer).put("group",group)
                    .put("body",text).put("action",action).put("request",request).toString())
            }
        }
    }

    private var internetWrites = java.util.concurrent.atomic.AtomicLong()
    private var centerStartupFilter=false
    private var activeFilter=ReceiveSettings()
    @JvmOverloads fun connect(host: String, port: Int, call: String, pass: String, lat: Double, lon: Double, startup:Boolean=false) {
        scope.launch {
            val filter = try {
                val saved=preferences.all
                ReceiveSettings((saved["is-radius"] as? String)?.toIntOrNull() ?: 100,
                    saved["is-mode"] as? String ?: "range", saved["is-terms"] as? String ?: "")
            } catch (_: IllegalArgumentException) {
                event("status","Check APRS-IS radius and filter terms")
                return@launch
            }
            val config = try {
                AprsIsConfig(call, pass, host.trim(), port, lat, lon,
                    radiusKm=filter.km, filterMode=filter.mode, customFilter=filter.terms,
                    application = "APRSERJa", applicationVersion = BuildConfig.VERSION_NAME)
            } catch (_: IllegalArgumentException) {
                event("status", "Check callsign, server, port and passcode")
                return@launch
            }
            val request = ++internetRequest
            migration.await()
            if (request != internetRequest) return@launch
            stopInternet()
            val next = AprsIsClient()
            internetAccount=call
            activeFilter=filter
            centerStartupFilter=startup && filter.mode=="range"
            client = next
            val internetRepository=object : ChatRepository by store {
                override suspend fun pending(account: String): List<PendingChat> {
                    val routes=if(radioAccount==account && tnc?.canSend()==true) setOf("is") else setOf("is","best")
                    return store.pending(account,routes,internetOnlyPeers)
                }
            }
            val writes = java.util.concurrent.atomic.AtomicLong()
            internetWrites = writes
            var received = 0L
            val counted = object : AprsMessageTransport by next {
                override suspend fun sendPending(account: String, message: PendingChat) {
                    next.sendPending(account,message)
                    writes.incrementAndGet()
                }
                override suspend fun acknowledge(account: String, recipient: String, id: String) {
                    next.acknowledge(account,recipient,id)
                    writes.incrementAndGet()
                }
            }
            internetChat = ChatSession(call, counted, internetRepository, scope) { event("chatError", it) }
            next.start(config)
            centerFilterOnFix()
            observers = scope.launch {
                launch {
                    next.state.collect { state ->
                        event("status", when (state) {
                            AprsConnectionState.STOPPED, AprsConnectionState.CONNECTING -> "Connecting"
                            AprsConnectionState.RECEIVING -> "Receiving"
                            AprsConnectionState.VERIFIED -> "Verified as $call"
                            AprsConnectionState.RECONNECTING -> "Reconnecting"
                        })
                        if(state==AprsConnectionState.VERIFIED)clearBeaconConnectionWarning(call)
                    }
                }
                launch {
                    next.packets.map { StationReadings.decode(it,System.currentTimeMillis()) }
                        .flowOn(Dispatchers.Default).collect { reading ->
                            received++
                            if (internetReadings.accept(reading)) scheduleReadingsUpdate()
                        }
                }
                launch {
                    while (isActive) {
                        event("isCounters","RX $received · TX ${writes.get()} host writes")
                        delay(1000)
                    }
                }
                launch {
                    next.stations.collect {internetStations=it;publishStations()}
                }
            }
        }
    }

    fun listTncDevices(kind: String) {
        discovery?.cancel()
        discovery = scope.launch {
            try {
                event("tncDevices", JSONObject().put("kind", kind)
                    .put("devices", JSONArray(tncDevices.list(kind))).toString())
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                event("tncDeviceError", JSONObject().put("kind", kind)
                    .put("message", error.message ?: "Could not list devices").toString())
            }
        }
    }

    fun connectTnc(kind: String, protocolName: String, device: String, host: String, port: Int, baud: Int,
                   channel: Int, call: String, rawPath: String, transmit: Boolean) {
        scope.launch {
            val codec = try {
                val protocol = AprsTnc.Protocol.valueOf(protocolName)
                require(protocol != AprsTnc.Protocol.AGW || kind == "tcp")
                require(protocol == AprsTnc.Protocol.KISS || kind != "ble")
                AprsTnc(protocol, channel)
            } catch (_: IllegalArgumentException) {
                event("tncStatus", "Check the TNC protocol, connection type and radio channel")
                return@launch
            }
            val path = rawPath.trim().uppercase().takeIf { it.isNotEmpty() }
                ?.split(',')?.map { it.trim() }.orEmpty()
            if (!AprsProtocol.validCallsign(call) || !RadioPacket.address(call) || call.endsWith("-0") || path.size > 8 ||
                path.any { !RadioPacket.address(it) || it.substringBefore('-') in listOf("TCPIP", "TCPXX", "NOGATE", "RFONLY") }) {
                event("tncStatus", "Check the RF callsign and digipeater path")
                return@launch
            }
            val request = ++radioRequest
            migration.await()
            if (request != radioRequest) return@launch
            stopRadio()
            radioAccount=call
            val stations = RadioPositions()
            val name = codec.protocol.name + " TNC"
            tncName=name
            tncJob = scope.launch {
                // Expire RF positions even while the modem is quiet or reconnecting.
                launch {
                    while(isActive && request==radioRequest) {
                        delay(15_000)
                        val snapshot=stations.snapshot(System.currentTimeMillis())
                        if(snapshot!=rfStations) { rfStations=snapshot;publishStations() }
                    }
                }
                var attempt = 0
                while (isActive && request==radioRequest) {
                val link = TncLink(call,AprsTnc(codec.protocol,channel),path,transmit,channel,{call==savedCallsign()}) { event("diagnostic", it) }
                tnc = link
                val radioRepository=object : ChatRepository by store {
                    override suspend fun pending(account:String):List<PendingChat> =
                        store.pending(account,setOf("rf","best"),internetOnlyPeers)
                }
                radioChat = ChatSession(call, link, radioRepository, scope) { event("chatError", it) }
                event("tncStatus", "Opening $name…")
                try {
                    val open = tncDevices.prepare(kind, device, host.trim(), port, baud)
                    link.run(open, {
                        attempt = 0
                        event("diagnostic", link.diagnostics())
                        link.status(name)?.let {event("tncStatus",it)}
                        if(link.canSend())clearBeaconConnectionWarning(call)
                    }) { packet ->
                        val now = System.currentTimeMillis()
                        val snapshot = stations.receive(packet, now)
                        withContext(Dispatchers.Main) { rfReadings.receive(packet.line(),now); rfStations=snapshot;publishStations(); event("diagnostic", link.diagnostics()) }
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Exception) {
                    if (tnc === link && request==radioRequest && isActive) {
                        radioChat?.close()
                        radioChat = null
                        tnc = null
                        val seconds = MobileRadio.retrySeconds(attempt++)
                        event("tncStatus", "$name · " + (error.message ?: "connection failed") + " · retry in ${seconds}s")
                        link.close()
                        delay(seconds * 1000L)
                    } else return@launch
                } finally {
                    link.close()
                }
                }
            }
        }
    }

    private var readingsUpdate: Job? = null

    private fun scheduleReadingsUpdate() {
        if (readingsUpdate?.isActive == true) return
        readingsUpdate = scope.launch {
            delay(500)
            publishStations()
        }
    }

    private fun publishStations() {
        val now = System.currentTimeMillis()
        val stations=(rfStations + internetStations.map { it to "APRS-IS" })
            .sortedByDescending {it.first.heardAtMillis}.distinctBy {it.first.callsign}
        val points = JSONArray()
        for ((station, source) in stations) {
            points.put(JSONObject().put("name", station.callsign)
                .put("device",station.deviceName).put("source",source).put("heard",station.heardAtMillis).put("comment",station.comment).put("lat", station.latitude).put("lon", station.longitude)
                .put("table",station.symbolTable.toString()).put("symbol",station.symbol.toString()).also { point ->
                    internetReadings.addTo(point,station,now,rfReadings)
                })
        }
        val positioned = stations.mapTo(mutableSetOf()) { it.first.callsign }
        for (call in (internetReadings.calls + rfReadings.calls) - positioned) {
            val point = JSONObject().put("name",call)
            internetReadings.addObservations(point,call,now,rfReadings)
            if (point.has("weatherAt") || point.has("telemetryAt")) points.put(point)
        }
        event("stations", points.toString())
    }

    private var policy = AdaptiveBeaconPolicy(BeaconTiming())
    private var mode = ""
    private var sending: Job? = null
    private val directory = context.getExternalFilesDir(null) ?: context.filesDir
    private val recorder = java.util.concurrent.Executors.newSingleThreadExecutor()
    private var track: java.io.File? = null

    private var latestFix:BeaconPosition?=null
    fun position(location: android.location.Location) {
        val now = System.currentTimeMillis()
        val ageMillis=(android.os.SystemClock.elapsedRealtimeNanos()-location.elapsedRealtimeNanos)/1_000_000
        if (!location.hasAccuracy() || location.accuracy !in 0f..100f || ageMillis !in 0..30000) return
        val p = BeaconPosition(AprsFix(location.latitude, location.longitude, now-ageMillis, location.accuracy.toDouble()),
            location.speed.takeIf { location.hasSpeed() }?.times(1.94384449),
            location.bearing.takeIf { location.hasBearing() }?.toDouble(),
            location.altitude.takeIf { location.hasAltitude() })
        latestFix=p
        if(beaconWaitingForFix) {
            beaconWaitingForFix=false
            event("beaconResult","")
        }
        centerFilterOnFix()

        if (preferences.getString("gpx", "on") == "on") {
            val file = track ?: java.io.File(directory, "APRSERJa-" + now + ".gpx").also { track = it }
            recorder.execute {
                try {
                    RandomAccessFile(file, "rw").use { out ->
                        if (out.length() == 0L) out.writeBytes(MobileRadio.gpxStart)
                        else out.seek(out.length() - MobileRadio.gpxEnd.length)
                        out.writeBytes(MobileRadio.gpxPoint(p) + MobileRadio.gpxEnd)
                    }
                } catch (e: Exception) { event("diagnostic", "GPX write failed: " + e.message) }
            }
        } else track = null
        val selected = preferences.getString("beacon", "off").orEmpty()
        if (selected != mode) {
            policy = AdaptiveBeaconPolicy(BeaconTiming(smart = selected == "smart"))
            mode = selected
        }
        val link = tnc ?: return
        if (selected !in listOf("genius", "smart") || !link.canSend() || sending?.isActive == true) return
        val decision = policy.evaluate(p, now, true) ?: return
        sendBeacon(link,p,now,decision.reason)
    }

    private fun centerFilterOnFix(){
        if(!centerStartupFilter)return
        val fix=latestFix?.fix ?: return
        if(System.currentTimeMillis()-fix.timeMillis !in 0..30000)return
        val current=client ?: return
        current.receiveFilter.value=activeFilter.compose(internetAccount,fix.latitude,fix.longitude)
        centerStartupFilter=false
    }

    private var beaconBlockedByConnection=false
    private var beaconWaitingForFix=false

    private fun savedCallsign()=preferences.getString("call","").orEmpty().trim().uppercase()

    private fun clearBeaconConnectionWarning(account:String) {
        if(beaconBlockedByConnection && account==savedCallsign()) {
            beaconBlockedByConnection=false
            event("beaconResult","")
        }
    }

    fun beaconNow(){
        scope.launch {
            val now=System.currentTimeMillis()
            val p=latestFix
            val link=tnc
            val account=savedCallsign()
            val verified=client?.takeIf {it.state.value==AprsConnectionState.VERIFIED}
            val internet=verified?.takeIf {account==internetAccount}
            val radio=link?.takeIf {it.canSend() && radioAccount==account}
            beaconBlockedByConnection=internet==null && radio==null
            beaconWaitingForFix=!beaconBlockedByConnection && (p==null || now-p.fix.timeMillis !in 0..30000)
            when {
                beaconBlockedByConnection->{
                    val detail=when {
                        verified!=null -> "APRS-IS is verified as $internetAccount. Connect using your saved beacon callsign."
                        client?.state?.value==AprsConnectionState.CONNECTING || client?.state?.value==AprsConnectionState.RECONNECTING ->
                            "Waiting for APRS-IS to verify your login."
                        else -> "Sign in to APRS-IS with a verified passcode or connect a transmit-enabled RF port."
                    }
                    event("beaconResult",detail)
                }
                p==null || now-p.fix.timeMillis !in 0..30000->event("beaconResult","Start GPS and wait for a fresh, accurate fix.")
                sending?.isActive==true->event("beaconHint","A beacon write is already in progress.")
                else->{
                    val decision=policy.evaluate(p,now,true,forced=true)
                    if(decision!=null)sendBeacon(radio,p,now,decision.reason,internet,account)
                    else event("beaconHint","Wait two seconds between beacon writes.")
                }
            }
        }
    }

    private fun sendBeacon(link:TncLink?,p:BeaconPosition,now:Long,reason:String,internet:AprsIsClient?=null,account:String=""){
        val activePolicy = policy
        val symbol = StationBeacon(preferences.getString("beacon-symbol", null))
        sending = scope.launch {
            try {
                if(internet!=null) {
                    val writes = internetWrites
                    internet.sendBroadcast(account,symbol.internet(account,p.fix))
                    if (client === internet) writes.incrementAndGet()
                }
                else requireNotNull(link).beacon(p,symbol)
                activePolicy.sent(p, now)
                beaconBlockedByConnection=false
                event("beaconResult",(if(internet!=null)"APRS-IS" else "RF")+" host write succeeded · "+reason+" · "+java.text.DateFormat.getTimeInstance().format(java.util.Date(now)))
                if(internet==null && link!=null)event("diagnostic",link.diagnostics())
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { event("beaconResult", "Beacon write failed: " + e.message) }
        }
    }

    fun exportGpx(context: Context, uri: android.net.Uri) {
        recorder.execute {
            try {
                val latest = directory.listFiles()?.filter { it.name.startsWith("APRSERJa-") && it.extension == "gpx" }
                    ?.maxByOrNull { it.lastModified() } ?: error("No GPS fixes recorded yet")
                checkNotNull(context.contentResolver.openOutputStream(uri, "wt")).use { out ->
                    latest.inputStream().use { it.copyTo(out) }
                }
                event("diagnostic", "GPX exported")
            } catch (e: Exception) { event("diagnostic", "GPX export failed: " + e.message) }
        }
    }

    fun querySetup() {
        scope.launch {
            try {
                checkNotNull(tnc) { "Connect a Mobilinkd KISS TNC first" }.querySetup {event("setupReading", it)}
            } catch (e: Exception) { event("setupReading", e.message ?: "Query failed") }
        }
    }

    fun disconnectInternet() {
        scope.launch {
            internetRequest++
            stopInternet()
            event("status","Disconnected")
        }
    }

    fun disconnectRadio() {
        scope.launch {
            radioRequest++
            stopRadio()
            event("tncStatus","Disconnected")
        }
    }

    fun close() {
        stopInternet()
        stopRadio()
        recorder.shutdown()
        scope.cancel()
        CoroutineScope(Dispatchers.IO).launch { store.shutdown() }
    }

    private fun stopInternet() {
        observers?.cancel()
        observers=null
        internetChat?.close()
        internetChat=null
        client?.stop()
        client=null
        internetReadings.clear()
        internetStations=emptyList()
        publishStations()
    }

    private fun stopRadio() {
        sending?.cancel()
        radioChat?.close()
        radioChat=null
        val job=tncJob
        val link=tnc
        tncJob=null
        tnc=null
        job?.cancel()
        link?.close()
        radioAccount=""
        rfReadings.clear()
        rfStations=emptyList()
        publishStations()
    }

    private suspend fun saved(error: String, report:(String)->Unit={event("chatError",it)}, action: suspend () -> Unit) {
        try {
            action()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            report(error)
        }
    }

    private fun legacyRows(json: String, outgoing: Boolean): List<ImportedChat> = buildList {
        val records = JSONArray(json.ifEmpty { "[]" })
        for (i in 0 until records.length()) {
            val record = records.optJSONObject(i) ?: continue
            val account = record.optString("account").trim().uppercase()
            val peer = record.optString("peer").trim().uppercase()
            if (account.isEmpty() || peer.isEmpty()) continue
            val id = record.optString("id").takeIf { !record.isNull("id") && it.isNotEmpty() }
            val body = if (outgoing) record.optString("body") else record.optString("text").removePrefix("$peer · ")
            val status = if (outgoing) when (record.optString("state")) {
                "queued" -> "QUEUED"
                "acknowledged" -> "ACKNOWLEDGED"
                "rejected" -> "REJECTED"
                else -> "NO_ACK"
            } else "RECEIVED"
            val attempts = record.optInt("attempts").coerceIn(0, 5)
            val lastSend = if (attempts > 0) (record.optLong("next") - 30_000L * attempts).coerceAtLeast(0) else 0
            // Preserve malformed historic rows for display, without submitting them on air.
            val safeStatus = if (status == "QUEUED" &&
                (!AprsProtocol.validCallsign(account) || !AprsMessages.validAddressee(peer) ||
                    !AprsMessages.validText(body) || id?.matches(Regex("[A-Za-z0-9]{1,5}")) != true)
            ) "NO_ACK" else status
            add(ImportedChat(account, peer, body, outgoing, id, record.optLong("time").takeIf { it > 0 },
                safeStatus, attempts, lastSend))
        }
    }
}
