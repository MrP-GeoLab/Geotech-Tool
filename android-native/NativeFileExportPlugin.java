package com.magex.readings;

import android.app.DownloadManager;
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

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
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
    public void downloadApk(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String rawName = call.getString("filename", "GeotechTool-update.apk");
        Context context = getContext();

        if (context == null || rawUrl == null || rawUrl.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", "Missing APK download URL or Android context");
            call.resolve(ret);
            return;
        }

        String url = rawUrl.trim();
        String filename = sanitizeFilename(rawName);
        if (!filename.toLowerCase().endsWith(".apk")) {
            filename = filename + ".apk";
        }

        try {
            DownloadManager dm = (DownloadManager) context.getSystemService(
                Context.DOWNLOAD_SERVICE
            );
            if (dm == null) {
                throw new IllegalStateException("Android DownloadManager service unavailable");
            }

            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setTitle(filename);
            request.setDescription("Downloading Geotechnical Installation Tool update...");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(
                DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
            );
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(true);
            request.setDestinationInExternalPublicDir(
                Environment.DIRECTORY_DOWNLOADS,
                filename
            );

            long downloadId = dm.enqueue(request);
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("downloadId", downloadId);
            ret.put("filename", filename);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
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

    private static final Set<String> ALLOWED_SUPPLIER_HOSTS = new HashSet<>(
        Arrays.asList(
            "www.findchips.com",
            "findchips.com",
            "www.rapidonline.com",
            "rapidonline.com",
            "api.frankfurter.dev"
        )
    );

    private static final int MAX_SUPPLIER_RESPONSE_BYTES = 2_500_000;

    private boolean isAllowedSupplierUrl(URL parsed) {
        if (parsed == null) return false;
        String protocol = parsed.getProtocol();
        String host = parsed.getHost();
        if (protocol == null || host == null) return false;
        return "https".equalsIgnoreCase(protocol)
            && ALLOWED_SUPPLIER_HOSTS.contains(host.toLowerCase(Locale.US));
    }

    @PluginMethod
    public void fetchSupplierUrl(PluginCall call) {
        final String rawUrl = call.getString("url", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("status", 0);
            ret.put("url", "");
            ret.put("text", "");
            ret.put("error", "Missing URL");
            call.resolve(ret);
            return;
        }

        final String trimmedUrl = rawUrl.trim();
        ioExecutor.execute(() -> {
            JSObject ret = new JSObject();
            HttpURLConnection conn = null;
            try {
                URL currentUrl = new URL(trimmedUrl);
                if (!isAllowedSupplierUrl(currentUrl)) {
                    ret.put("ok", false);
                    ret.put("status", 403);
                    ret.put("url", trimmedUrl);
                    ret.put("text", "");
                    ret.put("error", "Host not permitted");
                    call.resolve(ret);
                    return;
                }

                int redirects = 0;
                int status = 0;
                while (redirects < 5) {
                    conn = (HttpURLConnection) currentUrl.openConnection();
                    conn.setRequestMethod("GET");
                    conn.setConnectTimeout(6500);
                    conn.setReadTimeout(7000);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestProperty(
                        "User-Agent",
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                    );
                    conn.setRequestProperty("Accept-Language", "en-GB,en;q=0.9");

                    status = conn.getResponseCode();
                    if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            break;
                        }
                        URL nextUrl = new URL(currentUrl, location.trim());
                        if (!isAllowedSupplierUrl(nextUrl)) {
                            ret.put("ok", false);
                            ret.put("status", 403);
                            ret.put("url", nextUrl.toString());
                            ret.put("text", "");
                            ret.put("error", "Redirect host not permitted");
                            call.resolve(ret);
                            return;
                        }
                        currentUrl = nextUrl;
                        redirects++;
                        continue;
                    }
                    break;
                }

                if (conn == null) {
                    ret.put("ok", false);
                    ret.put("status", status);
                    ret.put("url", currentUrl.toString());
                    ret.put("text", "");
                    ret.put("error", "Too many redirects");
                    call.resolve(ret);
                    return;
                }

                InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                if (stream != null) {
                    try (InputStream in = stream) {
                        byte[] buf = new byte[8192];
                        int total = 0;
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            int remaining = MAX_SUPPLIER_RESPONSE_BYTES - total;
                            if (remaining <= 0) break;
                            int toWrite = Math.min(n, remaining);
                            baos.write(buf, 0, toWrite);
                            total += toWrite;
                        }
                    }
                }

                String body = new String(baos.toByteArray(), StandardCharsets.UTF_8);
                ret.put("ok", status >= 200 && status < 300);
                ret.put("status", status);
                ret.put("url", currentUrl.toString());
                ret.put("text", body);
            } catch (Exception e) {
                ret.put("ok", false);
                ret.put("status", 0);
                ret.put("url", trimmedUrl);
                ret.put("text", "");
                ret.put("error", e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
            call.resolve(ret);
        });
    }

    @Override
    protected void handleOnDestroy() {
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
