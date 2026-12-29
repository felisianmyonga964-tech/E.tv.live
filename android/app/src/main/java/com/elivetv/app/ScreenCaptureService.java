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
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import androidx.core.app.NotificationCompat;

/**
 * Foreground service hosting Android MediaProjection for E_ LIVE TV screen sharing.
 * Configured for Android 10-15+ (mediaProjection foregroundServiceType) and
 * low-RAM (3GB) efficiency using 540p virtual display defaults.
 */
public class ScreenCaptureService extends Service {
    public static final String ACTION_START = "com.elivetv.app.ACTION_START_CAPTURE";
    public static final String ACTION_STOP = "com.elivetv.app.ACTION_STOP_CAPTURE";
    public static final String EXTRA_RESULT_CODE = "result_code";
    public static final String EXTRA_RESULT_DATA = "result_data";
    public static final String EXTRA_STREAM_ID = "stream_id";
    public static final String EXTRA_GAME = "game";

    public static final String BROADCAST_STATUS = "com.elivetv.app.CAPTURE_STATUS";
    public static final String EXTRA_STATUS = "status";
    public static final String EXTRA_MESSAGE = "message";

    private static final String CHANNEL_ID = "e_live_tv_screen_capture";
    private static final int NOTIFICATION_ID = 4107;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private MediaProjection.Callback projectionCallback;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            notifyStatus("stopped", "Screen sharing stopped.");
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_START.equals(intent.getAction())) {
            String streamId = intent.getStringExtra(EXTRA_STREAM_ID);
            String game = intent.getStringExtra(EXTRA_GAME);
            if (game == null || game.isEmpty()) {
                game = "Game Screen";
            }

            Notification notification = buildNotification(game);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }

            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
            Intent resultData = getResultDataParcelable(intent);

            if (resultCode != Activity.RESULT_OK || resultData == null) {
                notifyStatus("error", "Screen capture permission was not granted.");
                stopSelf();
                return START_NOT_STICKY;
            }

            startProjection(resultCode, resultData, streamId, game);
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

    private void startProjection(int resultCode, Intent resultData, String streamId, String game) {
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
                metrics.widthPixels = 960;
                metrics.heightPixels = 540;
                metrics.densityDpi = DisplayMetrics.DENSITY_HIGH;
            }

            // Cap to 540p target for 3GB RAM phones and low mobile data consumption
            int srcW = Math.max(1, metrics.widthPixels);
            int srcH = Math.max(1, metrics.heightPixels);
            int maxDim = 960;
            float scale = Math.min(1f, (float) maxDim / Math.max(srcW, srcH));
            int capW = Math.max(320, Math.round(srcW * scale) & ~1);
            int capH = Math.max(320, Math.round(srcH * scale) & ~1);

            imageReader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2);
            virtualDisplay = mediaProjection.createVirtualDisplay(
                "E_LIVE_TV_" + (streamId != null ? streamId : "capture"),
                capW,
                capH,
                metrics.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                mainHandler
            );

            notifyStatus("started", "Live capturing " + game + " (" + capW + "x" + capH + ")");
        } catch (SecurityException se) {
            notifyStatus("error", "Screen capture security permission denied: " + se.getMessage());
            stopSelf();
        } catch (Exception ex) {
            notifyStatus("error", "Failed to start screen capture: " + ex.getMessage());
            stopSelf();
        }
    }

    private void releaseProjection() {
        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Exception ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try {
                imageReader.close();
            } catch (Exception ignored) {}
            imageReader = null;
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
            .setContentText("Broadcasting " + game + " — tap Stop to end")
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
        releaseProjection();
        super.onDestroy();
    }
}
