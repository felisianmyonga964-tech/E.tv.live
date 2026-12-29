import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Uploads directory confined strictly inside workspace
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'video/webm': '.webm',
  'video/mp4': '.mp4',
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

// Server-side Gemini client (API key stays strictly on the server)
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const app = express();
app.set('trust proxy', 1);

// Basic security headers (no X-Frame-Options to remain compatible with preview iframe)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Allow Capacitor Android WebView origins & configured APP_URL to call /api/* and load /uploads/*
  const origin = req.headers.origin;
  const appUrlOrigin = (() => {
    try {
      return process.env.APP_URL ? new URL(process.env.APP_URL).origin : '';
    } catch {
      return '';
    }
  })();
  const isAllowedOrigin = Boolean(
    origin &&
      (origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost' ||
        /^https?:\/\/localhost(:\d+)?$/.test(origin) ||
        (appUrlOrigin && origin === appUrlOrigin))
  );
  if (isAllowedOrigin && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Stream-Id, X-Stream-Token, X-Host-Uid, X-Host-Name, X-Stream-Title, X-Game, X-Low-Bandwidth'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    turnConfigured: Boolean(process.env.TURN_SERVER_URL),
    activeStreams: activeStreams.size,
  });
});

// WebRTC ICE server config (reads optional TURN credentials strictly from env)
app.get('/api/rtc-config', (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];

  if (process.env.TURN_SERVER_URL) {
    iceServers.push({
      urls: process.env.TURN_SERVER_URL.split(',').map((u) => u.trim()).filter(Boolean),
      ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
      ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
    });
  }

  res.json({ iceServers });
});

// Safe media upload endpoint (for chat images, voice notes, short video clips, avatars)
app.post('/api/upload', (req, res) => {
  try {
    const { dataUrl, mimeType } = req.body as { dataUrl?: string; mimeType?: string };
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
      res.status(400).json({ error: 'Valid base64 dataUrl is required.' });
      return;
    }

    const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Malformed media data.' });
      return;
    }

    const resolvedMime = (mimeType || match[1] || '').toLowerCase().split(';')[0].trim();
    const ext = ALLOWED_MIME_EXT[resolvedMime];
    if (!ext) {
      res.status(415).json({ error: `Unsupported media type: ${resolvedMime}` });
      return;
    }

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      res.status(413).json({ error: 'File exceeds the 10MB upload limit.' });
      return;
    }

    const filename = `${Date.now()}-${crypto.randomBytes(10).toString('hex')}${ext}`;
    const targetPath = path.resolve(UPLOAD_DIR, filename);
    if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);
    res.json({
      url: `/uploads/${filename}`,
      mimeType: resolvedMime,
      size: buffer.length,
    });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Failed to save uploaded media.' });
  }
});

// Serve uploaded media safely with path confinement
app.get('/uploads/:file', (req, res) => {
  const safeName = path.basename(req.params.file || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    res.status(400).send('Invalid file name');
    return;
  }
  const resolved = path.resolve(UPLOAD_DIR, safeName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).send('Not found');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.sendFile(resolved);
});

// Active streams summary endpoint (REST fallback for low-bandwidth clients)
app.get('/api/streams', (_req, res) => {
  res.json({ streams: serializeStreams() });
});

