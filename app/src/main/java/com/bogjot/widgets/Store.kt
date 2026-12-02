package com.bogjot.widgets

import android.content.Context
import org.json.JSONObject
import java.io.File

/** Designs live as JSON files in files/designs; which widget shows which design lives in prefs. */
object Store {
    private const val PREFS = "widgets"
    private const val PENDING_PIN = "pending_pin"

    fun designsDir(ctx: Context): File = File(ctx.filesDir, "designs").apply { mkdirs() }

    fun imagesDir(ctx: Context): File = File(ctx.filesDir, "images").apply { mkdirs() }

    /** Ids and file names come from the page: keep them to safe characters so they stay inside our folders. */
    fun safe(name: String?): String = (name ?: "").filter { it.isLetterOrDigit() || it == '-' || it == '_' || it == '.' }
        .trimStart('.')
        .take(80)

    fun list(ctx: Context): List<JSONObject> {
        val files = designsDir(ctx).listFiles { f -> f.name.endsWith(".json") } ?: return emptyList()
        return files.mapNotNull { f ->
            try {
                JSONObject(f.readText())
            } catch (_: Exception) {
                null
            }
        }.sortedByDescending { it.optLong("created", 0L) }
    }

    fun get(ctx: Context, id: String?): JSONObject? {
        val safeId = safe(id)
        if (safeId.isEmpty()) return null
        val f = File(designsDir(ctx), "$safeId.json")
        if (!f.exists()) return null
        return try {
            JSONObject(f.readText())
        } catch (_: Exception) {
            null
        }
    }

    fun save(ctx: Context, design: JSONObject): Boolean {
        val safeId = safe(design.optString("id"))
        if (safeId.isEmpty()) return false
        design.put("id", safeId)
        if (!design.has("created")) design.put("created", System.currentTimeMillis())
        design.put("updated", System.currentTimeMillis())
        val dir = designsDir(ctx)
        val tmp = File(dir, "$safeId.json.tmp")
        tmp.writeText(design.toString())
        val target = File(dir, "$safeId.json")
        if (!tmp.renameTo(target)) {
            target.writeText(design.toString())
            tmp.delete()
        }
        return true
    }

    fun delete(ctx: Context, id: String?) {
        val safeId = safe(id)
        if (safeId.isEmpty()) return
        File(designsDir(ctx), "$safeId.json").delete()
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun designFor(ctx: Context, widgetId: Int): String? = prefs(ctx).getString("w_$widgetId", null)

    fun assign(ctx: Context, widgetId: Int, designId: String) {
        prefs(ctx).edit().putString("w_$widgetId", safe(designId)).apply()
    }

    fun unassign(ctx: Context, widgetId: Int) {
        prefs(ctx).edit().remove("w_$widgetId").apply()
    }

    fun setPendingPin(ctx: Context, designId: String) {
        prefs(ctx).edit().putString(PENDING_PIN, safe(designId)).apply()
    }

    fun takePendingPin(ctx: Context): String? {
        val p = prefs(ctx)
        val id = p.getString(PENDING_PIN, null)
        if (id != null) p.edit().remove(PENDING_PIN).apply()
        return id
    }
}
