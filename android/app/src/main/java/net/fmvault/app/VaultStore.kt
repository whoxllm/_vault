package net.fmvault.app

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract

/** The vault folder the user picked (phone storage, SD card or USB drive), read through the Storage Access Framework. */
class VaultStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("vault", Context.MODE_PRIVATE)

    var root: Uri?
        get() = prefs.getString("root", null)?.let(Uri::parse)
        set(value) { prefs.edit().putString("root", value?.toString()).apply() }

    /** A readable name for the folder, such as "FMV" or "USB drive / FMV". */
    fun label(): String {
        val r = root ?: return ""
        val id = runCatching { DocumentsContract.getTreeDocumentId(r) }.getOrNull() ?: return ""
        val volume = id.substringBefore(':')
        val path = id.substringAfter(':', "")
        val where = when {
            volume.equals("primary", ignoreCase = true) -> "Phone storage"
            else -> "SD card or USB drive"
        }
        return if (path.isEmpty()) where else "$where / $path"
    }

    /** Builds the document address of a file inside the vault folder without listing folders (fast for 5,000+ manuals). */
    fun documentUri(relative: String): Uri? {
        val r = root ?: return null
        val treeId = runCatching { DocumentsContract.getTreeDocumentId(r) }.getOrNull() ?: return null
        val clean = relative.trimStart('/')
        val childId = if (treeId.endsWith(":")) treeId + clean else "$treeId/$clean"
        return DocumentsContract.buildDocumentUriUsingTree(r, childId)
    }

    fun open(relative: String): ParcelFileDescriptor? {
        val uri = documentUri(relative) ?: return null
        return try { context.contentResolver.openFileDescriptor(uri, "r") } catch (e: Exception) { null }
    }

    fun exists(relative: String): Boolean = open(relative)?.use { true } ?: false

    fun size(relative: String, pfd: ParcelFileDescriptor): Long {
        if (pfd.statSize >= 0) return pfd.statSize
        val uri = documentUri(relative) ?: return -1
        return try {
            context.contentResolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getLong(0) else -1
            } ?: -1
        } catch (e: Exception) { -1 }
    }
}