// Safe binary JPEG frame ingest from Android foreground MediaProjection service (zero TURN needed)
app.post(
  '/api/stream-frame',
  express.raw({ type: ['image/jpeg', 'application/octet-stream'], limit: '350kb' }),
  (req, res) => {
    try {
      const rawId = String(req.headers['x-stream-id'] || '').trim();
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(rawId)) {
        res.status(400).json({ error: 'Invalid X-Stream-Id.' });
        return;
      }
      const token = String(req.headers['x-stream-token'] || '').trim().slice(0, 128);
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 4 || buf.length > 350 * 1024) {
        res.status(400).json({ error: 'Invalid JPEG frame payload.' });
        return;
      }
      // Verify JPEG magic bytes (FF D8)
      if (buf[0] !== 0xff || buf[1] !== 0xd8) {
        res.status(415).json({ error: 'Only JPEG frames are accepted.' });
        return;
      }

      let room = activeStreams.get(rawId);
      if (room) {
        if (room.streamToken && room.streamToken !== token) {
          res.status(403).json({ error: 'Invalid stream token.' });
          return;
        }
        room.mode = 'relay';
      } else {
        const hostUid = String(req.headers['x-host-uid'] || `android_${rawId}`).slice(0, 128);
        const hostName = decodeHeaderValue(req.headers['x-host-name'], 'Android Streamer', 60);
        const title = decodeHeaderValue(req.headers['x-stream-title'], 'Live Android Gameplay', 100);
        const game = decodeHeaderValue(req.headers['x-game'], 'eFootball', 60);
        const lowBandwidth = String(req.headers['x-low-bandwidth'] || '') === '1';

        room = {
          id: rawId,
          hostPeerId: '',
          hostUid,
          hostName,
          hostAvatar: '',
          title,
          game,
          lowBandwidth,
          mode: 'relay',
          streamToken: token || undefined,
          startedAt: new Date().toISOString(),
          lastFrameAt: Date.now(),
          viewers: new Set(),
          recentChat: [],
        };
        activeStreams.set(rawId, room);
        broadcastAll({ type: 'streams:list', streams: serializeStreams() });
        broadcastAll({
          type: 'notification:live',
          notification: {
            id: `notif_${Date.now()}`,
            title: `${room.hostName} is LIVE!`,
            body: `Playing ${room.game}: ${room.title}`,
            category: 'live',
            targetUid: 'all',
            createdAt: new Date().toISOString(),
          },
        });
      }

      const now = Date.now();
      const dataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`;
      room.lastFrameBuffer = buf;
      room.lastFrameBase64 = dataUrl;
      room.lastFrameAt = now;

      // Broadcast frame ONLY to viewers watching this stream (plus connected host preview if any)
      if (room.viewers.size > 0 || (room.hostPeerId && peers.has(room.hostPeerId))) {
        broadcastStreamRoom(rawId, {
          type: 'stream:frame',
          streamId: rawId,
          frame: dataUrl,
          ts: now,
        });
      }

      res.status(200).json({ ok: true, viewers: room.viewers.size });
    } catch (err) {
      console.error('Stream frame error:', err);
      res.status(500).json({ error: 'Failed to process frame.' });
    }
  }
);

// Stop a native relay stream cleanly (called by Android Stop action or app button)
app.post('/api/stream-frame/stop', (req, res) => {
  const rawId = String(req.body?.streamId || req.headers['x-stream-id'] || '').trim();
  const token = String(req.body?.streamToken || req.headers['x-stream-token'] || '').trim();
  const room = activeStreams.get(rawId);
  if (!room) {
    res.json({ ok: true });
    return;
  }
  if (room.streamToken && room.streamToken !== token) {
    res.status(403).json({ error: 'Invalid stream token.' });
    return;
  }
  broadcastStreamRoom(rawId, { type: 'stream:ended', streamId: rawId });
  activeStreams.delete(rawId);
  broadcastAll({ type: 'streams:list', streams: serializeStreams() });
  res.json({ ok: true });
});

// Latest frame JPEG fallback
app.get('/api/stream-frame/:streamId', (req, res) => {
  const rawId = String(req.params.streamId || '').trim();
  const room = activeStreams.get(rawId);
  if (!room || !room.lastFrameBuffer) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'no-store');
  res.send(room.lastFrameBuffer);
});

// AI Assistant endpoint using @google/genai Interactions API (model: gemini-helium)
app.post('/api/ai/chat', async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI Assistant is not configured yet. Please set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { message, history, context } = req.body as {
      message?: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      context?: string;
    };

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }
    const trimmed = message.trim().slice(0, 1500);

    const systemInstruction = [
      'You are the E_ LIVE TV AI Assistant — a knowledgeable, friendly football & mobile gaming analyst inside the E_ LIVE TV Android-ready app.',
      'You reply concisely and clearly (under 180 words unless asked for more) so users on mobile phones can read fast with low data usage.',
      'If the user writes in Swahili, respond naturally in Swahili. If in English, respond in English.',
      'Main live games on E_ LIVE TV: eFootball, EA Sports FC 27, Bus Simulator Multiplayer, DLS 26, PUBG Mobile, and Free Fire.',
      'STRICT RULE: Provide football statistics, form analysis, tactical breakdowns, and match predictions strictly for information and entertainment only. Never promote betting, odds, bookmakers, stakes, or gambling.',
      context ? `Current app Match Day & table context:\n${String(context).slice(0, 1200)}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const safeHistory = Array.isArray(history) ? history.slice(-8) : [];
    const input =
      safeHistory.length > 0
        ? [
            ...safeHistory.map((turn) => ({
              type: (turn.role === 'assistant' ? 'model_output' : 'user_input') as 'model_output' | 'user_input',
              content: [{ type: 'text' as const, text: String(turn.text || '').slice(0, 1000) }],
            })),
            { type: 'user_input' as const, content: [{ type: 'text' as const, text: trimmed }] },
          ]
        : trimmed;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    res.json({
      reply: interaction.output_text || 'I could not generate a response right now. Please try again.',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'AI service error';
    console.error('AI chat error:', msg);
    res.status(502).json({ error: `AI request failed: ${msg}` });
  }
});

