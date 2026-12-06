package org.aprserja.mobile

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Foreground, user-initiated updates from the project's public GitHub release. */
class AppUpdates(private val activity: Activity) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var dialog: AlertDialog? = null
    private var work: Job? = null
    private var ready: File? = null
    private val folder get() = File(activity.cacheDir, "updates")
    private data class Release(val version:String, val url:String, val size:Long, val digest:String)

    private fun message(title:String, details:String): AlertDialog.Builder {
        dialog?.dismiss()
        return AlertDialog.Builder(activity).setTitle(title).setMessage(details)
    }

    private fun request(url:String): HttpURLConnection {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 12000
        connection.readTimeout = 20000
        connection.setRequestProperty("User-Agent","APRSERJa/"+BuildConfig.VERSION_NAME)
        return connection
    }

    private fun latest(): Release {
        val connection=request("https://api.github.com/repos/kj4dxk/APRSERJa/releases/latest")
        try {
            check(connection.responseCode==200){"GitHub returned HTTP "+connection.responseCode}
            val info=JSONObject(connection.inputStream.bufferedReader().use {it.readText()})
            val version=info.getString("tag_name")
            require(version.matches(Regex("""\d{4}\.\d{2}\.\d{2}\.\d{4}"""))){"Unrecognized release version"}
            val assets=info.getJSONArray("assets")
            val apk=(0 until assets.length()).map {assets.getJSONObject(it)}.first {it.getString("name")=="APRSERJa.apk"}
            val url=apk.getString("browser_download_url")
            val hash=apk.getString("digest").removePrefix("sha256:")
            val size=apk.getLong("size")
            check(url=="https://github.com/kj4dxk/APRSERJa/releases/download/$version/APRSERJa.apk" &&
                hash.matches(Regex("[a-f0-9]{64}")) && size in 1..150_000_000){"Invalid release metadata"}
            return Release(version,url,size,hash)
        } finally { connection.disconnect() }
    }

    fun checkNow() {
        if(work?.isActive==true || dialog?.isShowing==true)return
        ready=null
        runTask("Checking GitHub…") {
            val release=withContext(Dispatchers.IO){latest()}
            if(release.version<=BuildConfig.VERSION_NAME){
                dialog=message("You're up to date","Installed version "+BuildConfig.VERSION_NAME).setPositiveButton("Done",null).show()
            } else {
                dialog=message("Update available","APRSERJa "+release.version+" · "+android.text.format.Formatter.formatFileSize(activity,release.size)+
                    "\nInstalled version "+BuildConfig.VERSION_NAME).setNegativeButton("Later",null)
                    .setPositiveButton("Download"){_,_-> download(release)}.show()
            }
        }
    }

    private fun runTask(status:String, task:suspend ()->Unit) {
        dialog=message("APRSERJa update",status).setNegativeButton("Cancel"){_,_->work?.cancel()}.show()
        dialog?.setOnCancelListener {work?.cancel()}
        work=scope.launch {
            try {task()} catch(e:CancellationException){throw e}
            catch(e:Exception){dialog=message("Update unavailable",e.localizedMessage ?: "Please try again.").setPositiveButton("Close",null).show()}
        }
    }

    private fun download(release:Release)=runTask("Downloading "+release.version+"…") {
        val file=withContext(Dispatchers.IO){
            folder.mkdirs()
            val temp=File.createTempFile("download-", ".apk",activity.cacheDir)
            val connection=request(release.url)
            try {
                check(connection.responseCode==200){"Download returned HTTP "+connection.responseCode}
                val hash=MessageDigest.getInstance("SHA-256")
                var total=0L
                var last=-1
                connection.inputStream.use {input->temp.outputStream().use {output->
                    val buf=ByteArray(65536)
                    while(true){
                        ensureActive()
                        val n=input.read(buf)
                        if(n<0)break
                        total+=n
                        check(total<=release.size){"Unexpected APK size"}
                        output.write(buf,0,n);hash.update(buf,0,n)
                        val percent=(total*100/release.size).toInt()
                        if(percent!=last){last=percent;withContext(Dispatchers.Main){dialog?.setMessage("Downloading "+release.version+" · "+percent+"%")}}
                    }
                }}
                val digest=hash.digest().joinToString(""){"%02x".format(it)}
                check(total==release.size && digest==release.digest){"The download failed its integrity check. Please try again."}
                verifyPackage(temp,release.version)
                ensureActive()
                val target=File(folder,"APRSERJa.apk")
                check(temp.renameTo(target)){"Unable to save update"}
                target
            } finally {connection.disconnect();temp.delete()}
        }
        ready=file
        dialog=message("Ready to install","Verified APRSERJa "+release.version+". Android will ask you to confirm the update.")
            .setPositiveButton("Install"){_,_->install()}.setNegativeButton("Later",null).show()
    }

    @Suppress("DEPRECATION")
    private fun verifyPackage(file:File, version:String) {
        val pm=activity.packageManager
        val candidate=pm.getPackageArchiveInfo(file.path,PackageManager.GET_SIGNATURES)
        val current=pm.getPackageInfo(activity.packageName,PackageManager.GET_SIGNATURES)
        check(candidate!=null && candidate.packageName==current.packageName && candidate.versionName==version &&
            candidate.versionCode>current.versionCode && !current.signatures.isNullOrEmpty() &&
            candidate.signatures?.toSet()==current.signatures?.toSet()){"APK identity, version or signing certificate does not match this installation."}
    }

    fun install() {
        val file=ready ?: return
        try {
            if(!activity.packageManager.canRequestPackageInstalls()){
                dialog=message("Allow APRSERJa updates","Enable Allow from this source for APRSERJa, then return here to install.")
                    .setPositiveButton("Open settings"){_,_->
                        try {activity.startActivityForResult(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+activity.packageName)),41)}
                        catch(e:android.content.ActivityNotFoundException){dialog=message("Settings unavailable","Open Android settings and allow APRSERJa to install updates.").setPositiveButton("Close",null).show()}
                    }.setNegativeButton("Later",null).show()
                return
            }
            val uri=FileProvider.getUriForFile(activity,activity.packageName+".updates",file)
            activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        }catch(e:Exception){dialog=message("Cannot start installer",e.localizedMessage ?: "Try again.").setPositiveButton("Close",null).show()}
    }
    fun saveState(state:android.os.Bundle){state.putBoolean("pending-apk-install",ready?.isFile==true)}
    fun restoreState(state:android.os.Bundle?){
        if(state?.getBoolean("pending-apk-install")==true)ready=File(folder,"APRSERJa.apk").takeIf {it.isFile}
    }
    fun permissionReturned(){
        if(activity.packageManager.canRequestPackageInstalls())install()
        else dialog=message("Installation paused","You can check for updates again when you're ready.").setPositiveButton("Close",null).show()
    }
    fun close(){scope.cancel();dialog?.dismiss()}
}
