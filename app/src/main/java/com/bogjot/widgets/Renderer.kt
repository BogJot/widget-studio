package com.bogjot.widgets

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Draws a design into a bitmap. All sizes in a design are in dp; the canvas is scaled once.
 * The editor preview (app.js, function drawDesign) follows the same rules — keep both in step.
 */
object Renderer {

    private class CachedImage(val modified: Long, val bitmap: Bitmap)

    private val images = HashMap<String, CachedImage>()

    @Synchronized
    fun render(ctx: Context, design: JSONObject, maxPx: Int = 1100, atMillis: Long = 0L): Bitmap {
        val w = design.optDouble("w", 350.0).toFloat().coerceIn(20f, 2000f)
        val h = design.optDouble("h", 170.0).toFloat().coerceIn(20f, 2000f)
        val density = ctx.resources.displayMetrics.density
        val s = min(density, maxPx / max(w, h))
        val bmp = Bitmap.createBitmap(
            ceil(w * s).toInt().coerceAtLeast(1),
            ceil(h * s).toInt().coerceAtLeast(1),
            Bitmap.Config.ARGB_8888
        )
        val canvas = Canvas(bmp)
        canvas.scale(s, s)
        val live = Live(ctx, atMillis)
        val layers = design.optJSONArray("layers") ?: JSONArray()
        for (i in 0 until layers.length()) {
            val layer = layers.optJSONObject(i) ?: continue
            if (layer.optBoolean("hidden", false)) continue
            // a layer can be shown only on some days or hours
            if (!When.matches(layer.optJSONObject("when"), live.cal)) continue
            try {
                drawLayer(ctx, canvas, layer, live)
            } catch (_: Exception) {
                // one broken layer should not blank the whole widget
            }
        }
        return bmp
    }

    private fun f(o: JSONObject, key: String, def: Double): Float = o.optDouble(key, def).toFloat()

    private fun drawLayer(ctx: Context, c: Canvas, l: JSONObject, live: Live) {
        val x = f(l, "x", 0.0)
        val y = f(l, "y", 0.0)
        val w = f(l, "w", 100.0).coerceAtLeast(1f)
        val h = f(l, "h", 100.0).coerceAtLeast(1f)
        val rot = f(l, "rot", 0.0)
        val opacity = f(l, "opacity", 1.0).coerceIn(0f, 1f)
        if (opacity <= 0f) return

        val saved = c.save()
        if (rot != 0f) c.rotate(rot, x + w / 2, y + h / 2)
        if (opacity < 0.999f) c.saveLayerAlpha(null, (opacity * 255).roundToInt())

        when (l.optString("type")) {
            "rect" -> drawShape(c, l, x, y, w, h, oval = false)
            "oval" -> drawShape(c, l, x, y, w, h, oval = true)
            "text" -> drawText(c, l, x, y, w, h, live)
            "image" -> drawImage(ctx, c, l, x, y, w, h, live)
            "bar" -> drawBar(c, l, x, y, w, h, live)
            "ring" -> drawRing(c, l, x, y, w, h, live)
        }
        c.restoreToCount(saved)
    }

    // ----- paints -----

    fun color(s: String?, def: Int): Int {
        val hex = s?.trim()?.removePrefix("#") ?: return def
        return try {
            when (hex.length) {
                3 -> {
                    val full = hex.map { "$it$it" }.joinToString("")
                    (0xFF shl 24) or full.toLong(16).toInt()
                }
                6 -> (0xFF shl 24) or hex.toLong(16).toInt()
                8 -> {
                    // stored as #RRGGBBAA, like CSS
                    val v = hex.toLong(16)
                    val rgb = ((v shr 8) and 0xFFFFFF).toInt()
                    val a = (v and 0xFF).toInt()
                    (a shl 24) or rgb
                }
                else -> def
            }
        } catch (_: Exception) {
            def
        }
    }

    /** Start and end of a linear gradient at [angle] degrees (0 = left→right, 90 = top→bottom) across a box. */
    private fun gradientLine(angle: Float, x: Float, y: Float, w: Float, h: Float): FloatArray {
        val rad = Math.toRadians(angle.toDouble())
        val dx = cos(rad).toFloat()
        val dy = sin(rad).toFloat()
        val half = (abs(w * dx) + abs(h * dy)) / 2
        val cx = x + w / 2
        val cy = y + h / 2
        return floatArrayOf(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half)
    }

