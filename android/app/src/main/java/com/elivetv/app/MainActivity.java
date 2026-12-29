package com.elivetv.app;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

/**
 * Main Capacitor Android Activity for E_ LIVE TV.
 * Exposes window.AndroidMediaProjection to the React app so hosts can trigger
 * native Android MediaProjection screen capture and real background frame streaming.
 */
public class MainActivity extends BridgeActivity {
    private static final int REQ_POST_NOTIFICATIONS = 4108;

    private String pendingStreamId = "";
    private String pendingApiBaseUrl = "";
    private String pendingHostName = "Android Streamer";
    private String pendingGame = "Game Screen";
    private String pendingToken = "";
    private String pendingHostUid = "";
    private String pendingTitle = "Live Gameplay";
    private boolean pendingLowBandwidth = false;

    private ActivityResultLauncher<Intent> screenCaptureLauncher;
    private BroadcastReceiver statusReceiver;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerCaptureLauncher();
        super.onCreate(savedInstanceState);

        applyDarkSystemBars();
        registerStatusReceiver();
        attachMediaProjectionBridge();
    }

    private void registerCaptureLauncher() {
        screenCaptureLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Intent serviceIntent = new Intent(this, ScreenCaptureService.class);
                    serviceIntent.setAction(ScreenCaptureService.ACTION_START);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.getResultCode());
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, result.getData());
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_STREAM_ID, pendingStreamId);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_API_URL, pendingApiBaseUrl);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_HOST_NAME, pendingHostName);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_GAME, pendingGame);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_STREAM_TOKEN, pendingToken);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_HOST_UID, pendingHostUid);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_STREAM_TITLE, pendingTitle);
                    serviceIntent.putExtra(ScreenCaptureService.EXTRA_LOW_BANDWIDTH, pendingLowBandwidth);

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(serviceIntent);
                    } else {
                        startService(serviceIntent);
                    }
                } else {
                    emitStatusToWeb("denied", "Screen capture permission was cancelled.");
                }
            }
        );
    }

    private void registerStatusReceiver() {
        statusReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (ScreenCaptureService.BROADCAST_STATUS.equals(intent.getAction())) {
                    String status = intent.getStringExtra(ScreenCaptureService.EXTRA_STATUS);
                    String message = intent.getStringExtra(ScreenCaptureService.EXTRA_MESSAGE);
                    emitStatusToWeb(status != null ? status : "stopped", message != null ? message : "");
                }
            }
        };

        IntentFilter filter = new IntentFilter(ScreenCaptureService.BROADCAST_STATUS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(statusReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(statusReceiver, filter);
        }
    }

    private void attachMediaProjectionBridge() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.addJavascriptInterface(new MediaProjectionJsBridge(), "AndroidMediaProjection");
    }

    private void applyDarkSystemBars() {
        Window window = getWindow();
        if (window != null) {
            int darkNavy = Color.parseColor("#020614");
            window.setStatusBarColor(darkNavy);
            window.setNavigationBarColor(darkNavy);
        }
    }

    private void emitStatusToWeb(String status, String message) {
        runOnUiThread(() -> {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView == null) return;
            String safeStatus = JSONObject.quote(status);
            String safeMsg = JSONObject.quote(message);
            String js = "if (window.__onMediaProjectionStatus) { window.__onMediaProjectionStatus("
                + safeStatus + ", " + safeMsg + "); }";
            webView.evaluateJavascript(js, null);
        });
    }

    private void ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[]{ Manifest.permission.POST_NOTIFICATIONS },
                    REQ_POST_NOTIFICATIONS
                );
            }
        }
    }

    private class MediaProjectionJsBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public void startCapture(String streamId) {
            startCapture(streamId, "", "Android Streamer", "Game Screen", "", "", "Live Gameplay", false);
        }

        @JavascriptInterface
        public void startCapture(String streamId, String apiBaseUrl, String hostName, String game) {
            startCapture(streamId, apiBaseUrl, hostName, game, "", "", game + " Live Gameplay", false);
        }

        @JavascriptInterface
        public void startCapture(
            String streamId,
            String apiBaseUrl,
            String hostName,
            String game,
            String streamToken,
            String hostUid,
            String streamTitle,
            boolean lowBandwidth
        ) {
            pendingStreamId = streamId != null ? streamId : ("live_" + System.currentTimeMillis());
            pendingApiBaseUrl = apiBaseUrl != null ? apiBaseUrl.trim() : "";
            pendingHostName = (hostName != null && !hostName.isEmpty()) ? hostName : "Android Streamer";
            pendingGame = (game != null && !game.isEmpty()) ? game : "Game Screen";
            pendingToken = streamToken != null ? streamToken : "";
            pendingHostUid = hostUid != null ? hostUid : "";
            pendingTitle = (streamTitle != null && !streamTitle.isEmpty()) ? streamTitle : (pendingGame + " Live Gameplay");
            pendingLowBandwidth = lowBandwidth;

            runOnUiThread(() -> {
                ensureNotificationPermission();
                MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                if (manager == null) {
                    emitStatusToWeb("error", "MediaProjection is not supported on this device.");
                    return;
                }
                Intent captureIntent = manager.createScreenCaptureIntent();
                screenCaptureLauncher.launch(captureIntent);
            });
        }

        @JavascriptInterface
        public void stopCapture() {
            runOnUiThread(() -> {
                Intent stopIntent = new Intent(MainActivity.this, ScreenCaptureService.class);
                stopIntent.setAction(ScreenCaptureService.ACTION_STOP);
                startService(stopIntent);
            });
        }
    }

    @Override
    public void onDestroy() {
        if (statusReceiver != null) {
            try {
                unregisterReceiver(statusReceiver);
            } catch (Exception ignored) {}
            statusReceiver = null;
        }
        super.onDestroy();
    }
}
