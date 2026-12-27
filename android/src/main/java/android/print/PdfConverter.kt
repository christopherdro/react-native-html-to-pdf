package android.print

import android.annotation.TargetApi
import android.content.Context
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Base64
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import java.io.File
import org.json.JSONObject

/**
 * Converts one HTML document to a PDF file and settles [promise] exactly once.
 *
 * Lives in the android.print package because the constructors of the print
 * callbacks are package-private. Must only be used on the main thread.
 */
class PdfConverter(
    private val context: Context,
    private val html: String,
    private val file: File,
    private val printAttributes: PrintAttributes,
    private val pageStyle: String?,
    private val shouldEncode: Boolean,
    private val baseURL: String?,
    private val promise: Promise
) {

    companion object {
        private const val TAG = "HtmlToPdf"
        private const val CONVERSION_TIMEOUT_MS = 30000L
    }

    private val timeoutHandler = Handler(Looper.getMainLooper())
    private var webView: WebView? = null
    private var isPrinting = false
    private var isFinished = false
    private var onFinished: (() -> Unit)? = null

    /** Starts the conversion. [onFinished] runs once, after the promise settles. */
    fun start(onFinished: () -> Unit) {
        this.onFinished = onFinished
        timeoutHandler.postDelayed(
            { fail("PDF_CONVERSION_TIMEOUT", "PDF conversion timed out") },
            CONVERSION_TIMEOUT_MS
        )

        try {
            webView = WebView(context).apply {
                webViewClient = createWebViewClient()
                settings.apply {
                    textZoom = 100
                    defaultTextEncodingName = "utf-8"
                    allowFileAccess = true
                    javaScriptEnabled = true
                }
                loadDataWithBaseURL(baseURL, html, "text/HTML", "utf-8", null)
            }
        } catch (e: Exception) {
            fail("PDF_WEBVIEW_SETUP_ERROR", "Failed to setup WebView for PDF conversion: ${e.message}", e)
        }
    }

    private fun createWebViewClient() = object : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String?) {
            // Can be called again for redirects, or after an error was reported.
            if (isPrinting || isFinished) return
            isPrinting = true

            if (pageStyle == null) {
                print(view)
            } else {
                view.evaluateJavascript(pageStyleScript(pageStyle)) { print(view) }
            }
        }

        override fun onReceivedError(view: WebView?, errorCode: Int, description: String?, failingUrl: String?) {
            fail("WEBVIEW_ERROR", "WebView error: $description")
        }

        // Returning true keeps Android from killing the whole app.
        @TargetApi(Build.VERSION_CODES.O)
        override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
            fail("WEBVIEW_ERROR", "WebView render process terminated")
            return true
        }
    }

    // PrintAttributes margins make the WebView hang without ever finishing the
    // write, so set them in CSS. Going first lets the document's own @page win.
    private fun pageStyleScript(css: String) = """
        (function () {
          var style = document.createElement('style');
          style.textContent = ${JSONObject.quote(css)};
          document.head.insertBefore(style, document.head.firstChild);
        })();
    """.trimIndent()

    private fun print(view: WebView) {
        if (isFinished) return

        try {
            layout(view.createPrintDocumentAdapter())
        } catch (e: Exception) {
            fail("PDF_PAGE_LOAD_ERROR", "Error processing loaded page: ${e.message}", e)
        }
    }

    private fun layout(adapter: PrintDocumentAdapter) {
        adapter.onLayout(null, printAttributes, null, object : PrintDocumentAdapter.LayoutResultCallback() {
            override fun onLayoutFinished(info: PrintDocumentInfo?, changed: Boolean) {
                if (isFinished) return
                write(adapter)
            }

            override fun onLayoutFailed(error: CharSequence?) {
                fail("PDF_LAYOUT_FAILED", error?.toString() ?: "Layout failed")
            }
        }, null)
    }

    private fun write(adapter: PrintDocumentAdapter) {
        val descriptor = ParcelFileDescriptor.open(
            file,
            ParcelFileDescriptor.MODE_CREATE or
                ParcelFileDescriptor.MODE_TRUNCATE or
                ParcelFileDescriptor.MODE_READ_WRITE
        )

        // The WebView writes in the background and leaves the descriptor open. Only
        // close it from these callbacks: closing it earlier, such as on timeout,
        // could let a late write land in an unrelated file that reuses the number.
        adapter.onWrite(arrayOf(PageRange.ALL_PAGES), descriptor, null, object : PrintDocumentAdapter.WriteResultCallback() {
            override fun onWriteFinished(pages: Array<PageRange>?) {
                descriptor.close()
                succeed()
            }

            override fun onWriteFailed(error: CharSequence?) {
                descriptor.close()
                fail("PDF_WRITE_FAILED", error?.toString() ?: "Please retry, Error occurred generating the pdf")
            }

            override fun onWriteCancelled() {
                descriptor.close()
                fail("PDF_WRITE_CANCELLED", "PDF generation was cancelled")
            }
        })
    }

    private fun succeed() {
        if (isFinished) return

        try {
            val result = Arguments.createMap().apply {
                putString("filePath", file.absolutePath)
                putString("numberOfPages", countPages().toString())
                putString("base64", if (shouldEncode) Base64.encodeToString(file.readBytes(), Base64.NO_WRAP) else "")
            }
            finish { promise.resolve(result) }
        } catch (e: Exception) {
            fail("PDF_WRITE_ERROR", e.message ?: "Error finishing PDF write", e)
        }
    }

    private fun countPages(): Int =
        ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
            PdfRenderer(descriptor).use { it.pageCount }
        }

    private fun fail(code: String, message: String, cause: Throwable? = null) {
        if (isFinished) return
        Log.e(TAG, message, cause)
        finish { promise.reject(code, message, cause) }
    }

    private fun finish(settle: () -> Unit) {
        isFinished = true
        timeoutHandler.removeCallbacksAndMessages(null)
        webView?.apply {
            stopLoading()
            destroy()
        }
        webView = null
        settle()
        onFinished?.invoke()
    }
}
