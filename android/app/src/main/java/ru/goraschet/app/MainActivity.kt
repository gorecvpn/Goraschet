package ru.goraschet.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.view.View
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max

class MainActivity : AppCompatActivity() {

    companion object {
        private const val BASE_URL = "https://goraschet.ru"
        private const val HOME_URL = "https://goraschet.ru/"
        private const val DASHBOARD_URL = "https://goraschet.ru/dashboard"
        private const val SESSION_COOKIE_NAME = "rs_session"
        private val ALLOWED_HOSTS = setOf("goraschet.ru", "www.goraschet.ru")
    }

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var splashOverlay: LinearLayout
    private lateinit var errorOverlay: LinearLayout
    private lateinit var retryButton: Button

    private var wasAuthenticated = false
    private var pendingClearHistory = false
    private var splashHidden = false
    private var lastFailedUrl: String? = null
    private var cameraPermissionAsked = false

    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingFileChooserParams: WebChromeClient.FileChooserParams? = null
    private var cameraPhotoUri: Uri? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = pendingFileCallback
        pendingFileCallback = null
        pendingFileChooserParams = null

        if (callback == null) return@registerForActivityResult

        val uris: Array<Uri>? = if (result.resultCode == Activity.RESULT_OK) {
            val data = result.data
            when {
                data?.clipData != null -> {
                    val clip = data.clipData!!
                    Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                }
                data?.data != null -> arrayOf(data.data!!)
                cameraPhotoUri != null -> arrayOf(cameraPhotoUri!!)
                else -> null
            }
        } else {
            null
        }

