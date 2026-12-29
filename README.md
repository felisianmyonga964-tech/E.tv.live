# E_ LIVE TV

A dark-themed, Android-compatible gaming & football community application built with React, Vite, Tailwind CSS, Express, WebSockets (`ws`), WebRTC, Firebase (Auth, Firestore, Storage, FCM), and Gemini AI (server-side only).

## Included Features
- **Home Feed**: Rotating **Match Day** carousel at the top (auto-changes every 3s across all posted Match Days), **People Live Now** directly underneath with one-tap `START LIVE`, 5 quick action tiles, editable promo banner, and **Tournament Table** at the bottom.
- **Live Game Screen Sharing & Highlights (WebRTC)**: Broadcast **eFootball**, **EA Sports FC 27**, **Bus Simulator Multiplayer**, **DLS 26**, **PUBG Mobile**, and **Free Fire** using WebRTC screen capture (`getDisplayMedia` / Android `MediaProjection` bridge) with camera fallback. Anyone can join and watch inside the app **without invitation codes**. When a live stream ends, a replay is automatically saved to **Highlights & Marudio** (users can also upload short highlight clips).
- **Match Day & Standings**: Live/upcoming/finished fixtures with community **+ Post Match Day** (signed-in users can post/edit/delete their own Match Days with gallery logos and poster photos), team crests, schedules, scores, timers, full standings table (`P`, `W`, `D`, `L`, `GF`, `GA`, `GD`, `PTS`), H2H statistics, and informational match outlook (**zero betting**).
- **User Profiles & Custom Team Logos**: Upload profile pictures, set custom **Team Name & Team Logo** from phone gallery, bio, favorite game, and follow other players.
- **Public & Private Chat**: Public gaming rooms and private 1-on-1 DMs supporting **text, compressed images, recorded voice notes, and short video clips**.
- **AI Assistant**: Secure server-side `/api/ai/chat` and `/api/ai/analyze-match` powered by `@google/genai` (`gemini-helium`). Supports English and Swahili.
- **Admin Dashboard**: Role-gated admin controls (`pclegapro@gmail.com`) to edit all text, banners, quick action buttons, bottom navigation labels, team names, logos, scores, timers, schedules, featured live cards, tournament standings, chat rooms, and broadcast push notifications.
- **Low-RAM & Low-Data Optimization**: Data Saver Mode reduces WebRTC bitrate (`540p / 15fps / 450kbps`), compresses gallery photos on-device, disables heavy visual blurs, and caches static shell assets via service worker.

## External Services Configuration

### 1. Environment Variables (`.env`)
Copy `.env.example` to `.env` and set:
- `GEMINI_API_KEY`: Server-side Gemini API key (never exposed to browser).
- `TURN_SERVER_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`: Optional TURN server (e.g., Metered Open Relay or self-hosted `coturn`) so WebRTC works reliably across strict mobile 3G/4G/5G carrier NATs.
- `VITE_FCM_VAPID_KEY`: Web Push public certificate key from Firebase Console -> Project Settings -> Cloud Messaging.
- `ALLOWED_ORIGINS`: Comma-separated production origins allowed to connect to the WebSocket signaling server.

### 2. Firebase Services
- **Authentication**: Enable **Google** sign-in in Firebase Console.
- **Firestore**: Deploy `firestore.rules` (enforces admin RBAC, PII isolation, and schema validation).
- **Storage**: Deploy `storage.rules` (limits avatars to 2MB, chat media to 8MB, team logos to 1MB).
- **Cloud Messaging (FCM)**: Add your Firebase web app config to `public/firebase-messaging-sw.js` for background Android push notifications.

### 3. Android APK / Native MediaProjection Bridge
See [`android-kotlin-bridge/README.md`](./android-kotlin-bridge/README.md) for wrapping **E_ LIVE TV** in Capacitor / Android Studio with a native Kotlin `MediaProjection` foreground service.

## Local Development & GitHub Deployment
```bash
npm install
npm run dev      # Starts Express + WebSocket signaling + Vite on http://localhost:3000
npm run build    # Builds production frontend into dist/
NODE_ENV=production npm start     # Or: NODE_ENV=production npx tsx server.ts
```

> **Note for GitHub**: `.env*` and `uploads/` are ignored by `.gitignore`, so private keys and uploaded user media are never committed. Set `GEMINI_API_KEY` (and optional `TURN_*` / `ALLOWED_ORIGINS`) in your hosting provider's environment variables.
