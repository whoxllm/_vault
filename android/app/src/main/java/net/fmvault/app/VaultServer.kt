package net.fmvault.app

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException
import java.io.InputStream
import android.os.ParcelFileDescriptor

/**
 * Answers every request for the app's own address.
 * The interface comes from the APK (assets/www); everything else (catalogue, manuals, map data)
 * from the vault folder, with HTTP Range support because the map reads its tile archives in pieces.
 */
class VaultServer(private val context: Context, private val store: VaultStore) {

    fun handle(request: WebResourceRequest): WebResourceResponse {
        val method = request.method.uppercase()
        if (method != "GET" && method != "HEAD") return text(405, "Not available in the app")
        val path = (request.url.path ?: "/").trimStart('/').ifEmpty { "index.html" }
        if (path.contains("..")) return text(400, "Bad path")
        // the desktop server's save and download features are not part of the app
        if (path.startsWith("api/")) return text(404, "{\"error\":\"not in the app\"}", "application/json")

        asset("www/$path")?.let { return it }

        val pfd = store.open(path) ?: return text(404, "Not found: $path")
        val size = store.size(path, pfd)
        val range = request.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value
        return fileResponse(pfd, size, mimeOf(path), range)
    }

    private fun asset(name: String): WebResourceResponse? = try {
        val input = context.assets.open(name)
        WebResourceResponse(mimeOf(name), charsetOf(name), 200, "OK",
            mapOf("Cache-Control" to "no-cache", "Access-Control-Allow-Origin" to "*"), input)
    } catch (e: FileNotFoundException) { null } catch (e: java.io.IOException) { null }

    private fun fileResponse(pfd: ParcelFileDescriptor, size: Long, mime: String, range: String?): WebResourceResponse {
        val stream = ParcelFileDescriptor.AutoCloseInputStream(pfd)
        val headers = mutableMapOf("Accept-Ranges" to "bytes", "Cache-Control" to "no-cache", "Access-Control-Allow-Origin" to "*")
        val m = range?.let { Regex("""bytes=(\d*)-(\d*)""").find(it.trim()) }
        if (m == null || size < 0) {
            if (size >= 0) headers["Content-Length"] = size.toString()
            return WebResourceResponse(mime, charsetOf(mime), 200, "OK", headers, stream)
        }
        val (a, b) = m.destructured
        var start: Long; var end: Long
        if (a.isEmpty()) { start = maxOf(0, size - (b.toLongOrNull() ?: 0)); end = size - 1 }
        else { start = a.toLong(); end = if (b.isEmpty()) size - 1 else minOf(b.toLong(), size - 1) }
        if (start >= size || start > end) {
            stream.close()
            headers["Content-Range"] = "bytes */$size"
            return WebResourceResponse(mime, null, 416, "Range Not Satisfiable", headers, ByteArrayInputStream(ByteArray(0)))
        }
        // seek; a source that cannot seek (rare) is read forward instead
        try { stream.channel.position(start) } catch (e: Exception) {
            var left = start
            while (left > 0) { val n = stream.skip(left); if (n <= 0) break; left -= n }
        }
        val length = end - start + 1
        headers["Content-Range"] = "bytes $start-$end/$size"
        headers["Content-Length"] = length.toString()
        return WebResourceResponse(mime, null, 206, "Partial Content", headers, Bounded(stream, length))
    }

    private fun text(code: Int, body: String, mime: String = "text/plain"): WebResourceResponse =
        WebResourceResponse(mime, "utf-8", code, if (code == 404) "Not Found" else "Error",
            mapOf("Cache-Control" to "no-cache"), ByteArrayInputStream(body.toByteArray()))

    private fun mimeOf(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "pbf" -> "application/x-protobuf"
        "pmtiles" -> "application/octet-stream"
        "pdf" -> "application/pdf"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "svg" -> "image/svg+xml"
        "woff" -> "font/woff"
        "woff2" -> "font/woff2"
        "ttf" -> "font/ttf"
        "txt", "md" -> "text/plain"
        "csv" -> "text/csv"
        else -> "application/octet-stream"
    }

    private fun charsetOf(nameOrMime: String): String? =
        if (nameOrMime.startsWith("text/") || nameOrMime.endsWith(".html") || nameOrMime.endsWith(".js") || nameOrMime.endsWith(".mjs") ||
            nameOrMime.endsWith(".css") || nameOrMime.endsWith(".json") || nameOrMime == "application/json") "utf-8" else null

    /** Reads at most [left] bytes, then reports the end. */
    private class Bounded(private val inner: InputStream, private var left: Long) : InputStream() {
        override fun read(): Int {
            if (left <= 0) return -1
            val v = inner.read(); if (v >= 0) left--; return v
        }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (left <= 0) return -1
            val n = inner.read(b, off, minOf(len.toLong(), left).toInt())
            if (n > 0) left -= n
            return n
        }
        override fun available(): Int = minOf(inner.available().toLong(), left).toInt()
        override fun close() = inner.close()
    }
}