        cameraPhotoUri = null
        callback.onReceiveValue(uris)
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        openFileChooser(includeCamera = granted)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.parseColor("#148F47")),
            navigationBarStyle = SystemBarStyle.light(Color.WHITE, Color.parseColor("#111827"))
        )
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val rootContainer = findViewById<View>(R.id.rootContainer)
        val statusBarSpacer = findViewById<View>(R.id.statusBarSpacer)
        val contentContainer = findViewById<View>(R.id.contentContainer)
        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)
        splashOverlay = findViewById(R.id.splashOverlay)
        errorOverlay = findViewById(R.id.errorOverlay)
        retryButton = findViewById(R.id.retryButton)

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { _, insets ->
            val sysBars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())

            val lp = statusBarSpacer.layoutParams
            if (lp.height != sysBars.top) {
                lp.height = sysBars.top
                statusBarSpacer.layoutParams = lp
            }

            contentContainer.setPadding(
                sysBars.left,
                0,
                sysBars.right,
                max(sysBars.bottom, ime.bottom)
            )
            WindowInsetsCompat.CONSUMED
        }

        setupCookies()
        setupWebView()
        setupBackNavigation()

        retryButton.setOnClickListener {
            hideErrorOverlay()
            val target = lastFailedUrl ?: if (hasSessionCookie()) DASHBOARD_URL else HOME_URL
            webView.loadUrl(target)
        }

        val loggedIn = hasSessionCookie()
        wasAuthenticated = loggedIn
        val startUrl = if (loggedIn) DASHBOARD_URL else HOME_URL
        webView.loadUrl(startUrl)
    }

    private fun setupCookies() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)
    }

    private fun hasSessionCookie(): Boolean {
        val cookies = CookieManager.getInstance().getCookie(BASE_URL) ?: return false
        return cookies.split(";").any { part ->
            val trimmed = part.trim()
            trimmed.startsWith("$SESSION_COOKIE_NAME=") &&
                trimmed.substringAfter("$SESSION_COOKIE_NAME=").isNotBlank()
        }
    }

    private fun handleAuthStateChange(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (host !in ALLOWED_HOSTS) return false

        val hasSession = hasSessionCookie()
        if (hasSession) {
            if (!wasAuthenticated) {
                wasAuthenticated = true
                CookieManager.getInstance().flush()
            }
            return false
        }

        if (wasAuthenticated) {
            val path = uri.path ?: ""
            if (path == "/login" || path.startsWith("/login/")) {
                wasAuthenticated = false
                pendingClearHistory = true
                CookieManager.getInstance().flush()
                webView.stopLoading()
                webView.loadUrl(HOME_URL)
                return true
            }
        }
        return false
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            loadWithOverviewMode = true
            useWideViewPort = true
            builtInZoomControls = false
            displayZoomControls = false

            val defaultUa = userAgentString ?: ""
            userAgentString = defaultUa.replace("; wv", "") + " GoraSchetApp/1.0"
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: ""

                if (scheme != "http" && scheme != "https") {
                    openExternalUri(uri)
                    return true
                }

                val host = uri.host?.lowercase(Locale.ROOT) ?: ""
                if (host !in ALLOWED_HOSTS) {
                    openExternalUri(uri)
                    return true
                }

                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (handleAuthStateChange(url)) return
                hideErrorOverlay()
                progressBar.visibility = View.VISIBLE
            }

            override fun doUpdateVisitedHistory(
                view: WebView?,
                url: String?,
                isReload: Boolean
            ) {
                super.doUpdateVisitedHistory(view, url, isReload)
                handleAuthStateChange(url)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                progressBar.visibility = View.GONE
                hideSplash()

                if (handleAuthStateChange(url)) return

                if (pendingClearHistory && url != null) {
                    val path = runCatching { Uri.parse(url).path }.getOrNull()
                    if (path == "/" || path.isNullOrEmpty()) {
                        webView.clearHistory()
                        pendingClearHistory = false
                    }
                }
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame != true) return
                val errorCode = error?.errorCode ?: return
                if (errorCode == ERROR_UNKNOWN) return

                lastFailedUrl = request.url?.toString()
                hideSplash()
                progressBar.visibility = View.GONE
                showErrorOverlay()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                if (newProgress >= 100) {
                    progressBar.visibility = View.GONE
                } else {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = filePathCallback
                pendingFileChooserParams = fileChooserParams

                val acceptsImages = doesAcceptImages(fileChooserParams)
                val hasCameraPerm = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED

                if (acceptsImages && !hasCameraPerm && !cameraPermissionAsked) {
                    cameraPermissionAsked = true
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                } else {
                    openFileChooser(includeCamera = acceptsImages && hasCameraPerm)
                }
                return true
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            handleDownload(url, userAgent, contentDisposition, mimetype)
        }
    }

    private fun doesAcceptImages(params: WebChromeClient.FileChooserParams?): Boolean {
        val types = params?.acceptTypes?.filter { it.isNotBlank() } ?: emptyList()
        if (types.isEmpty()) return true
        return types.any { t ->
            t == "*/*" || t.startsWith("image/") || t.contains("jpg", true) ||
                t.contains("jpeg", true) || t.contains("png", true) || t.contains("webp", true)
        }
    }

    private fun openFileChooser(includeCamera: Boolean) {
        val params = pendingFileChooserParams
        val acceptTypes = params?.acceptTypes?.filter { it.isNotBlank() } ?: emptyList()
        val allowMultiple = params?.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE

        val mimeType = when {
            acceptTypes.size == 1 && acceptTypes[0].contains("/") -> acceptTypes[0]
            acceptTypes.isNotEmpty() && acceptTypes.all { it.startsWith("image/") } -> "image/*"
            else -> "*/*"
        }

        val galleryIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType
            if (acceptTypes.size > 1) {
                putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
            }
            if (allowMultiple) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }

        val initialIntents = mutableListOf<Intent>()
        cameraPhotoUri = null

        if (includeCamera) {
            createCameraIntent()?.let { initialIntents.add(it) }
        }

        val chooser = Intent.createChooser(galleryIntent, "Выберите файл").apply {
            if (initialIntents.isNotEmpty()) {
                putExtra(Intent.EXTRA_INITIAL_INTENTS, initialIntents.toTypedArray())
            }
        }

        try {
            fileChooserLauncher.launch(chooser)
        } catch (_: ActivityNotFoundException) {
            pendingFileCallback?.onReceiveValue(null)
            pendingFileCallback = null
            cameraPhotoUri = null
            Toast.makeText(this, "Не удалось открыть выбор файла", Toast.LENGTH_SHORT).show()
        }
    }

    private fun createCameraIntent(): Intent? {
        return try {
            val cameraDir = File(cacheDir, "camera").apply { mkdirs() }
            val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
            val photoFile = File(cameraDir, "IMG_${stamp}.jpg")
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", photoFile)
            cameraPhotoUri = uri
            Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } catch (_: Exception) {
            cameraPhotoUri = null
            null
        }
    }

    private fun handleDownload(
        url: String,
        userAgent: String,
        contentDisposition: String?,
        mimetype: String?
    ) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            Toast.makeText(this, "Неподдерживаемый тип загрузки", Toast.LENGTH_SHORT).show()
            return
        }

        try {
            val fileName = URLUtil.guessFileName(url, contentDisposition, mimetype)
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                CookieManager.getInstance().getCookie(url)?.let { addRequestHeader("Cookie", it) }
                addRequestHeader("User-Agent", userAgent)
                if (!mimetype.isNullOrBlank()) setMimeType(mimetype)
                setTitle(fileName)
                setDescription("ГораСчёт")
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
            }

            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.enqueue(request)
            Toast.makeText(this, "Скачивание: $fileName", Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            Toast.makeText(this, "Ошибка при скачивании файла", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openExternalUri(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "Нет приложения для открытия ссылки", Toast.LENGTH_SHORT).show()
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (errorOverlay.visibility == View.VISIBLE) {
                    finish()
                } else if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    private fun hideSplash() {
        if (splashHidden) return
        splashHidden = true
        splashOverlay.animate()
            .alpha(0f)
            .setDuration(200)
            .withEndAction { splashOverlay.visibility = View.GONE }
            .start()
    }

    private fun showErrorOverlay() {
        errorOverlay.visibility = View.VISIBLE
    }

    private fun hideErrorOverlay() {
        errorOverlay.visibility = View.GONE
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onStop() {
        super.onStop()
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        webView.destroy()
        super.onDestroy()
    }
}
