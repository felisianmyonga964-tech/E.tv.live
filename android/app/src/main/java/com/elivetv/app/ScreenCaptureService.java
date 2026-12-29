package com.elivetv.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Foreground service hosting Android MediaProjection for E_ LIVE TV screen sharing.
 * Streams real compressed JPEG gameplay frames to /api/stream-frame on a background
 * thread so broadcasts keep running smoothly even while the user plays games in fullscreen
 * and without requiring external TURN servers.
 */
public class ScreenCaptureService extends Service {
    public static final String ACTION_START = "com.elivetv.app.ACTION_START_CAPTURE";
    public static final String ACTION_STOP = "com.elivetv.app.ACTION_STOP_CAPTURE";
    public static final String EXTRA_RESULT_CODE = "result_code";
    public static final String EXTRA_RESULT_DATA = "result_data";
    public static final String EXTRA_STREAM_ID = "stream_id";
    public static final String EXTRA_API_URL = "api_url";
    public static final String EXTRA_HOST_NAME = "host_name";
    public static final String EXTRA_GAME = "game";
    public static final String EXTRA_STREAM_TOKEN = "stream_token";
    public static final String EXTRA_HOST_UID = "host_uid";
    public static final String EXTRA_STREAM_TITLE = "stream_title";
    public static final String EXTRA_LOW_BANDWIDTH = "low_bandwidth";

    public static final String BROADCAST_STATUS = "com.elivetv.app.CAPTURE_STATUS";
    public static final String EXTRA_STATUS = "status";
    public static final String EXTRA_MESSAGE = "message";

    private static final String CHANNEL_ID = "e_live_tv_screen_capture";
    private static final int NOTIFICATION_ID = 4107;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private MediaProjection.Callback projectionCallback;
    private HandlerThread captureThread;
    private Handler captureHandler;
    private ExecutorService uploadExecutor;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicBoolean isUploading = new AtomicBoolean(false);
    private final AtomicBoolean isStreaming = new AtomicBoolean(false);
    private long lastFrameSentMs = 0L;
    private long lastErrorReportedMs = 0L;

