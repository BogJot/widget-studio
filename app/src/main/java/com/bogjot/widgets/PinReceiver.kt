package com.bogjot.widgets

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The launcher calls this after the user agreed to place a widget pinned from the editor. */
class PinReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        val designId = intent.getStringExtra(EXTRA_DESIGN)
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID && designId != null) {
            Store.assign(context, widgetId, designId)
            Store.takePendingPin(context)
        }
        Widgets.updateAll(context)
    }

    companion object {
        const val EXTRA_DESIGN = "design"
    }
}