// Structured informational match analysis (zero betting!)
app.post('/api/ai/analyze-match', async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI Assistant is not configured yet. Please set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { homeTeam, awayTeam, league, score, statsSummary, h2hSummary } = req.body as {
      homeTeam?: string;
      awayTeam?: string;
      league?: string;
      score?: string;
      statsSummary?: string;
      h2hSummary?: string;
    };

    if (!homeTeam || !awayTeam) {
      res.status(400).json({ error: 'homeTeam and awayTeam are required.' });
      return;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a football tactical analyst for E_ LIVE TV. Return strictly informational analysis and form-based outcome probabilities summing to 100. Never reference betting, odds, wagers, or gambling.',
      input: `Analyze ${String(homeTeam).slice(0, 60)} vs ${String(awayTeam).slice(0, 60)} (${String(league || 'Football').slice(0, 60)}). Score: ${String(score || 'Upcoming').slice(0, 30)}. Stats: ${String(statsSummary || 'N/A').slice(0, 400)}. H2H: ${String(h2hSummary || 'N/A').slice(0, 400)}.`,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            homeWinPct: { type: 'integer' },
            drawPct: { type: 'integer' },
            awayWinPct: { type: 'integer' },
            tacticalSummary: { type: 'string' },
            keyBattles: { type: 'array', items: { type: 'string' } },
            infoOutlook: { type: 'string' },
          },
          required: ['homeWinPct', 'drawPct', 'awayWinPct', 'tacticalSummary', 'keyBattles', 'infoOutlook'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    res.json(parsed);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Analysis failed';
    console.error('AI analysis error:', msg);
    res.status(502).json({ error: `Match analysis failed: ${msg}` });
  }
});

// HTTP server + Real-Time WebSocket Signaling & Chat Server
const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 64 * 1024, // 64KB cap per signaling frame
});

interface PeerState {
  peerId: string;
  socket: WebSocket;
  userId: string;
  userName: string;
  userAvatar: string;
  hostingStreamId: string | null;
  joinedStreams: Set<string>;
  joinedChats: Set<string>;
  msgTimestamps: number[];
}

interface LiveStreamRoom {
  id: string;
  hostPeerId: string;
  hostUid: string;
  hostName: string;
  hostAvatar: string;
  title: string;
  game: string;
  lowBandwidth: boolean;
  mode: 'webrtc' | 'relay';
  streamToken?: string;
  lastFrameBuffer?: Buffer;
  lastFrameBase64?: string;
  lastFrameAt?: number;
  startedAt: string;
  viewers: Set<string>;
  recentChat: Array<{
    id: string;
    senderUid: string;
    senderName: string;
    senderAvatar: string;
    text: string;
    createdAt: string;
  }>;
}

const peers = new Map<string, PeerState>();
const activeStreams = new Map<string, LiveStreamRoom>();

function decodeHeaderValue(raw: string | string[] | undefined, fallback: string, maxLen: number): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return fallback;
  try {
    return decodeURIComponent(val).trim().slice(0, maxLen) || fallback;
  } catch {
    return String(val).trim().slice(0, maxLen) || fallback;
  }
}

