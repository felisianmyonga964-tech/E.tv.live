# Android MediaProjection Native Bridge for E_ LIVE TV

To capture full Android game screens (eFootball, EA Sports FC 27, Bus Simulator Multiplayer) even while switching apps on Android 10–15+, wrap the web app in **Capacitor** or **Android Studio WebView** and add the foreground service below.

## 1. Permissions (`AndroidManifest.xml`)
```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

<application ...>
    <service
        android:name=".ScreenCaptureService"
        android:enabled="true"
        android:exported="false"
        android:foregroundServiceType="mediaProjection" />
</application>
```

## 2. JavaScript Bridge (`MainActivity.kt`)
The web app automatically calls `window.AndroidMediaProjection.startCapture(streamId)` and `stopCapture()` when present:
```kotlin
webView.addJavascriptInterface(object {
    @JavascriptInterface
    fun startCapture(streamId: String) {
        val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        pendingStreamId = streamId
        startActivityForResult(manager.createScreenCaptureIntent(), REQ_MEDIA_PROJECTION)
    }

    @JavascriptInterface
    fun stopCapture() {
        stopService(Intent(this@MainActivity, ScreenCaptureService::class.java))
    }
}, "AndroidMediaProjection")
```

## 3. Low-RAM (3GB) Encoding Tips
- Use hardware-accelerated H.264 (`VideoEncoder` / `MediaCodec`) at **540p (960x540), 15–20 fps, 450–700 kbps** for mobile data efficiency.
- Keep `AudioRecord` mono at `16kHz`–`24kHz` Opus to reduce CPU & RAM overhead on 3GB devices.
- Release `VirtualDisplay` and `MediaProjection` immediately inside `onDestroy()` when the host taps **Stop Live**.