    private fun fillPaint(l: JSONObject, x: Float, y: Float, w: Float, h: Float, key: String = "fill"): Paint {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.style = Paint.Style.FILL
        val c1 = color(l.optString(key, "#ffffffff"), 0xFFFFFFFF.toInt())
        p.color = c1
        if (l.optBoolean("grad", false)) {
            val c2 = color(l.optString("fill2", "#000000ff"), 0xFF000000.toInt())
            val g = gradientLine(f(l, "angle", 0.0), x, y, w, h)
            p.shader = LinearGradient(g[0], g[1], g[2], g[3], c1, c2, Shader.TileMode.CLAMP)
        }
        return p
    }

    private fun roundPath(x: Float, y: Float, w: Float, h: Float, r: Float): Path {
        val path = Path()
        val rr = r.coerceIn(0f, min(w, h) / 2)
        path.addRoundRect(RectF(x, y, x + w, y + h), rr, rr, Path.Direction.CW)
        return path
    }

    // ----- layer types -----

    private fun drawShape(c: Canvas, l: JSONObject, x: Float, y: Float, w: Float, h: Float, oval: Boolean) {
        val r = f(l, "radius", 0.0).coerceIn(0f, min(w, h) / 2)
        val rect = RectF(x, y, x + w, y + h)
        val paint = fillPaint(l, x, y, w, h)
        if (oval) c.drawOval(rect, paint) else c.drawRoundRect(rect, r, r, paint)

        val sw = f(l, "strokeW", 0.0)
        if (sw > 0f) {
            val sp = Paint(Paint.ANTI_ALIAS_FLAG)
            sp.style = Paint.Style.STROKE
            sp.strokeWidth = sw
            sp.color = color(l.optString("stroke", "#ffffffff"), 0xFFFFFFFF.toInt())
            val inner = RectF(x + sw / 2, y + sw / 2, x + w - sw / 2, y + h - sw / 2)
            if (oval) c.drawOval(inner, sp) else {
                val ir = (r - sw / 2).coerceAtLeast(0f)
                c.drawRoundRect(inner, ir, ir, sp)
            }
        }
    }

    private fun typeface(l: JSONObject): Typeface {
        val family = when (l.optString("font", "sans-serif")) {
            "serif" -> "serif"
            "monospace" -> "monospace"
            "condensed" -> "sans-serif-condensed"
            "cursive" -> "cursive"
            "casual" -> "casual"
            else -> "sans-serif"
        }
        val weight = l.optInt("weight", 400).coerceIn(100, 900)
        val italic = l.optBoolean("italic", false)
        return Typeface.create(Typeface.create(family, Typeface.NORMAL), weight, italic)
    }

    private fun drawText(c: Canvas, l: JSONObject, x: Float, y: Float, w: Float, h: Float, live: Live) {
        val text = live.text(l.optString("text", ""))
        if (text.isEmpty()) return
        val size = f(l, "size", 24.0).coerceIn(1f, 1000f)
        val paint = fillPaint(l, x, y, w, h)
        paint.typeface = typeface(l)
        paint.textSize = size
        paint.letterSpacing = f(l, "spacing", 0.0)
        if (l.optBoolean("shadow", false)) {
            paint.setShadowLayer(size * 0.12f + 1f, 0f, size * 0.04f + 0.5f, 0x88000000.toInt())
        }

        val lines = text.split("\n")
        val lineH = size * f(l, "lh", 1.2)
        val total = lines.size * lineH
        val top = when (l.optString("valign", "center")) {
            "top" -> y
            "bottom" -> y + h - total
            else -> y + (h - total) / 2
        }
        val fm = paint.fontMetrics
        val align = l.optString("align", "center")
        lines.forEachIndexed { i, line ->
            val cy = top + i * lineH + lineH / 2
            val baseline = cy - (fm.ascent + fm.descent) / 2
            val tw = paint.measureText(line)
            val tx = when (align) {
                "left" -> x
                "right" -> x + w - tw
                else -> x + (w - tw) / 2
            }
            c.drawText(line, tx, baseline, paint)
        }
    }