function serializeStreams() {
  return Array.from(activeStreams.values()).map((room) => ({
    id: room.id,
    hostUid: room.hostUid,
    hostName: room.hostName,
    hostAvatar: room.hostAvatar,
    title: room.title,
    game: room.game,
    lowBandwidth: room.lowBandwidth,
    mode: room.mode,
    isLive: true,
    viewerCount: room.viewers.size,
    startedAt: room.startedAt,
  }));
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastAll(payload: Record<string, unknown>) {
  const raw = JSON.stringify(payload);
  for (const peer of peers.values()) {
    if (peer.socket.readyState === WebSocket.OPEN) {
      peer.socket.send(raw);
    }
  }
}

function broadcastStreamRoom(streamId: string, payload: Record<string, unknown>, excludePeerId?: string) {
  const room = activeStreams.get(streamId);
  if (!room) return;
  const raw = JSON.stringify(payload);
  const host = peers.get(room.hostPeerId);
  if (host && host.peerId !== excludePeerId && host.socket.readyState === WebSocket.OPEN) {
    host.socket.send(raw);
  }
  for (const viewerId of room.viewers) {
    if (viewerId === excludePeerId) continue;
    const viewer = peers.get(viewerId);
    if (viewer && viewer.socket.readyState === WebSocket.OPEN) {
      viewer.socket.send(raw);
    }
  }
}

function checkRateLimit(peer: PeerState): boolean {
  const now = Date.now();
  peer.msgTimestamps = peer.msgTimestamps.filter((t) => now - t < 5000);
  if (peer.msgTimestamps.length > 60) return false;
  peer.msgTimestamps.push(now);
  return true;
}

function removeViewerFromStream(peer: PeerState, streamId: string) {
  const room = activeStreams.get(streamId);
  if (!room) return;
  if (room.viewers.delete(peer.peerId)) {
    const host = peers.get(room.hostPeerId);
    if (host) {
      sendJson(host.socket, {
        type: 'webrtc:viewer-left',
        streamId,
        viewerPeerId: peer.peerId,
        viewerCount: room.viewers.size,
      });
    }
    broadcastStreamRoom(streamId, {
      type: 'stream:viewers',
      streamId,
      viewerCount: room.viewers.size,
    });
    broadcastAll({ type: 'streams:list', streams: serializeStreams() });
  }
  peer.joinedStreams.delete(streamId);
}

function stopHostedStream(peer: PeerState) {
  if (!peer.hostingStreamId) return;
  const streamId = peer.hostingStreamId;
  const room = activeStreams.get(streamId);
  if (room) {
    broadcastStreamRoom(streamId, { type: 'stream:ended', streamId });
    activeStreams.delete(streamId);
    broadcastAll({ type: 'streams:list', streams: serializeStreams() });
  }
  peer.hostingStreamId = null;
}

// Keep connections alive through mobile proxies & expire stale relay broadcasts
const heartbeat = setInterval(() => {
  const now = Date.now();
  let removedAny = false;
  for (const [id, room] of activeStreams.entries()) {
    if (room.mode === 'relay') {
      const refTime = room.lastFrameAt || new Date(room.startedAt).getTime();
      if (now - refTime > 25000) {
        broadcastStreamRoom(id, { type: 'stream:ended', streamId: id });
        activeStreams.delete(id);
        removedAny = true;
      }
    }
  }
  if (removedAny) {
    broadcastAll({ type: 'streams:list', streams: serializeStreams() });
  }
  for (const peer of peers.values()) {
    if (peer.socket.readyState === WebSocket.OPEN) {
      peer.socket.ping();
    }
  }
}, 10000);

wss.on('close', () => clearInterval(heartbeat));

wss.on('connection', (socket, req) => {
  // Optional origin check when ALLOWED_ORIGINS is explicitly configured
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (allowedOrigins.length > 0 && req.headers.origin && !allowedOrigins.includes(req.headers.origin)) {
    socket.close(1008, 'Origin not allowed');
    return;
  }

  const peerId = `peer_${crypto.randomBytes(8).toString('hex')}`;
  const peer: PeerState = {
    peerId,
    socket,
    userId: peerId,
    userName: 'Guest Player',
    userAvatar: '',
    hostingStreamId: null,
    joinedStreams: new Set(),
    joinedChats: new Set(['public-global']),
    msgTimestamps: [],
  };
  peers.set(peerId, peer);

  sendJson(socket, {
    type: 'welcome',
    peerId,
    streams: serializeStreams(),
    onlineCount: peers.size,
  });

  broadcastAll({ type: 'presence:online', onlineCount: peers.size });

  socket.on('message', (rawData) => {
    if (!checkRateLimit(peer)) return;
    let msg: Record<string, any>;
    try {
      msg = JSON.parse(rawData.toString());
    } catch {
      return;
    }

    const type = String(msg.type || '');

    switch (type) {
      case 'identity': {
        peer.userId = String(msg.userId || peer.peerId).slice(0, 128);
        peer.userName = String(msg.userName || 'Guest Player').slice(0, 60);
        peer.userAvatar = String(msg.userAvatar || '').slice(0, 180000);
        break;
      }

      case 'streams:get': {
        sendJson(socket, { type: 'streams:list', streams: serializeStreams() });
        break;
      }

      case 'stream:start': {
        stopHostedStream(peer);
        const requestedId = String(msg.streamId || `live_${crypto.randomBytes(6).toString('hex')}`);
        const streamId = /^[a-zA-Z0-9_-]{3,80}$/.test(requestedId)
          ? requestedId
          : `live_${crypto.randomBytes(6).toString('hex')}`;
        const mode = msg.mode === 'relay' ? 'relay' : 'webrtc';
        const room: LiveStreamRoom = {
          id: streamId,
          hostPeerId: peer.peerId,
          hostUid: String(msg.hostUid || peer.userId).slice(0, 128),
          hostName: String(msg.hostName || peer.userName).slice(0, 60),
          hostAvatar: String(msg.hostAvatar || peer.userAvatar).slice(0, 180000),
          title: String(msg.title || 'Live Gaming Stream').slice(0, 100),
          game: String(msg.game || 'eFootball').slice(0, 60),
          lowBandwidth: Boolean(msg.lowBandwidth),
          mode,
          streamToken:
            typeof msg.streamToken === 'string' && msg.streamToken.trim()
              ? msg.streamToken.trim().slice(0, 128)
              : undefined,
          startedAt: new Date().toISOString(),
          lastFrameAt: mode === 'relay' ? Date.now() : undefined,
          viewers: new Set(),
          recentChat: [],
        };
        activeStreams.set(streamId, room);
        peer.hostingStreamId = streamId;
        sendJson(socket, { type: 'stream:started', streamId, stream: serializeStreams().find((s) => s.id === streamId) });
        broadcastAll({ type: 'streams:list', streams: serializeStreams() });
        broadcastAll({
          type: 'notification:live',
          notification: {
            id: `notif_${Date.now()}`,
            title: `${room.hostName} is LIVE!`,
            body: `Playing ${room.game}: ${room.title}`,
            category: 'live',
            targetUid: 'all',
            createdAt: new Date().toISOString(),
          },
        });
        break;
      }

      case 'stream:stop': {
        stopHostedStream(peer);
        break;
      }

      case 'stream:join': {
        const streamId = String(msg.streamId || '');
        const room = activeStreams.get(streamId);
        if (!room) {
          sendJson(socket, { type: 'stream:error', streamId, error: 'Stream has ended or is unavailable.' });
          return;
        }
        if (room.hostPeerId !== peer.peerId) {
          room.viewers.add(peer.peerId);
          peer.joinedStreams.add(streamId);
          const host = peers.get(room.hostPeerId);
          if (host) {
            sendJson(host.socket, {
              type: 'webrtc:viewer-joined',
              streamId,
              viewerPeerId: peer.peerId,
              viewerName: peer.userName,
              viewerCount: room.viewers.size,
            });
          }
        }
        sendJson(socket, {
          type: 'stream:joined',
          streamId,
          mode: room.mode,
          viewerCount: room.viewers.size,
          recentChat: room.recentChat.slice(-40),
          hostPeerId: room.hostPeerId,
        });
        if (room.mode === 'relay' && room.lastFrameBase64) {
          sendJson(socket, {
            type: 'stream:frame',
            streamId,
            frame: room.lastFrameBase64,
            ts: room.lastFrameAt || Date.now(),
          });
        }
        broadcastStreamRoom(streamId, {
          type: 'stream:viewers',
          streamId,
          viewerCount: room.viewers.size,
        });
        broadcastAll({ type: 'streams:list', streams: serializeStreams() });
        break;
      }

      case 'stream:leave': {
        const streamId = String(msg.streamId || '');
        removeViewerFromStream(peer, streamId);
        break;
      }

      case 'webrtc:offer': {
        const target = peers.get(String(msg.targetPeerId || ''));
        if (!target) return;
        sendJson(target.socket, {
          type: 'webrtc:offer',
          streamId: String(msg.streamId || ''),
          fromPeerId: peer.peerId,
          sdp: msg.sdp,
        });
        break;
      }

      case 'webrtc:answer': {
        const target = peers.get(String(msg.targetPeerId || ''));
        if (!target) return;
        sendJson(target.socket, {
          type: 'webrtc:answer',
          streamId: String(msg.streamId || ''),
          fromPeerId: peer.peerId,
          sdp: msg.sdp,
        });
        break;
      }

      case 'webrtc:ice': {
        const target = peers.get(String(msg.targetPeerId || ''));
        if (!target) return;
        sendJson(target.socket, {
          type: 'webrtc:ice',
          streamId: String(msg.streamId || ''),
          fromPeerId: peer.peerId,
          candidate: msg.candidate,
        });
        break;
      }

      case 'stream:chat': {
        const streamId = String(msg.streamId || '');
        const room = activeStreams.get(streamId);
        const text = String(msg.text || '').trim().slice(0, 400);
        if (!room || !text) return;
        const chatEntry = {
          id: `sc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          senderUid: peer.userId,
          senderName: String(msg.senderName || peer.userName).slice(0, 60),
          senderAvatar: String(msg.senderAvatar || peer.userAvatar).slice(0, 180000),
          text,
          createdAt: new Date().toISOString(),
        };
        room.recentChat.push(chatEntry);
        if (room.recentChat.length > 80) room.recentChat.shift();
        broadcastStreamRoom(streamId, {
          type: 'stream:chat',
          streamId,
          message: chatEntry,
        });
        break;
      }

      case 'chat:join': {
        const chatId = String(msg.chatId || '').slice(0, 128);
        if (chatId) peer.joinedChats.add(chatId);
        break;
      }

      case 'chat:message': {
        const chatId = String(msg.chatId || 'public-global').slice(0, 128);
        const message = msg.message;
        if (!message || typeof message !== 'object') return;
        const outbound = {
          type: 'chat:message',
          chatId,
          message: {
            id: String(message.id || `m_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
            senderUid: peer.userId,
            senderName: String(message.senderName || peer.userName).slice(0, 60),
            senderAvatar: String(message.senderAvatar || peer.userAvatar).slice(0, 180000),
            messageType: ['text', 'image', 'audio', 'video'].includes(message.messageType)
              ? message.messageType
              : 'text',
            text: String(message.text || '').slice(0, 1200),
            mediaUrl: typeof message.mediaUrl === 'string' && /^(\/uploads\/|https?:\/\/|data:image\/)/.test(message.mediaUrl)
              ? message.mediaUrl.slice(0, 180000)
              : undefined,
            mimeType: typeof message.mimeType === 'string' ? message.mimeType.slice(0, 80) : undefined,
            durationSec: typeof message.durationSec === 'number' ? message.durationSec : undefined,
            createdAt: new Date().toISOString(),
          },
        };
        const raw = JSON.stringify(outbound);
        for (const p of peers.values()) {
          if (p.joinedChats.has(chatId) && p.socket.readyState === WebSocket.OPEN) {
            p.socket.send(raw);
          }
        }
        break;
      }

      case 'match:broadcast': {
        broadcastAll({
          type: 'match:updated',
          updatedAt: new Date().toISOString(),
        });
        break;
      }

      case 'replay:new': {
        broadcastAll({
          type: 'replay:updated',
          updatedAt: new Date().toISOString(),
        });
        break;
      }

      case 'notification:broadcast': {
        if (!msg.title || !msg.body) return;
        broadcastAll({
          type: 'notification:live',
          notification: {
            id: `notif_${Date.now()}`,
            title: String(msg.title).slice(0, 80),
            body: String(msg.body).slice(0, 240),
            category: ['match', 'live', 'chat', 'system'].includes(msg.category) ? msg.category : 'system',
            targetUid: 'all',
            createdAt: new Date().toISOString(),
          },
        });
        break;
      }

      default:
        break;
    }
  });

  socket.on('close', () => {
    // Keep active Android relay streams alive even when WebView disconnects while gaming in background
    if (peer.hostingStreamId) {
      const hosted = activeStreams.get(peer.hostingStreamId);
      if (hosted && hosted.mode === 'relay') {
        hosted.hostPeerId = '';
        peer.hostingStreamId = null;
      } else {
        stopHostedStream(peer);
      }
    }
    for (const streamId of Array.from(peer.joinedStreams)) {
      removeViewerFromStream(peer, streamId);
    }
    peers.delete(peerId);
    broadcastAll({ type: 'presence:online', onlineCount: peers.size });
  });
});

async function start() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`E_ LIVE TV server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start E_ LIVE TV server:', err);
  process.exit(1);
});
