package com.bogjot.widgets

import android.app.AlarmManager
import android.content.Context
import android.os.BatteryManager
import android.text.format.DateFormat
import org.json.JSONObject
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.Calendar
import kotlin.math.roundToLong

/**
 * Live values for a widget at one moment: {time}, {date}, {battery}, {temp}… in texts and the progress
 * of bars and rings. [atMillis] = 0 means now. The editor (render.js) has the same list — keep both in step.
 */
class Live(private val ctx: Context, atMillis: Long = 0L) {
    val cal: Calendar = Calendar.getInstance().apply { if (atMillis > 0L) timeInMillis = atMillis }
    private val is24: Boolean = DateFormat.is24HourFormat(ctx)
    val battery: Int
    val charging: Boolean

    init {
        val bm = ctx.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        battery = (bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: 0).coerceIn(0, 100)
        charging = bm?.isCharging ?: false
    }

    private val weather: JSONObject by lazy { Weather.data(ctx) }
    private val place: JSONObject? by lazy { Weather.place(ctx) }

    private val hour get() = cal.get(Calendar.HOUR_OF_DAY)
    private val minute get() = cal.get(Calendar.MINUTE)
    private val dayOfMonth get() = cal.get(Calendar.DAY_OF_MONTH)
    private val month get() = cal.get(Calendar.MONTH)

    /** Monday = 0 … Sunday = 6 */
    private val weekday get() = (cal.get(Calendar.DAY_OF_WEEK) + 5) % 7

    private fun cap(s: String) = s.replaceFirstChar { it.uppercaseChar() }

    private fun two(n: Int) = n.toString().padStart(2, '0')

    private fun clock(h: Int, m: Int): String =
        if (is24) "${two(h)}:${two(m)}" else "${if (h % 12 == 0) 12 else h % 12}:${two(m)}"

    private fun weatherNumber(key: String): String {
        if (!weather.has(key)) return "–"
        val v = weather.optDouble(key)
        if (v.isNaN()) return "–"
        return v.roundToLong().toString()
    }

    private fun weatherInfo(): Pair<String, String>? {
        if (!weather.has("code")) return null
        return Weather.info(weather.optInt("code", -1), weather.optInt("isDay", 1) == 1)
    }

    /** The next alarm set in the clock app: "07:30" within a day, else "пт 07:30"; "" when none. */
    fun alarmText(): String {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return ""
        val next = am.nextAlarmClock ?: return ""
        val c = Calendar.getInstance().apply { timeInMillis = next.triggerTime }
        val t = clock(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
        val soon = next.triggerTime - System.currentTimeMillis() < 24 * 3600_000L
        return if (soon) t else DAYS_SHORT[(c.get(Calendar.DAY_OF_WEEK) + 5) % 7] + " " + t
    }

    private fun value(key: String, arg: String): String? = when (key) {
        "time" -> clock(hour, minute)
        "hh" -> if (is24) two(hour) else two(if (hour % 12 == 0) 12 else hour % 12)
        "h" -> if (is24) hour.toString() else (if (hour % 12 == 0) 12 else hour % 12).toString()
        "mm" -> two(minute)
        "ampm" -> if (hour < 12) "AM" else "PM"
        "date" -> "$dayOfMonth ${MONTHS_GEN[month]}"
        "d" -> dayOfMonth.toString()
        "dd" -> two(dayOfMonth)
        "MM" -> two(month + 1)
        "yyyy" -> cal.get(Calendar.YEAR).toString()
        "yy" -> two(cal.get(Calendar.YEAR) % 100)
        "month" -> MONTHS[month]
        "Month" -> cap(MONTHS[month])
        "mon" -> MONTHS[month].take(3)
        "day" -> DAYS[weekday]
        "Day" -> cap(DAYS[weekday])
        "dy" -> DAYS_SHORT[weekday]
        "Dy" -> cap(DAYS_SHORT[weekday])
        "battery" -> battery.toString()
        "charging" -> if (charging) "⚡" else ""
        "greeting" -> when (hour) {
            in 5..11 -> "Доброе утро"
            in 12..16 -> "Добрый день"
            in 17..22 -> "Добрый вечер"
            else -> "Доброй ночи"
        }
        "daysleft" -> try {
            val today = LocalDate.of(cal.get(Calendar.YEAR), month + 1, dayOfMonth)
            ChronoUnit.DAYS.between(today, LocalDate.parse(arg.trim())).toString()
        } catch (_: Exception) {
            "?"
        }
        "day%", "week%", "month%", "year%" -> Math.round(progress(key.dropLast(1), 0.0) * 100).toString()
        "temp", "feels", "tmax", "tmin", "humidity", "wind" -> weatherNumber(key)
        "weather" -> weatherInfo()?.second ?: "–"
        "wicon" -> weatherInfo()?.first ?: ""
        "city" -> place?.optString("name", "–") ?: "–"
        "alarm" -> alarmText()
        else -> null
    }

    fun text(template: String): String = PATTERN.replace(template) { m ->
        value(m.groupValues[1], m.groupValues[2]) ?: m.value
    }

    /** 0…1 for bars and rings */
    fun progress(source: String, fixed: Double): Double {
        val minOfDay = hour * 60 + minute
        val p = when (source) {
            "battery" -> battery / 100.0
            "day" -> minOfDay / 1440.0
            "week" -> (weekday * 1440 + minOfDay) / (7 * 1440.0)
            "month" -> ((dayOfMonth - 1) * 1440 + minOfDay) /
                    (cal.getActualMaximum(Calendar.DAY_OF_MONTH) * 1440.0)
            "year" -> ((cal.get(Calendar.DAY_OF_YEAR) - 1) * 1440 + minOfDay) /
                    (cal.getActualMaximum(Calendar.DAY_OF_YEAR) * 1440.0)
            else -> fixed / 100.0
        }
        return p.coerceIn(0.0, 1.0)
    }

    companion object {
        private val PATTERN = Regex("\\{([A-Za-z]+%?)(?::([^}]*))?\\}")

        val MONTHS = arrayOf(
            "январь", "февраль", "март", "апрель", "май", "июнь",
            "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"
        )
        val MONTHS_GEN = arrayOf(
            "января", "февраля", "марта", "апреля", "мая", "июня",
            "июля", "августа", "сентября", "октября", "ноября", "декабря"
        )
        val DAYS = arrayOf("понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье")
        val DAYS_SHORT = arrayOf("пн", "вт", "ср", "чт", "пт", "сб", "вс")
    }
}