    private fun loadImage(ctx: Context, name: String): Bitmap? {
        val safeName = Store.safe(name)
        if (safeName.isEmpty()) return null
        val file = File(Store.imagesDir(ctx), safeName)
        if (!file.exists()) return null
        val cached = images[safeName]
        if (cached != null && cached.modified == file.lastModified()) return cached.bitmap

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        var sample = 1
        while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 1000) sample *= 2
        val bmp = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: return null
        if (images.size > 12) images.clear()
        images[safeName] = CachedImage(file.lastModified(), bmp)
        return bmp
    }

    /** One photo, or several taking turns every `every` minutes (a slideshow). */
    private fun imageName(l: JSONObject, live: Live): String {
        val list = l.optJSONArray("srcs")
        if (list != null && list.length() > 0) {
            val every = l.optDouble("every", 60.0).toLong().coerceAtLeast(1L)
            return list.optString(When.cycleIndex(live.cal, every, list.length()), "")
        }
        return l.optString("src", "")
    }

    private fun drawImage(ctx: Context, c: Canvas, l: JSONObject, x: Float, y: Float, w: Float, h: Float, live: Live) {
        val bmp = loadImage(ctx, imageName(l, live)) ?: return
        val bw = bmp.width.toFloat()
        val bh = bmp.height.toFloat()
        val src: Rect
        val dst: RectF
        when (l.optString("fit", "cover")) {
            "contain" -> {
                val k = min(w / bw, h / bh)
                val dw = bw * k
                val dh = bh * k
                src = Rect(0, 0, bmp.width, bmp.height)
                dst = RectF(x + (w - dw) / 2, y + (h - dh) / 2, x + (w + dw) / 2, y + (h + dh) / 2)
            }
            "stretch" -> {
                src = Rect(0, 0, bmp.width, bmp.height)
                dst = RectF(x, y, x + w, y + h)
            }
            else -> {
                val k = max(w / bw, h / bh)
                val sw = w / k
                val sh = h / k
                val sx = (bw - sw) / 2
                val sy = (bh - sh) / 2
                src = Rect(sx.roundToInt(), sy.roundToInt(), (sx + sw).roundToInt(), (sy + sh).roundToInt())
                dst = RectF(x, y, x + w, y + h)
            }
        }
        val saved = c.save()
        c.clipPath(roundPath(dst.left, dst.top, dst.width(), dst.height(), f(l, "radius", 0.0)))
        c.drawBitmap(bmp, src, dst, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
        c.restoreToCount(saved)
    }

    private fun drawBar(c: Canvas, l: JSONObject, x: Float, y: Float, w: Float, h: Float, live: Live) {
        val p = live.progress(l.optString("source", "battery"), l.optDouble("value", 50.0)).toFloat()
        val r = f(l, "radius", 999.0)
        val track = roundPath(x, y, w, h, r)
        val tp = Paint(Paint.ANTI_ALIAS_FLAG)
        tp.color = color(l.optString("track", "#ffffff33"), 0x33FFFFFF)
        c.drawPath(track, tp)
        if (p <= 0f) return
        val saved = c.save()
        c.clipPath(track)
        val fp = fillPaint(l, x, y, w, h)
        if (l.optBoolean("vertical", false)) {
            c.drawRect(x, y + h * (1 - p), x + w, y + h, fp)
        } else {
            c.drawRect(x, y, x + w * p, y + h, fp)
        }
        c.restoreToCount(saved)
    }

    private fun drawRing(c: Canvas, l: JSONObject, x: Float, y: Float, w: Float, h: Float, live: Live) {
        val p = live.progress(l.optString("source", "battery"), l.optDouble("value", 50.0)).toFloat()
        val t = f(l, "thick", 10.0).coerceIn(0.5f, min(w, h) / 2)
        val oval = RectF(x + t / 2, y + t / 2, x + w - t / 2, y + h - t / 2)
        val round = l.optBoolean("roundCap", true)

        val tp = Paint(Paint.ANTI_ALIAS_FLAG)
        tp.style = Paint.Style.STROKE
        tp.strokeWidth = t
        tp.color = color(l.optString("track", "#ffffff33"), 0x33FFFFFF)
        c.drawArc(oval, 0f, 360f, false, tp)
        if (p <= 0f) return

        val fp = fillPaint(l, x, y, w, h)
        fp.style = Paint.Style.STROKE
        fp.strokeWidth = t
        if (round) fp.strokeCap = Paint.Cap.ROUND
        c.drawArc(oval, f(l, "start", -90.0), 360f * p, false, fp)
    }
}
