package net.fmvault.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat

class MainActivity : ComponentActivity() {

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST/"
    }

    private lateinit var web: WebView
    private lateinit var store: VaultStore
    private lateinit var server: VaultServer
    private var geoPending: Pair<String, GeolocationPermissions.Callback>? = null

    private val pickFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri: Uri? ->
        if (uri != null) {
            try {
                contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (e: SecurityException) { /* still readable for this session */ }
            store.root = uri
        }
        loadStart()
    }

    private val askLocation = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        geoPending?.let { (origin, cb) -> cb.invoke(origin, granted, false) }
        geoPending = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = VaultStore(this)
        server = VaultServer(this, store)
        web = WebView(this)
        setContentView(web)

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(true)
            builtInZoomControls = false
            loadWithOverviewMode = true
            useWideViewPort = true
        }

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (request.url.host == HOST) server.handle(request) else null

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == HOST) {
                    val path = (url.path ?: "").trimStart('/')
                    if (path.lowercase().endsWith(".pdf")) { openPdf(path); return true }
                    return false
                }
                // links out of the app (such as a vault page) open in the phone's browser
                try { startActivity(Intent(Intent.ACTION_VIEW, url)) } catch (e: ActivityNotFoundException) { toast("No app can open this link.") }
                return true
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false)
                } else {
                    geoPending = origin to callback
                    askLocation.launch(Manifest.permission.ACCESS_FINE_LOCATION)
                }
            }
        }

        web.addJavascriptInterface(Bridge(), "FMVAndroid")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else loadStart()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    private fun loadStart() {
        val ready = store.root != null && store.exists("_ui/data.js")
        val state = when {
            store.root == null -> "none"
            !ready -> "missing"
            else -> ""
        }
        if (ready) web.loadUrl(ORIGIN + "index.html")
        else web.loadUrl(ORIGIN + "setup.html?state=$state&name=" + Uri.encode(store.label()))
    }

    private fun openPdf(path: String) {
        val uri = store.documentUri(path)
        if (uri == null || !store.exists(path)) { toast("This PDF is not in the vault folder."); return }
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
        try { startActivity(intent) } catch (e: ActivityNotFoundException) { toast("Install a PDF viewer to open manuals.") }
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_LONG).show()

    /** Called from the page as window.FMVAndroid */
    inner class Bridge {
        @JavascriptInterface fun pickFolder() = runOnUiThread { pickFolder.launch(store.root) }
        @JavascriptInterface fun folderName(): String = store.label()
        @JavascriptInterface fun version(): String = packageManager.getPackageInfo(packageName, 0).versionName ?: ""
    }
}
