package it.marconeri.heartmonitor.bridge

import android.content.Context
import android.util.Base64
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.*
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.work.*
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import java.time.Duration
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.concurrent.TimeUnit

class HealthAutoSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    companion object {
        const val PREFS = "heart_monitor_bridge"
        const val KEY_ENABLED = "auto_sync_enabled"
        const val KEY_TOKEN = "github_token"
        const val KEY_LAST_SYNC = "last_auto_sync"
        const val KEY_LAST_RESULT = "last_auto_sync_result"
        const val UNIQUE_WORK = "heart-monitor-health-auto-sync"

        private const val OWNER = "marconeri70"
        private const val REPO = "my-heart-monitor"
        private const val PATH = "health-sync/latest.json"
        private const val QRING = "com.app.cq.ring"
        private const val OMRON = "com.omronhealthcare.omronconnect"

        fun schedule(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .build()

            val request = PeriodicWorkRequestBuilder<HealthAutoSyncWorker>(
                15, TimeUnit.MINUTES
            )
                .setConstraints(constraints)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                UNIQUE_WORK,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }

        fun runNow(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            WorkManager.getInstance(context).enqueue(
                OneTimeWorkRequestBuilder<HealthAutoSyncWorker>()
                    .setConstraints(constraints)
                    .build()
            )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(UNIQUE_WORK)
        }
    }

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_ENABLED, false)) return Result.success()

        val token = prefs.getString(KEY_TOKEN, null)?.trim().orEmpty()
        if (token.isBlank()) {
            saveResult("Token GitHub mancante")
            return Result.failure()
        }

        if (HealthConnectClient.getSdkStatus(applicationContext) != HealthConnectClient.SDK_AVAILABLE) {
            saveResult("Health Connect non disponibile")
            return Result.retry()
        }

        return try {
            val client = HealthConnectClient.getOrCreate(applicationContext)
            val granted = client.permissionController.getGrantedPermissions()
            val required = setOf(
                HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND,
                HealthPermission.getReadPermission(BloodPressureRecord::class),
                HealthPermission.getReadPermission(HeartRateRecord::class),
                HealthPermission.getReadPermission(OxygenSaturationRecord::class),
                HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class),
                HealthPermission.getReadPermission(StepsRecord::class),
                HealthPermission.getReadPermission(DistanceRecord::class),
                HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
                HealthPermission.getReadPermission(SleepSessionRecord::class)
            )
            if (!granted.containsAll(required)) {
                saveResult("Permessi Health Connect insufficienti per Auto Sync")
                return Result.failure()
            }

            val root = buildSnapshot(client)
            val encrypted = encryptPayload(token, root.toString())
            uploadToGitHub(token, encrypted)

            val now = Instant.now().toString()
            prefs.edit()
                .putString(KEY_LAST_SYNC, now)
                .putString(KEY_LAST_RESULT, "OK")
                .apply()
            Result.success()
        } catch (e: Exception) {
            saveResult(e.message ?: e.javaClass.simpleName)
            Result.retry()
        }
    }

    private suspend fun buildSnapshot(client: HealthConnectClient): JSONObject {
        val end = Instant.now()
        val start = end.minus(7, ChronoUnit.DAYS)
        val filter = TimeRangeFilter.between(start, end)

        val root = JSONObject()
            .put("schema", "heart-monitor-auto-sync-v1")
            .put("generatedAt", end.toString())
            .put("windowDays", 7)

        val data = JSONObject()
        val sources = linkedSetOf<String>()

        val heart = JSONArray()
        val heartSamples = mutableListOf<Triple<Instant, Long, String>>()
        client.readRecords(ReadRecordsRequest(HeartRateRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (source != QRING) return@forEach
            sources += source
            r.samples.forEach { sample ->
                heartSamples += Triple(sample.time, sample.beatsPerMinute, source)
                heart.put(JSONObject()
                    .put("time", sample.time.toString())
                    .put("bpm", sample.beatsPerMinute)
                    .put("source", source))
            }
        }
        data.put("heartRate", heart)

        val pressure = JSONArray()
        client.readRecords(ReadRecordsRequest(BloodPressureRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (!source.startsWith(OMRON)) return@forEach
            sources += source
            val nearestBpm = heartSamples
                .minByOrNull { kotlin.math.abs(Duration.between(it.first, r.time).toMillis()) }
                ?.takeIf { kotlin.math.abs(Duration.between(it.first, r.time).toMinutes()) <= 5 }
                ?.second
            pressure.put(JSONObject()
                .put("time", r.time.toString())
                .put("systolic", r.systolic.inMillimetersOfMercury)
                .put("diastolic", r.diastolic.inMillimetersOfMercury)
                .put("bpm", nearestBpm)
                .put("source", source))
        }
        data.put("bloodPressure", pressure)

        val spo2 = JSONArray()
        client.readRecords(ReadRecordsRequest(OxygenSaturationRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (source != QRING) return@forEach
            sources += source
            spo2.put(JSONObject()
                .put("time", r.time.toString())
                .put("percentage", r.percentage.value)
                .put("source", source))
        }
        data.put("oxygenSaturation", spo2)

        val hrv = JSONArray()
        client.readRecords(ReadRecordsRequest(HeartRateVariabilityRmssdRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (source != QRING) return@forEach
            sources += source
            hrv.put(JSONObject()
                .put("time", r.time.toString())
                .put("millis", r.heartRateVariabilityMillis)
                .put("source", source))
        }
        data.put("hrv", hrv)

        val steps = JSONArray()
        client.readRecords(ReadRecordsRequest(StepsRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (source != QRING) return@forEach
            sources += source
            steps.put(JSONObject()
                .put("startTime", r.startTime.toString())
                .put("endTime", r.endTime.toString())
                .put("count", r.count)
                .put("source", source))
        }
        data.put("steps", steps)

        val distance = JSONArray()
        client.readRecords(ReadRecordsRequest(DistanceRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (source != QRING) return@forEach
            sources += source
            distance.put(JSONObject()
                .put("startTime", r.startTime.toString())
                .put("endTime", r.endTime.toString())
                .put("meters", r.distance.inMeters)
                .put("source", source))
        }
        data.put("distance", distance)

        val calories = JSONArray()
        client.readRecords(ReadRecordsRequest(TotalCaloriesBurnedRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (source != QRING) return@forEach
            sources += source
            calories.put(JSONObject()
                .put("startTime", r.startTime.toString())
                .put("endTime", r.endTime.toString())
                .put("kcal", r.energy.inKilocalories)
                .put("source", source))
        }
        data.put("calories", calories)

        val sleep = JSONArray()
        client.readRecords(ReadRecordsRequest(SleepSessionRecord::class, filter)).records.forEach { r ->
            val source = r.metadata.dataOrigin.packageName
            if (source != QRING) return@forEach
            sources += source
            val stages = JSONArray()
            r.stages.forEach { stage ->
                stages.put(JSONObject()
                    .put("startTime", stage.startTime.toString())
                    .put("endTime", stage.endTime.toString())
                    .put("stage", stage.stage)
                    .put("minutes", Duration.between(stage.startTime, stage.endTime).toMinutes()))
            }
            sleep.put(JSONObject()
                .put("startTime", r.startTime.toString())
                .put("endTime", r.endTime.toString())
                .put("minutes", Duration.between(r.startTime, r.endTime).toMinutes())
                .put("source", source)
                .put("stages", stages))
        }
        data.put("sleep", sleep)

        root.put("sources", JSONArray(sources.toList()))
        root.put("data", data)
        return root
    }

    private fun encryptPayload(token: String, plaintext: String): String {
        val keyBytes = MessageDigest.getInstance("SHA-256")
            .digest(("heart-monitor-auto-sync-v1|" + token).toByteArray(Charsets.UTF_8))
        val key = SecretKeySpec(keyBytes, "AES")
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
        val encrypted = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))

        fun b64url(bytes: ByteArray): String =
            Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

        return JSONObject()
            .put("schema", "heart-monitor-auto-sync-encrypted-v1")
            .put("alg", "AES-256-GCM")
            .put("iv", b64url(iv))
            .put("ciphertext", b64url(encrypted))
            .toString()
    }

    private fun uploadToGitHub(token: String, content: String) {
        val api = "https://api.github.com/repos/$OWNER/$REPO/contents/$PATH"
        var sha: String? = null

        val get = (URL("$api?ref=main&t=${System.currentTimeMillis()}").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("User-Agent", "HeartMonitorBridge/1.3")
            connectTimeout = 15000
            readTimeout = 15000
        }

        try {
            if (get.responseCode == 200) {
                val body = get.inputStream.bufferedReader().use { it.readText() }
                sha = JSONObject(body).optString("sha").takeIf { it.isNotBlank() }
            } else if (get.responseCode != 404) {
                val err = get.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                throw IllegalStateException("GitHub GET ${get.responseCode}: $err")
            }
        } finally {
            get.disconnect()
        }

        val encoded = Base64.encodeToString(content.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
        val payload = JSONObject()
            .put("message", "Auto sync Health Connect")
            .put("content", encoded)
            .put("branch", "main")
        if (sha != null) payload.put("sha", sha)

        val put = (URL(api).openConnection() as HttpURLConnection).apply {
            requestMethod = "PUT"
            doOutput = true
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("User-Agent", "HeartMonitorBridge/1.3")
            connectTimeout = 15000
            readTimeout = 20000
        }

        try {
            put.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val code = put.responseCode
            if (code !in 200..299) {
                val err = put.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                throw IllegalStateException("GitHub PUT $code: $err")
            }
        } finally {
            put.disconnect()
        }
    }

    private fun saveResult(message: String) {
        applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_LAST_RESULT, message)
            .apply()
    }
}
