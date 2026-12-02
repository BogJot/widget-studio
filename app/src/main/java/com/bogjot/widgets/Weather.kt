package com.bogjot.widgets

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Weather from Open-Meteo (free, no key). The chosen place and the last answer live in prefs;
 * widgets read them from there, and the minute tick refreshes them every half hour.
 */
object Weather {
    private const val PREFS = "weather"
    private const val FRESH_MS = 30 * 60_000L
    private const val RETRY_MS = 10 * 60_000L
    private val busy = AtomicBoolean(false)

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** {name, label, lat, lon} or null when no city is chosen */
    fun place(ctx: Context): JSONObject? {
        val s = prefs(ctx).getString("place", null) ?: return null
        return try {
            JSONObject(s)
        } catch (_: Exception) {
            null
        }
    }

    /** {temp, feels, tmax, tmin, humidity, wind, code, isDay, updated} or {} */
    fun data(ctx: Context): JSONObject {
        val s = prefs(ctx).getString("data", null) ?: return JSONObject()
        return try {
            JSONObject(s)
        } catch (_: Exception) {
            JSONObject()
        }
    }

    fun setPlace(ctx: Context, place: JSONObject) {
        prefs(ctx).edit()
            .putString("place", place.toString())
            .remove("data")
            .putLong("lastTry", 0L)
            .apply()
    }

    fun clear(ctx: Context) {
        prefs(ctx).edit().clear().apply()
    }

    fun stale(ctx: Context): Boolean {
        if (place(ctx) == null) return false
        val now = System.currentTimeMillis()
        val updated = data(ctx).optLong("updated", 0L)
        val lastTry = prefs(ctx).getLong("lastTry", 0L)
        return now - updated > FRESH_MS && now - lastTry > RETRY_MS
    }

    /** Downloads the weather for the chosen place. Call off the main thread. */
    fun refresh(ctx: Context): Boolean {
        if (!busy.compareAndSet(false, true)) return false
        return try {
            prefs(ctx).edit().putLong("lastTry", System.currentTimeMillis()).apply()
            val p = place(ctx) ?: return false
            val lat = String.format(Locale.US, "%.4f", p.optDouble("lat"))
            val lon = String.format(Locale.US, "%.4f", p.optDouble("lon"))
            val url = "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon" +
                    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day" +
                    "&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1&wind_speed_unit=ms"
            val json = JSONObject(get(url))
            val cur = json.getJSONObject("current")
            val daily = json.optJSONObject("daily")
            val out = JSONObject()
                .put("temp", cur.optDouble("temperature_2m"))
                .put("feels", cur.optDouble("apparent_temperature"))
                .put("humidity", cur.optDouble("relative_humidity_2m"))
                .put("wind", cur.optDouble("wind_speed_10m"))
                .put("code", cur.optInt("weather_code", -1))
                .put("isDay", cur.optInt("is_day", 1))
                .put("updated", System.currentTimeMillis())
            daily?.optJSONArray("temperature_2m_max")?.let { if (it.length() > 0) out.put("tmax", it.optDouble(0)) }
            daily?.optJSONArray("temperature_2m_min")?.let { if (it.length() > 0) out.put("tmin", it.optDouble(0)) }
            prefs(ctx).edit().putString("data", out.toString()).apply()
            true
        } catch (_: Exception) {
            false
        } finally {
            busy.set(false)
        }
    }

    /** Cities matching [query], as [{name, label, lat, lon}]. Call off the main thread. */
    fun search(query: String): JSONArray {
        val q = URLEncoder.encode(query.trim(), "UTF-8")
        val json = JSONObject(get("https://geocoding-api.open-meteo.com/v1/search?name=$q&count=8&language=ru&format=json"))
        val res = json.optJSONArray("results") ?: JSONArray()
        val out = JSONArray()
        for (i in 0 until res.length()) {
            val r = res.optJSONObject(i) ?: continue
            val parts = listOf(r.optString("name"), r.optString("admin1"), r.optString("country"))
                .filter { it.isNotBlank() }
                .distinct()
            out.put(
                JSONObject()
                    .put("name", r.optString("name"))
                    .put("label", parts.joinToString(", "))
                    .put("lat", r.optDouble("latitude"))
                    .put("lon", r.optDouble("longitude"))
            )
        }
        return out
    }

    private fun get(url: String): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 6_000
        conn.readTimeout = 6_000
        conn.setRequestProperty("User-Agent", "WidgetStudio/1.0 (Android)")
        try {
            if (conn.responseCode !in 200..299) throw IllegalStateException("HTTP ${conn.responseCode}")
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    /** Emoji and words for a WMO weather code. Same table in render.js (weatherInfo). */
    fun info(code: Int, isDay: Boolean): Pair<String, String> = when {
        code == 0 -> (if (isDay) "☀️" else "🌙") to "Ясно"
        code == 1 -> (if (isDay) "🌤️" else "🌙") to "Малооблачно"
        code == 2 -> "⛅" to "Облачно"
        code == 3 -> "☁️" to "Пасмурно"
        code == 45 || code == 48 -> "🌫️" to "Туман"
        code in 51..57 -> "🌦️" to "Морось"
        code in 61..67 -> "🌧️" to "Дождь"
        code in 71..77 -> "🌨️" to "Снег"
        code in 80..82 -> "🌧️" to "Ливень"
        code == 85 || code == 86 -> "🌨️" to "Снегопад"
        code >= 95 -> "⛈️" to "Гроза"
        else -> "🌡️" to "–"
    }
}
