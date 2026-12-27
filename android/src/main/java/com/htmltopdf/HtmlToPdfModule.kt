package com.htmltopdf

import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.print.PdfConverter
import android.print.PrintAttributes
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.module.annotations.ReactModule
import java.io.File
import java.io.IOException
import java.util.UUID

@ReactModule(name = HtmlToPdfModule.NAME)
class HtmlToPdfModule(private val reactContext: ReactApplicationContext) :
    NativeHtmlToPdfSpec(reactContext) {

    companion object {
        const val NAME = "HtmlToPdf"
        private const val TAG = "HtmlToPdf"

        // Constants from original Java code
        private const val HTML = "html"
        private const val FILE_NAME = "fileName"
        private const val DIRECTORY = "directory"
        private const val BASE_64 = "base64"
        private const val BASE_URL = "baseURL"
        private const val HEIGHT = "height"
        private const val WIDTH = "width"
        private const val PADDING = "padding"
        private const val PADDING_TOP = "paddingTop"
        private const val PADDING_BOTTOM = "paddingBottom"
        private const val PADDING_LEFT = "paddingLeft"
        private const val PADDING_RIGHT = "paddingRight"
        private const val PDF_EXTENSION = ".pdf"
        private const val PDF_PREFIX = "PDF_"

        // US Letter, in points
        private const val DEFAULT_WIDTH = 612.0
        private const val DEFAULT_HEIGHT = 792.0
    }

    override fun getName(): String = NAME

    override fun convert(options: ReadableMap, promise: Promise) {
        Log.d(TAG, "convert called with options: $options")

        try {
            // Get HTML content
            val htmlString = if (options.hasKey(HTML)) {
                options.getString(HTML)
            } else {
                null
            }

            if (htmlString.isNullOrEmpty()) {
                Log.e(TAG, "Invalid htmlString parameter")
                promise.reject("INVALID_HTML", "RNHTMLtoPDF error: Invalid htmlString parameter.")
                return
            }

            // Get fileName
            val fileName = if (options.hasKey(FILE_NAME)) {
                val name = options.getString(FILE_NAME)
                if (name != null && !isFileNameValid(name)) {
                    Log.e(TAG, "Invalid fileName parameter: $name")
                    promise.reject("INVALID_FILENAME", "RNHTMLtoPDF error: Invalid fileName parameter.")
                    return
                }
                name ?: (PDF_PREFIX + UUID.randomUUID().toString())
            } else {
                PDF_PREFIX + UUID.randomUUID().toString()
            }

            // Determine destination file
            val destinationFile = if (options.hasKey(DIRECTORY)) {
                val directoryName = options.getString(DIRECTORY)
                val state = Environment.getExternalStorageState()
                val path = if (Environment.MEDIA_MOUNTED == state) {
                    File(reactContext.getExternalFilesDir(null), directoryName)
                } else {
                    File(reactContext.filesDir, directoryName)
                }

                if (!path.exists() && !path.mkdirs()) {
                    Log.e(TAG, "Could not create folder structure: ${path.absolutePath}")
                    promise.reject("FOLDER_ERROR", "RNHTMLtoPDF error: Could not create folder structure.")
                    return
                }
                File(path, fileName + PDF_EXTENSION)
            } else {
                getTempFile(fileName)
            }

            // Get other options
            val shouldEncode = options.hasKey(BASE_64) && options.getBoolean(BASE_64)
            val baseURL = if (options.hasKey(BASE_URL)) options.getString(BASE_URL) else null

            Log.d(TAG, "Converting HTML to PDF:")
            Log.d(TAG, "- File: ${destinationFile.absolutePath}")
            Log.d(TAG, "- Base64: $shouldEncode")
            Log.d(TAG, "- BaseURL: $baseURL")

            enqueue(
                PdfConverter(
                    context = reactContext,
                    html = htmlString,
                    file = destinationFile,
                    printAttributes = getPrintAttributes(options),
                    pageMargin = getPageMargin(options),
                    shouldEncode = shouldEncode,
                    baseURL = baseURL,
                    promise = promise
                )
            )

        } catch (e: Exception) {
            Log.e(TAG, "Error in convert method", e)
            promise.reject("PDF_GENERATION_ERROR", e.message, e)
        }
    }

    // Conversions run one at a time, in call order. Only touched on the main thread.
    private val mainHandler = Handler(Looper.getMainLooper())
    private val queue = ArrayDeque<PdfConverter>()

    private fun enqueue(converter: PdfConverter) {
        mainHandler.post {
            queue.addLast(converter)
            if (queue.size == 1) startNext()
        }
    }

    private fun startNext() {
        queue.firstOrNull()?.start {
            mainHandler.post {
                queue.removeFirst()
                startNext()
            }
        }
    }

    private fun getPrintAttributes(options: ReadableMap): PrintAttributes {
        val width = options.getDoubleOrNull(WIDTH) ?: DEFAULT_WIDTH
        val height = options.getDoubleOrNull(HEIGHT) ?: DEFAULT_HEIGHT

        return PrintAttributes.Builder()
            .setMediaSize(
                PrintAttributes.MediaSize("custom", "CUSTOM", pointsToMils(width), pointsToMils(height))
            )
            .setResolution(PrintAttributes.Resolution("RESOLUTION_ID", "RESOLUTION_ID", 600, 600))
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .build()
    }

    /** CSS margin for the padding options, or null when none are set. */
    private fun getPageMargin(options: ReadableMap): String? {
        val padding = options.getDoubleOrNull(PADDING)
        val sides = listOf(PADDING_TOP, PADDING_RIGHT, PADDING_BOTTOM, PADDING_LEFT)
            .map { padding ?: options.getDoubleOrNull(it) }

        if (sides.all { it == null }) return null
        return sides.joinToString(" ") { "${it ?: 0.0}pt" }
    }

    private fun pointsToMils(points: Double): Int = (points * 1000 / 72).toInt()

    private fun ReadableMap.getDoubleOrNull(key: String): Double? =
        if (hasKey(key) && !isNull(key)) getDouble(key) else null

    @Throws(IOException::class)
    private fun getTempFile(fileName: String): File {
        val outputDir = reactApplicationContext.cacheDir
        return File.createTempFile(fileName, PDF_EXTENSION, outputDir)
    }

    @Throws(Exception::class)
    private fun isFileNameValid(fileName: String): Boolean {
        return File(fileName).canonicalFile.name == fileName
    }
}