    private String currentStreamId = "";
    private String currentApiBaseUrl = "";
    private String currentStreamToken = "";
    private String currentHostUid = "";
    private String currentHostName = "Android Streamer";
    private String currentTitle = "Live Gameplay";
    private String currentGame = "Game Screen";
    private boolean currentLowBandwidth = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        uploadExecutor = Executors.newSingleThreadExecutor();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            stopAndNotifyRemote();
            notifyStatus("stopped", "Screen sharing stopped.");
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_START.equals(intent.getAction())) {
            currentStreamId = safeString(intent.getStringExtra(EXTRA_STREAM_ID), "live_" + System.currentTimeMillis());
            currentApiBaseUrl = normalizeApiBase(intent.getStringExtra(EXTRA_API_URL));
            currentHostName = safeString(intent.getStringExtra(EXTRA_HOST_NAME), "Android Streamer");
            currentGame = safeString(intent.getStringExtra(EXTRA_GAME), "Game Screen");
            currentStreamToken = safeString(intent.getStringExtra(EXTRA_STREAM_TOKEN), "");
            currentHostUid = safeString(intent.getStringExtra(EXTRA_HOST_UID), "");
            currentTitle = safeString(intent.getStringExtra(EXTRA_STREAM_TITLE), currentGame + " Live Gameplay");
            currentLowBandwidth = intent.getBooleanExtra(EXTRA_LOW_BANDWIDTH, false);

            Notification notification = buildNotification(currentGame);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }

            if (currentApiBaseUrl.isEmpty()) {
                notifyStatus("error", "Weka Server URL (https://...) kwenye Server & Timu kwanza.");
                stopSelf();
                return START_NOT_STICKY;
            }

            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
            Intent resultData = getResultDataParcelable(intent);

            if (resultCode != Activity.RESULT_OK || resultData == null) {
                notifyStatus("error", "Screen capture permission was not granted.");
                stopSelf();
                return START_NOT_STICKY;
            }

            startProjection(resultCode, resultData);
        }

        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation")
    private Intent getResultDataParcelable(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class);
        }
        return intent.getParcelableExtra(EXTRA_RESULT_DATA);
    }

    private String normalizeApiBase(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        if (trimmed.startsWith("wss://")) {
            trimmed = "https://" + trimmed.substring(6);
        } else if (trimmed.startsWith("ws://")) {
            trimmed = "http://" + trimmed.substring(5);
        }
        if (trimmed.endsWith("/ws")) {
            trimmed = trimmed.substring(0, trimmed.length() - 3);
        }
        if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
            return "";
        }
        return trimmed;
    }

    private String safeString(String value, String fallback) {
        return (value != null && !value.trim().isEmpty()) ? value.trim() : fallback;
    }

    private void startProjection(int resultCode, Intent resultData) {
        try {
            releaseProjection();

            MediaProjectionManager manager =
                (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (manager == null) {
                notifyStatus("error", "MediaProjection service unavailable on this device.");
                stopSelf();
                return;
            }

            mediaProjection = manager.getMediaProjection(resultCode, resultData);
            if (mediaProjection == null) {
                notifyStatus("error", "Could not start screen projection session.");
                stopSelf();
                return;
            }

            // Required on Android 14+ before calling createVirtualDisplay
            projectionCallback = new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    mainHandler.post(() -> {
                        stopAndNotifyRemote();
                        notifyStatus("stopped", "Screen sharing ended.");
                        releaseProjection();
                        stopSelf();
                    });
                }
            };
            mediaProjection.registerCallback(projectionCallback, mainHandler);

            DisplayMetrics metrics = new DisplayMetrics();
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm != null && wm.getDefaultDisplay() != null) {
                wm.getDefaultDisplay().getRealMetrics(metrics);
            } else {
                metrics.widthPixels = 720;
                metrics.heightPixels = 405;
                metrics.densityDpi = DisplayMetrics.DENSITY_HIGH;
            }

            // Keep dimensions light for 3GB RAM phones & fast mobile data streaming
            int srcW = Math.max(1, metrics.widthPixels);
            int srcH = Math.max(1, metrics.heightPixels);
            int maxDim = currentLowBandwidth ? 560 : 720;
            float scale = Math.min(1f, (float) maxDim / Math.max(srcW, srcH));
            final int capW = Math.max(320, Math.round(srcW * scale) & ~1);
            final int capH = Math.max(240, Math.round(srcH * scale) & ~1);
            final long minFrameIntervalMs = currentLowBandwidth ? 330L : 200L; // ~3-5 fps
            final int jpegQuality = currentLowBandwidth ? 50 : 62;

            captureThread = new HandlerThread("ELiveTvCapture");
            captureThread.start();
            captureHandler = new Handler(captureThread.getLooper());

            imageReader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2);
            imageReader.setOnImageAvailableListener(reader -> {
                if (!isStreaming.get()) return;
                Image image = null;
                try {
                    image = reader.acquireLatestImage();
                    if (image == null) return;

                    long now = SystemClock.elapsedRealtime();
                    if (now - lastFrameSentMs < minFrameIntervalMs || isUploading.get()) {
                        return;
                    }

                    Image.Plane[] planes = image.getPlanes();
                    if (planes == null || planes.length == 0) return;

                    ByteBuffer buffer = planes[0].getBuffer();
                    int pixelStride = planes[0].getPixelStride();
                    int rowStride = planes[0].getRowStride();
                    int rowPadding = rowStride - pixelStride * capW;
                    int paddedWidth = capW + Math.max(0, rowPadding / Math.max(1, pixelStride));

                    Bitmap rawBitmap = Bitmap.createBitmap(paddedWidth, capH, Bitmap.Config.ARGB_8888);
                    rawBitmap.copyPixelsFromBuffer(buffer);

                    Bitmap cropped = rawBitmap;
                    if (paddedWidth != capW) {
                        cropped = Bitmap.createBitmap(rawBitmap, 0, 0, capW, capH);
                        rawBitmap.recycle();
                    }

                    ByteArrayOutputStream baos = new ByteArrayOutputStream(32 * 1024);
                    cropped.compress(Bitmap.CompressFormat.JPEG, jpegQuality, baos);
                    cropped.recycle();
                    byte[] jpegBytes = baos.toByteArray();

                    if (jpegBytes.length > 0 && jpegBytes.length <= 340 * 1024) {
                        lastFrameSentMs = now;
                        if (isUploading.compareAndSet(false, true) && uploadExecutor != null && !uploadExecutor.isShutdown()) {
                            final byte[] payload = jpegBytes;
                            uploadExecutor.execute(() -> postFrame(payload));
                        }
                    }
                } catch (Throwable ignored) {
                    // Never crash foreground capture on transient frame errors
                } finally {
                    if (image != null) {
                        try {
                            image.close();
                        } catch (Exception ignored) {}
                    }
                }
            }, captureHandler);

            virtualDisplay = mediaProjection.createVirtualDisplay(
                "E_LIVE_TV_" + currentStreamId,
                capW,
                capH,
                metrics.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                captureHandler
            );

            isStreaming.set(true);
            notifyStatus("started", "Live inapeperusha screen (" + capW + "x" + capH + ")");
        } catch (SecurityException se) {
            notifyStatus("error", "Screen capture security permission denied: " + se.getMessage());
            stopSelf();
        } catch (Exception ex) {
            notifyStatus("error", "Failed to start screen capture: " + ex.getMessage());
            stopSelf();
        }
    }

    private void postFrame(byte[] jpegBytes) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(currentApiBaseUrl + "/api/stream-frame");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(jpegBytes.length);
            conn.setRequestProperty("Content-Type", "image/jpeg");
            conn.setRequestProperty("X-Stream-Id", currentStreamId);
            if (!currentStreamToken.isEmpty()) {
                conn.setRequestProperty("X-Stream-Token", currentStreamToken);
            }
            if (!currentHostUid.isEmpty()) {
                conn.setRequestProperty("X-Host-Uid", currentHostUid);
            }
            conn.setRequestProperty("X-Host-Name", encodeHeader(currentHostName));
            conn.setRequestProperty("X-Stream-Title", encodeHeader(currentTitle));
            conn.setRequestProperty("X-Game", encodeHeader(currentGame));
            conn.setRequestProperty("X-Low-Bandwidth", currentLowBandwidth ? "1" : "0");

            try (OutputStream os = conn.getOutputStream()) {
                os.write(jpegBytes);
                os.flush();
            }

            int code = conn.getResponseCode();
            if (code >= 400) {
                reportUploadErrorThrottled("Server imekataa picha ya screen (HTTP " + code + ").");
            }
        } catch (Exception ex) {
            reportUploadErrorThrottled("Imeshindwa kutuma picha ya screen: angalia mtandao na Server URL.");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
            isUploading.set(false);
        }
    }

    private void reportUploadErrorThrottled(String msg) {
        long now = SystemClock.elapsedRealtime();
        if (now - lastErrorReportedMs > 8000L) {
            lastErrorReportedMs = now;
            notifyStatus("warning", msg);
        }
    }

    private String encodeHeader(String raw) {
        try {
            return URLEncoder.encode(raw, StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return "";
        }
    }

    private void stopAndNotifyRemote() {
        if (!isStreaming.compareAndSet(true, false)) return;
        final String apiUrl = currentApiBaseUrl;
        final String streamId = currentStreamId;
        final String token = currentStreamToken;
        if (apiUrl.isEmpty() || streamId.isEmpty() || uploadExecutor == null || uploadExecutor.isShutdown()) return;

        uploadExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(apiUrl + "/api/stream-frame/stop");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(4000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("X-Stream-Id", streamId);
                if (!token.isEmpty()) {
                    conn.setRequestProperty("X-Stream-Token", token);
                }
                byte[] body = ("{\"streamId\":\"" + escapeJson(streamId) + "\",\"streamToken\":\"" + escapeJson(token) + "\"}")
                    .getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body);
                }
                conn.getResponseCode();
            } catch (Exception ignored) {
                // ignore network failures during teardown
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private String escapeJson(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private void releaseProjection() {
        isStreaming.set(false);
        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Exception ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try {
                imageReader.setOnImageAvailableListener(null, null);
                imageReader.close();
            } catch (Exception ignored) {}
            imageReader = null;
        }
        if (captureThread != null) {
            try {
                captureThread.quitSafely();
            } catch (Exception ignored) {}
            captureThread = null;
            captureHandler = null;
        }
        if (mediaProjection != null) {
            if (projectionCallback != null) {
                try {
                    mediaProjection.unregisterCallback(projectionCallback);
                } catch (Exception ignored) {}
                projectionCallback = null;
            }
            try {
                mediaProjection.stop();
            } catch (Exception ignored) {}
            mediaProjection = null;
        }
    }

    private void notifyStatus(String status, String message) {
        Intent statusIntent = new Intent(BROADCAST_STATUS);
        statusIntent.setPackage(getPackageName());
        statusIntent.putExtra(EXTRA_STATUS, status);
        statusIntent.putExtra(EXTRA_MESSAGE, message != null ? message : "");
        sendBroadcast(statusIntent);
    }

    private Notification buildNotification(String game) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, ScreenCaptureService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("E_ LIVE TV is sharing your screen")
            .setContentText("Broadcasting " + game + " live — tap Stop to end")
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop Live", stopPending)
            .build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "E_ LIVE TV Screen Sharing",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shown while broadcasting your game screen live.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Override
    public void onDestroy() {
        stopAndNotifyRemote();
        releaseProjection();
        if (uploadExecutor != null) {
            uploadExecutor.shutdown();
            uploadExecutor = null;
        }
        super.onDestroy();
    }
}
