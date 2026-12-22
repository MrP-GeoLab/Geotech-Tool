package com.magex.readings;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeFileExport")
public class NativeFileExportPlugin extends Plugin {

    private static final String APP_FOLDER = "Geotechnical Installation Tool";
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private String sanitizeFilename(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "export.bin";
        }
        String cleaned = raw.trim().replaceAll("[\\\\/:*?\"<>|]+", "_");
        while (cleaned.startsWith(".")) {
            cleaned = cleaned.substring(1);
        }
        return cleaned.isEmpty() ? "export.bin" : cleaned;
    }

    private String sanitizeMimeType(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "application/octet-stream";
        }
        String base = raw.split(";")[0].trim();
        return base.isEmpty() ? "application/octet-stream" : base;
    }

    private Uri saveBytesToDownloads(Context context, String filename, String mimeType, byte[] bytes)
        throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = context.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            values.put(
                MediaStore.MediaColumns.RELATIVE_PATH,
                Environment.DIRECTORY_DOWNLOADS + "/" + APP_FOLDER
            );
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (itemUri == null) {
                // Retry once with generic MIME type in case device MediaStore rejects a specific MIME
                values.put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream");
                itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            }
            if (itemUri == null) {
                throw new IllegalStateException("MediaStore.Downloads insert returned null");
            }

            try (OutputStream out = resolver.openOutputStream(itemUri)) {
                if (out == null) {
                    throw new IllegalStateException("Could not open MediaStore output stream");
                }
                out.write(bytes);
                out.flush();
            } catch (Exception writeErr) {
                try {
                    resolver.delete(itemUri, null, null);
                } catch (Exception ignored) {
                    // Ignore cleanup failure
                }
                throw writeErr;
            }

            ContentValues doneValues = new ContentValues();
            doneValues.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(itemUri, doneValues, null, null);
            return itemUri;
        }

        File downloadsDir = Environment.getExternalStoragePublicDirectory(
            Environment.DIRECTORY_DOWNLOADS
        );
        File appDir = new File(downloadsDir, APP_FOLDER);
        if (!appDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            appDir.mkdirs();
        }
        File outFile = new File(appDir, filename);
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(bytes);
            fos.flush();
        }
        return Uri.fromFile(outFile);
    }

    private Uri writeCacheFileForShare(Context context, String filename, byte[] bytes)
        throws Exception {
        File exportDir = new File(context.getCacheDir(), "exports");
        if (!exportDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            exportDir.mkdirs();
        }
        File outFile = new File(exportDir, filename);
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(bytes);
            fos.flush();
        }
        return FileProvider.getUriForFile(
            context,
            context.getPackageName() + ".fileprovider",
            outFile
        );
    }

    private void launchShareChooserOnMain(
        Context context,
        Uri contentUri,
        String filename,
        String mimeType,
        String title
    ) {
        mainHandler.post(() -> {
            try {
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType(mimeType);
                sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, filename);
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                Intent chooser = Intent.createChooser(sendIntent, title);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);
            } catch (Exception ignored) {
                // Ignore if chooser cannot be opened; file is still saved to Downloads
            }
        });
    }

    /**
     * Atomic single-transfer export: decodes base64 once on a background thread (safe for
     * large JSON backups & photo-heavy PDFs/Word docs), saves to public Downloads, and opens
     * the Android Share / Open With sheet via FileProvider.
     */
    @PluginMethod
    public void saveAndShareFile(PluginCall call) {
        final String filename = sanitizeFilename(call.getString("filename", "export.bin"));
        final String mimeType = sanitizeMimeType(
            call.getString("mimeType", "application/octet-stream")
        );
        final String base64 = call.getString("base64", "");
        final String title = call.getString("title", "Save or Share " + filename);
        final boolean openShare = Boolean.TRUE.equals(call.getBoolean("openShare", true));

        final Context context = getContext();
        if (context == null || base64 == null || base64.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("shared", false);
            ret.put("error", "Missing file payload or Android context");
            call.resolve(ret);
            return;
        }

        ioExecutor.execute(() -> {
            JSObject ret = new JSObject();
            boolean saved = false;
            boolean shared = false;
            String firstError = null;

            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);

                try {
                    Uri dlUri = saveBytesToDownloads(context, filename, mimeType, bytes);
                    saved = true;
                    ret.put("uri", dlUri.toString());
                    ret.put("location", "Downloads/" + APP_FOLDER);
                } catch (Exception dlErr) {
                    firstError = dlErr.getMessage();
                }

                if (openShare) {
                    try {
                        Uri shareUri = writeCacheFileForShare(context, filename, bytes);
                        launchShareChooserOnMain(context, shareUri, filename, mimeType, title);
                        shared = true;
                        ret.put("shareUri", shareUri.toString());
                    } catch (Exception shareErr) {
                        if (firstError == null) {
                            firstError = shareErr.getMessage();
                        }
                    }
                }
            } catch (Exception decodeErr) {
                firstError = decodeErr.getMessage();
            }

            ret.put("saved", saved);
            ret.put("shared", shared);
            if (firstError != null) {
                ret.put("error", firstError);
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        final String filename = sanitizeFilename(call.getString("filename", "export.bin"));
        final String mimeType = sanitizeMimeType(
            call.getString("mimeType", "application/octet-stream")
        );
        final String base64 = call.getString("base64", "");
        final Context context = getContext();

        if (context == null || base64 == null || base64.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("error", "Empty file payload or Android context unavailable");
            call.resolve(ret);
            return;
        }

        ioExecutor.execute(() -> {
            JSObject ret = new JSObject();
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                Uri itemUri = saveBytesToDownloads(context, filename, mimeType, bytes);
                ret.put("saved", true);
                ret.put("uri", itemUri.toString());
                ret.put("location", "Downloads/" + APP_FOLDER);
            } catch (Exception e) {
                ret.put("saved", false);
                ret.put("error", e.getMessage());
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        final String filename = sanitizeFilename(call.getString("filename", "export.bin"));
        final String mimeType = sanitizeMimeType(
            call.getString("mimeType", "application/octet-stream")
        );
        final String base64 = call.getString("base64", "");
        final String title = call.getString("title", "Save or Share " + filename);
        final Context context = getContext();

        if (context == null || base64 == null || base64.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("shared", false);
            ret.put("error", "Missing file payload or Android context");
            call.resolve(ret);
            return;
        }

        ioExecutor.execute(() -> {
            JSObject ret = new JSObject();
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                Uri contentUri = writeCacheFileForShare(context, filename, bytes);
                launchShareChooserOnMain(context, contentUri, filename, mimeType, title);
                ret.put("shared", true);
                ret.put("uri", contentUri.toString());
            } catch (Exception e) {
                ret.put("shared", false);
                ret.put("error", e.getMessage());
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url", "");
        Context context = getContext();
        if (context == null || url == null || url.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            call.resolve(ret);
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @Override
    protected void handleOnDestroy() {
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
