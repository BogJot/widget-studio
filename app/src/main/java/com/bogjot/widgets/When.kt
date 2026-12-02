package com.bogjot.widgets

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * "When" rules for layers and for switching designs, repeating every week (or every year for dates).
 * The editor has the same logic in render.js (whenMatches, cycleIndex, resolveDesign) — keep both in step.
 *
 * A rule looks like:
 *   { "on": "week", "days": [0,1,2,3,4], "allDay": false, "from": "09:00", "to": "18:00" }
 *   { "on": "dates", "date1": "2026-12-31", "date2": "2027-01-01", "yearly": true }
 * Days: Monday = 0 … Sunday = 6. A time window like 22:00–06:00 runs through midnight and
 * belongs to the day it starts on.
 */
object When {

    fun matches(w: JSONObject?, cal: Calendar): Boolean {
        if (w == null) return true
        val minute = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
        var day = cal
        if (!w.optBoolean("allDay", true)) {
            val from = parseTime(w.optString("from", ""))
            val to = parseTime(w.optString("to", ""))
            if (from < to) {
                if (minute < from || minute >= to) return false
            } else if (from > to) {
                if (minute >= from) {
                    // evening part: today
                } else if (minute < to) {
                    // after midnight: the window started yesterday
                    day = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, -1) }
                } else {
                    return false
                }
            }
        }
        return dayMatches(w, day)
    }

    private fun dayMatches(w: JSONObject, c: Calendar): Boolean {
        if (w.optString("on", "week") == "dates") {
            val d1 = parseDate(w.optString("date1", "")) ?: return false
            val d2 = parseDate(w.optString("date2", "")) ?: d1
            val y = c.get(Calendar.YEAR)
            val m = c.get(Calendar.MONTH) + 1
            val d = c.get(Calendar.DAY_OF_MONTH)
            return if (w.optBoolean("yearly", false)) {
                val x = m * 100 + d
                val s = d1[1] * 100 + d1[2]
                val e = d2[1] * 100 + d2[2]
                if (s <= e) x in s..e else (x >= s || x <= e)
            } else {
                val x = y * 10000 + m * 100 + d
                val s = d1[0] * 10000 + d1[1] * 100 + d1[2]
                val e = d2[0] * 10000 + d2[1] * 100 + d2[2]
                if (s <= e) x in s..e else x in e..s
            }
        }
        val days = w.optJSONArray("days") ?: return true
        val weekday = (c.get(Calendar.DAY_OF_WEEK) + 5) % 7
        for (i in 0 until days.length()) {
            if (days.optInt(i, -1) == weekday) return true
        }
        return false
    }

    /** "HH:MM" → minutes of the day */
    fun parseTime(s: String): Int {
        val m = Regex("^(\\d{1,2}):(\\d{2})$").find(s.trim()) ?: return 0
        val h = m.groupValues[1].toInt()
        val min = m.groupValues[2].toInt()
        return (h * 60 + min).coerceIn(0, 1439)
    }

    /** "YYYY-MM-DD" → [year, month, day] */
    fun parseDate(s: String): IntArray? {
        val m = Regex("^(\\d{4})-(\\d{2})-(\\d{2})$").find(s.trim()) ?: return null
        return intArrayOf(m.groupValues[1].toInt(), m.groupValues[2].toInt(), m.groupValues[3].toInt())
    }

    /** Which of [n] items is up now when they take turns every [periodMin] minutes, counted on local time. */
    fun cycleIndex(cal: Calendar, periodMin: Long, n: Int): Int {
        if (n <= 1) return 0
        val ms = cal.timeInMillis
        val localMin = Math.floorDiv(ms + cal.timeZone.getOffset(ms), 60_000L)
        val k = Math.floorDiv(localMin, periodMin.coerceAtLeast(1L))
        return Math.floorMod(k, n.toLong()).toInt()
    }
}

/** Picks the design a widget shows right now: the first matching rule, else the round, else the design itself. */
object Schedule {

    fun resolve(ctx: Context, design: JSONObject, cal: Calendar): JSONObject {
        val sch = design.optJSONObject("schedule") ?: return design
        val rules = sch.optJSONArray("rules") ?: JSONArray()
        for (i in 0 until rules.length()) {
            val r = rules.optJSONObject(i) ?: continue
            if (r.optBoolean("off", false)) continue
            if (!When.matches(r.optJSONObject("when"), cal)) continue
            val target = byId(ctx, design, r.optString("design", "")) ?: continue
            return target
        }
        val rot = sch.optJSONObject("rotate")
        if (rot != null && rot.optBoolean("on", false)) {
            val ids = rot.optJSONArray("designs") ?: JSONArray()
            val list = (0 until ids.length()).mapNotNull { byId(ctx, design, ids.optString(it, "")) }
            if (list.isNotEmpty()) {
                val unit = when (rot.optString("unit", "min")) {
                    "hour" -> 60L
                    "day" -> 1440L
                    else -> 1L
                }
                val every = rot.optDouble("every", 10.0).toLong().coerceAtLeast(1L)
                return list[When.cycleIndex(cal, every * unit, list.size)]
            }
        }
        return design
    }

    private fun byId(ctx: Context, self: JSONObject, id: String): JSONObject? {
        if (id.isEmpty()) return null
        if (id == self.optString("id")) return self
        return Store.get(ctx, id)
    }
}
