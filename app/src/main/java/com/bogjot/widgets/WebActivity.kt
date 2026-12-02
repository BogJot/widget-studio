package com.bogjot.widgets

import android.annotation.SuppressLint
import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.format.DateFormat
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import kotlin.concurrent.thread
import kotlin.math.max

/** The editor is a web page in assets/www; this activity hosts it and gives it a bridge to Android. */
abstract class WebActivity : ComponentActivity() {

    protected lateinit var webView: WebView
    protected var pageReady = false

    /** Widget being configured (ConfigActivity), or INVALID_APPWIDGET_ID in the normal app. */
    protected open val widgetId: Int = AppWidgetManager.INVALID_APPWIDGET_ID

    private val imagePicker = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri == null) {
            callJs("window.App && App.onImage(null)")
        } else {
            thread {
                val name = try {
                    saveImage(uri)
                } catch (_: Throwable) {
                    null
                }
                callJs("window.App && App.onImage(${if (name == null) "null" else JSONObject.quote(name)})")
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/img/", WebViewAssetLoader.InternalStoragePathHandler(this, Store.imagesDir(this)))
            .build()

        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == APP_HOST) return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                } catch (_: Exception) {
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                pageReady = true
            }
        }

        webView.addJavascriptInterface(Bridge(), "Android")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("(window.App && App.back()) ? '1' : '0'") { result ->
                    if (result == null || !result.contains("1")) {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })

        webView.loadUrl("https://$APP_HOST/assets/www/index.html")
    }

    override fun onResume() {
        super.onResume()
        if (pageReady) callJs("window.App && App.onResume()")
    }

    protected fun callJs(script: String) {
        runOnUiThread {
            if (::webView.isInitialized) webView.evaluateJavascript(script, null)
        }
    }

    /** What the page should show first. */
    protected open fun startState(): JSONObject = JSONObject()

    /** Copies a picked picture into our folder, at most 1400 px on its long side; returns its file name. */
    private fun saveImage(uri: Uri): String {
        val source = ImageDecoder.createSource(contentResolver, uri)
        val bmp = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val w = info.size.width
            val h = info.size.height
            val longSide = max(w, h)
            if (longSide > 1400) {
                val k = 1400.0 / longSide
                decoder.setTargetSize((w * k).toInt().coerceAtLeast(1), (h * k).toInt().coerceAtLeast(1))
            }
        }
        val name = "img_" + UUID.randomUUID().toString().replace("-", "").take(16) + ".png"
        File(Store.imagesDir(this), name).outputStream().use { out ->
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
        return name
    }

    inner class Bridge {
        private val ctx: Context get() = this@WebActivity

        @JavascriptInterface
        fun start(): String {
            val o = startState()
            o.put("widgetId", widgetId)
            o.put("is24", DateFormat.is24HourFormat(ctx))
            o.put("density", resources.displayMetrics.density.toDouble())
            return o.toString()
        }

        @JavascriptInterface
        fun listDesigns(): String = JSONArray(Store.list(ctx)).toString()

        @JavascriptInterface
        fun saveDesign(json: String): Boolean = try {
            val ok = Store.save(ctx, JSONObject(json))
            Widgets.updateAll(ctx)
            ok
        } catch (_: Exception) {
            false
        }

        @JavascriptInterface
        fun deleteDesign(id: String) {
            Store.delete(ctx, id)
            Widgets.updateAll(ctx)
        }

        @JavascriptInterface
        fun battery(): String {
            val live = Live(ctx)
            return JSONObject()
                .put("level", live.battery)
                .put("charging", live.charging)
                .put("alarm", live.alarmText())
                .toString()
        }

        // ----- weather -----

        @JavascriptInterface
        fun weather(): String = JSONObject()
            .put("place", Weather.place(ctx) ?: JSONObject.NULL)
            .put("data", Weather.data(ctx))
            .toString()

        @JavascriptInterface
        fun weatherSearch(query: String) {
            thread {
                val result = try {
                    Weather.search(query).toString()
                } catch (_: Exception) {
                    "null"
                }
                callJs("window.App && App.onWeatherSearch($result)")
            }
        }

        @JavascriptInterface
        fun weatherSet(placeJson: String) {
            val place = try {
                JSONObject(placeJson)
            } catch (_: Exception) {
                return
            }
            Weather.setPlace(ctx, place)
            refreshWeatherInBackground()
        }

        @JavascriptInterface
        fun weatherRefresh() {
            refreshWeatherInBackground()
        }

        @JavascriptInterface
        fun weatherClear() {
            Weather.clear(ctx)
            Widgets.updateAll(ctx)
        }

        private fun refreshWeatherInBackground() {
            thread {
                val ok = Weather.refresh(ctx)
                Widgets.updateAll(ctx)
                callJs("window.App && App.onWeather($ok, ${weather()})")
            }
        }

        @JavascriptInterface
        fun pickImage() {
            runOnUiThread {
                imagePicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
            }
        }

        @JavascriptInterface
        fun listApps(): String {
            val pm = packageManager
            val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val apps = pm.queryIntentActivities(launcher, PackageManager.MATCH_ALL)
                .map { it.activityInfo.packageName to it.loadLabel(pm).toString() }
                .distinctBy { it.first }
                .sortedBy { it.second.lowercase() }
            val arr = JSONArray()
            apps.forEach { (pkg, label) -> arr.put(JSONObject().put("pkg", pkg).put("label", label)) }
            return arr.toString()
        }

        @JavascriptInterface
        fun pinWidget(designId: String): Boolean = try {
            Widgets.pin(ctx, designId)
        } catch (_: Exception) {
            false
        }

        @JavascriptInterface
        fun usage(): String = Widgets.usage(ctx).toString()

        @JavascriptInterface
        fun choose(designId: String) {
            val id = widgetId
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return
            Store.assign(ctx, id, designId)
            Widgets.updateAll(ctx)
            runOnUiThread {
                setResult(Activity.RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
                finish()
            }
        }

        /** The widget exactly as the phone draws it; [at] is a moment in ms as text, "" for now. */
        @JavascriptInterface
        fun renderPng(json: String, at: String): String = try {
            val atMillis = at.toDoubleOrNull()?.toLong() ?: 0L
            val bmp = Renderer.render(ctx, JSONObject(json), 900, atMillis)
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
            "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        } catch (_: Exception) {
            ""
        }

        @JavascriptInterface
        fun copyText(text: String) {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("widget", text))
        }

        @JavascriptInterface
        fun pasteText(): String {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val clip = cm.primaryClip ?: return ""
            if (clip.itemCount == 0) return ""
            return clip.getItemAt(0).coerceToText(ctx)?.toString() ?: ""
        }

        @JavascriptInterface
        fun exactAlarms(): Boolean = Widgets.exactAllowed(ctx)

        @JavascriptInterface
        fun openAlarmSettings() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
            runOnUiThread {
                try {
                    startActivity(
                        Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:$packageName"))
                    )
                } catch (_: ActivityNotFoundException) {
                }
            }
        }

        @JavascriptInterface
        fun toast(message: String) {
            runOnUiThread { Toast.makeText(ctx, message, Toast.LENGTH_SHORT).show() }
        }
    }

    companion object {
        const val APP_HOST = "appassets.androidplatform.net"
    }
}

class MainActivity : WebActivity() {
    override fun startState(): JSONObject {
        val o = JSONObject().put("mode", "main")
        intent?.getStringExtra(Widgets.EXTRA_OPEN)?.let { o.put("open", it) }
        return o
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val open = intent.getStringExtra(Widgets.EXTRA_OPEN) ?: return
        if (pageReady) callJs("window.App && App.openDesign(${JSONObject.quote(open)})")
    }
}

class ConfigActivity : WebActivity() {
    override val widgetId: Int
        get() = intent?.extras?.getInt(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        ) ?: AppWidgetManager.INVALID_APPWIDGET_ID

    override fun onCreate(savedInstanceState: Bundle?) {
        // backing out leaves a newly placed widget unconfigured; the launcher then removes it
        setResult(Activity.RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
        super.onCreate(savedInstanceState)
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) finish()
    }

    override fun startState(): JSONObject {
        val o = JSONObject().put("mode", "config")
        Store.designFor(this, widgetId)?.let { o.put("current", it) }
        return o
    }
}
