package com.bogjot.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.util.Calendar
import kotlin.concurrent.thread

class WidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        Widgets.updateAll(context)
        refreshWeatherIfStale(context)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        Widgets.update(context, appWidgetManager, appWidgetId)
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        appWidgetIds.forEach { Store.unassign(context, it) }
    }

    override fun onDisabled(context: Context) {
        Widgets.schedule(context, false)
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Widgets.ACTION_TICK,
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_LOCALE_CHANGED -> {
                Widgets.updateAll(context)
                refreshWeatherIfStale(context)
            }
            Widgets.ACTION_NOOP -> Unit
            else -> super.onReceive(context, intent)
        }
    }

    /** Weather is downloaded at most every half hour, while the receiver is kept alive. */
    private fun refreshWeatherIfStale(context: Context) {
        if (!Weather.stale(context)) return
        val pending = goAsync()
        val app = context.applicationContext
        thread {
            try {
                if (Weather.refresh(app)) Widgets.updateAll(app)
            } finally {
                pending.finish()
            }
        }
    }
}

/** Builds the widgets and keeps their clocks ticking once a minute. */
object Widgets {
    const val ACTION_TICK = "com.bogjot.widgets.TICK"
    const val ACTION_NOOP = "com.bogjot.widgets.NOOP"
    const val EXTRA_OPEN = "open"

    fun ids(ctx: Context): IntArray =
        AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, WidgetProvider::class.java))

    @Synchronized
    fun updateAll(ctx: Context) {
        val mgr = AppWidgetManager.getInstance(ctx)
        val ids = ids(ctx)
        ids.forEach { update(ctx, mgr, it) }
        schedule(ctx, ids.isNotEmpty())
    }

    fun update(ctx: Context, mgr: AppWidgetManager, widgetId: Int) {
        val rv = RemoteViews(ctx.packageName, R.layout.widget)

        var designId = Store.designFor(ctx, widgetId)
        if (designId == null || Store.get(ctx, designId) == null) {
            // a widget just pinned from the editor, or placed without picking a design: give it one
            designId = Store.takePendingPin(ctx)?.takeIf { Store.get(ctx, it) != null }
                ?: Store.list(ctx).firstOrNull()?.optString("id")
            if (designId != null) Store.assign(ctx, widgetId, designId)
        }
        val design = designId?.let { Store.get(ctx, it) }

        // the design's schedule may hand this minute to another design; taps still follow the widget's own design
        val bitmap = design?.let {
            try {
                Renderer.render(ctx, Schedule.resolve(ctx, it, Calendar.getInstance()))
            } catch (_: Throwable) {
                null
            }
        }
        if (design == null || bitmap == null) {
            rv.setViewVisibility(R.id.image, View.GONE)
            rv.setViewVisibility(R.id.empty, View.VISIBLE)
            rv.setOnClickPendingIntent(R.id.root, editorIntent(ctx, widgetId, null))
        } else {
            rv.setViewVisibility(R.id.empty, View.GONE)
            rv.setViewVisibility(R.id.image, View.VISIBLE)
            rv.setImageViewBitmap(R.id.image, bitmap)
            rv.setContentDescription(R.id.image, design.optString("name", "Виджет"))
            rv.setOnClickPendingIntent(R.id.root, tapIntent(ctx, design, widgetId))
        }
        mgr.updateAppWidget(widgetId, rv)
    }

    private val IMMUTABLE =PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

    private fun editorIntent(ctx: Context, widgetId: Int, designId: String?): PendingIntent {
        val intent = Intent(ctx, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        if (designId != null) intent.putExtra(EXTRA_OPEN, designId)
        return PendingIntent.getActivity(ctx, widgetId, intent, IMMUTABLE)
    }

    private fun noopIntent(ctx: Context, widgetId: Int): PendingIntent {
        val intent = Intent(ctx, WidgetProvider::class.java).setAction(ACTION_NOOP)
        return PendingIntent.getBroadcast(ctx, widgetId, intent, IMMUTABLE)
    }

    private fun tapIntent(ctx: Context, design: JSONObject, widgetId: Int): PendingIntent {
        val tap = design.optJSONObject("tap") ?: JSONObject()
        when (tap.optString("action", "editor")) {
            "none" -> return noopIntent(ctx, widgetId)
            "app" -> {
                val launch = ctx.packageManager.getLaunchIntentForPackage(tap.optString("pkg", ""))
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    return PendingIntent.getActivity(ctx, widgetId, launch, IMMUTABLE)
                }
            }
            "url" -> {
                var url = tap.optString("url", "").trim()
                if (url.isNotEmpty()) {
                    if (!url.contains("://")) url = "https://$url"
                    val view = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    return PendingIntent.getActivity(ctx, widgetId, view, IMMUTABLE)
                }
            }
        }
        return editorIntent(ctx, widgetId, design.optString("id"))
    }

    /** Wakes the widgets at the start of each minute; the alarm does not wake a sleeping phone. */
    fun schedule(ctx: Context, on: Boolean) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(ctx, WidgetProvider::class.java).setAction(ACTION_TICK)
        val pi = PendingIntent.getBroadcast(ctx, 0, intent, IMMUTABLE)
        if (!on) {
            am.cancel(pi)
            return
        }
        val next = (System.currentTimeMillis() / 60_000 + 1) * 60_000 + 150
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) {
                am.setExact(AlarmManager.RTC, next, pi)
            } else {
                am.setWindow(AlarmManager.RTC, next, 20_000, pi)
            }
        } catch (_: SecurityException) {
            am.setWindow(AlarmManager.RTC, next, 20_000, pi)
        }
    }

    fun exactAllowed(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        return am.canScheduleExactAlarms()
    }

    /** Asks the launcher to put a new widget with [designId] on the home screen. */
    fun pin(ctx: Context, designId: String): Boolean {
        val mgr = AppWidgetManager.getInstance(ctx)
        if (!mgr.isRequestPinAppWidgetSupported) return false
        Store.setPendingPin(ctx, designId)
        val callback = Intent(ctx, PinReceiver::class.java).putExtra(PinReceiver.EXTRA_DESIGN, designId)
        // mutable: the launcher adds the new widget's id to this explicit intent
        val pi = PendingIntent.getBroadcast(
            ctx,
            designId.hashCode(),
            callback,
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return mgr.requestPinAppWidget(ComponentName(ctx, WidgetProvider::class.java), null, pi)
    }

    /** design id → number of widgets on screens showing it */
    fun usage(ctx: Context): JSONObject {
        val out = JSONObject()
        ids(ctx).forEach { id ->
            val d = Store.designFor(ctx, id) ?: return@forEach
            out.put(d, out.optInt(d, 0) + 1)
        }
        return out
    }
}
