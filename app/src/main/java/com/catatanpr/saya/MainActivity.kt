package com.catatanpr.saya

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var root: FrameLayout
    private var pendingWebRequest: PermissionRequest? = null
    private var pendingWebResources: Array<String> = emptyArray()
    private var fileChooserCallback: android.webkit.ValueCallback<Array<Uri>>? = null
    private var pendingAndroidPermissions: Array<String> = emptyArray()
    private val cameraEnabled = false
    private val microphoneEnabled = false
    private val externalLinks = true

    private val runtimePermissionLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        val request = pendingWebRequest
        val allGranted = pendingAndroidPermissions.isNotEmpty() && pendingAndroidPermissions.all { permission ->
            result[permission] == true || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
        }
        if (allGranted) request?.grant(pendingWebResources) else request?.deny()
        pendingWebRequest = null
        pendingWebResources = emptyArray()
        pendingAndroidPermissions = emptyArray()
    }

    private val filePickerLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = fileChooserCallback
        if (callback != null) {
            val selectedUris = if (result.resultCode == Activity.RESULT_OK) {
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            } else null
            callback.onReceiveValue(selectedUris)
            fileChooserCallback = null
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(8, 20, 38)
        window.navigationBarColor = Color.rgb(8, 20, 38)
        root = FrameLayout(this)
        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = true
        webView.settings.allowContentAccess = true
        webView.settings.javaScriptCanOpenWindowsAutomatically = false
        webView.settings.setSupportMultipleWindows(false)
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                val scheme = url.scheme?.lowercase() ?: return false
                if (scheme == "file" || scheme == "about" || scheme == "data") return false
                if (scheme == "http" || scheme == "https") {
                    if (externalLinks && url.host != null) {
                        try { startActivity(Intent(Intent.ACTION_VIEW, url)); return true } catch (_: Exception) { return false }
                    }
                    return false
                }
                return true
            }
            override fun onPageFinished(view: WebView?, url: String?) { hideSplash() }
            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: android.webkit.WebResourceError?) {
                if (request?.isForMainFrame == true) hideSplash()
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                runOnUiThread { handleWebPermission(request) }
            }
            override fun onShowFileChooser(
                view: WebView?,
                filePathCallback: android.webkit.ValueCallback<Array<Uri>>?,
                fileChooserParams: WebChromeClient.FileChooserParams?
            ): Boolean {
                if (filePathCallback == null || fileChooserParams == null) return false
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback
                return try {
                    filePickerLauncher.launch(fileChooserParams.createIntent())
                    true
                } catch (_: Exception) {
                    fileChooserCallback = null
                    filePathCallback.onReceiveValue(null)
                    false
                }
            }
        }
        root.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        showSplash()
        webView.loadUrl("file:///android_asset/site/" + Uri.encode("CatatanPRKU-Server/index.html", "/"))
    }

    private fun handleWebPermission(request: PermissionRequest?) {
        if (request == null) return
        val androidPermissions = mutableListOf<String>()
        val allowedResources = mutableListOf<String>()
        for (resource in request.resources) {
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> if (cameraEnabled) { androidPermissions.add(Manifest.permission.CAMERA); allowedResources.add(resource) }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> if (microphoneEnabled) { androidPermissions.add(Manifest.permission.RECORD_AUDIO); allowedResources.add(resource) }
            }
        }
        if (allowedResources.isEmpty()) { request.deny(); return }
        val unique = androidPermissions.distinct().toTypedArray()
        val missing = unique.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isEmpty()) { request.grant(allowedResources.toTypedArray()); return }
        if (pendingWebRequest != null) { request.deny(); return }
        pendingWebRequest = request
        pendingWebResources = allowedResources.toTypedArray()
        pendingAndroidPermissions = missing.toTypedArray()
        runtimePermissionLauncher.launch(missing.toTypedArray())
    }

    private fun showSplash() {
        val splash = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.rgb(8, 20, 38))
            val mark = TextView(this@MainActivity).apply {
                text = "CatatanPRKU"
                textSize = 22f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
                setPadding(28, 20, 28, 20)
            }
            addView(mark)
            if (false) {
                try {
                    val input = assets.open("splash_custom.png")
                    val bitmap = android.graphics.BitmapFactory.decodeStream(input)
                    input.close()
                    if (bitmap != null) {
                        val imageView = ImageView(this@MainActivity).apply {
                            setImageBitmap(bitmap)
                            scaleType = ImageView.ScaleType.FIT_CENTER
                            adjustViewBounds = true
                        }
                        addView(imageView, LinearLayout.LayoutParams(240, 240))
                    }
                } catch (_: Exception) { }
            }
            val label = TextView(this@MainActivity).apply {
                text = "Memuat aplikasi…"
                textSize = 12f
                setTextColor(Color.rgb(117, 202, 222))
            }
            addView(label)
        }
        splash.tag = "build2apk_splash"
        root.addView(splash, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun hideSplash() {
        val splash = root.findViewWithTag<View>("build2apk_splash") ?: return
        splash.animate().alpha(0f).setDuration(220).withEndAction { root.removeView(splash) }.start()
    }

    @Deprecated("Deprecated in Android API")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = null
        if (::webView.isInitialized) { webView.stopLoading(); webView.destroy() }
        super.onDestroy()
    }
}
