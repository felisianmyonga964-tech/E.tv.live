import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  Film,
  Gamepad2,
  MonitorUp,
  Play,
  Radio,
  Send,
  StopCircle,
  Trash2,
  Upload,
  Users,
  WifiLow,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  LiveReplay,
  LiveStream,
  StreamChatMessage,
  SUPPORTED_GAMES,
  UserProfile,
} from '../types';
import { db } from '../lib/firebase';
import { apiUrl, hasConfiguredBackend, wsUrl } from '../lib/apiBase';
import { signaling } from '../lib/wsClient';
import { AvatarImage, TeamCrest } from './BrandMark';
import {
  fileToDataUrl,
  formatClock,
  formatRelativeTime,
  formatViewerCount,
  isSafeMediaUrl,
  uploadMediaToServer,
} from '../lib/mediaUtils';

interface LiveViewProps {
  streams: LiveStream[];
  replays: LiveReplay[];
  currentUser: UserProfile | null;
  isSignedIn: boolean;
  isAdmin: boolean;
  dataSaver: boolean;
  initialStreamToJoin: LiveStream | null;
  autoOpenStartModal: boolean;
  onClearInitial: () => void;
  onReplayAdded: (replay: LiveReplay) => void;
  onReplayDeleted: (id: string) => void;
  onReplayViewed: (id: string) => void;
  onRequestSignIn: () => void;
}

declare global {
  interface Window {
    AndroidMediaProjection?: {
      isAvailable?: () => boolean;
      startCapture?: (streamId: string, wsServerUrl?: string, hostName?: string, game?: string) => void;
      stopCapture?: () => void;
    };
    __onMediaProjectionStatus?: (status: string, message?: string) => void;
  }
}

export const LiveView: React.FC<LiveViewProps> = ({
  streams,
  replays,
  currentUser,
  isSignedIn,
  isAdmin,
  dataSaver,
  initialStreamToJoin,
  autoOpenStartModal,
  onClearInitial,
  onReplayAdded,
  onReplayDeleted,
  onReplayViewed,
  onRequestSignIn,
}) => {
  const [selectedGame, setSelectedGame] = useState<string>('All');
  const [showStartModal, setShowStartModal] = useState(false);
  const [streamTitle, setStreamTitle] = useState('');
  const [streamGame, setStreamGame] = useState<string>('eFootball');
  const [lowBandwidth, setLowBandwidth] = useState(dataSaver);
  const [captureError, setCaptureError] = useState('');
  const [savingReplay, setSavingReplay] = useState(false);
  const [replayNotice, setReplayNotice] = useState('');

  // Hosting state
  const [isHosting, setIsHosting] = useState(false);
  const [hostedStreamId, setHostedStreamId] = useState<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Array<{ blob: Blob; size: number }>>([]);
  const recordedBytesRef = useRef(0);
  const recordStartedAtRef = useRef(0);
  const streamMetaRef = useRef<{ title: string; game: string }>({ title: '', game: 'eFootball' });

  // Highlights / Replay state
  const [watchingReplay, setWatchingReplay] = useState<LiveReplay | null>(null);
  const [showUploadReplay, setShowUploadReplay] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadGame, setUploadGame] = useState<string>('eFootball');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadingReplay, setUploadingReplay] = useState(false);
  const highlightsRef = useRef<HTMLElement | null>(null);

  // Viewing state
  const [watchingStream, setWatchingStream] = useState<LiveStream | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [viewerStatus, setViewerStatus] = useState<'idle' | 'connecting' | 'connected' | 'ended'>('idle');
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const rtcConfigRef = useRef<RTCConfiguration>({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  // Live stream chat
  const [chatMessages, setChatMessages] = useState<StreamChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const activeStreamId = hostedStreamId || watchingStream?.id || null;

  useEffect(() => {
    if (hasConfiguredBackend()) {
      fetch(apiUrl('/api/rtc-config'))
        .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null))
        .then((cfg) => {
          if (cfg && Array.isArray(cfg.iceServers)) {
            rtcConfigRef.current = { iceServers: cfg.iceServers };
          }
        })
        .catch(() => {});
    }

    window.__onMediaProjectionStatus = (status: string, message?: string) => {
      if (status === 'error' || status === 'denied') {
        setCaptureError(message || 'Screen capture permission denied on Android.');
      } else if (status === 'started') {
        setCaptureError('');
      } else if (status === 'stopped') {
        setIsHosting(false);
        setHostedStreamId(null);
      }
    };
    return () => {
      delete window.__onMediaProjectionStatus;
    };
  }, []);

  useEffect(() => {
    if (autoOpenStartModal) {
      setShowStartModal(true);
      onClearInitial();
    } else if (initialStreamToJoin) {
      joinStream(initialStreamToJoin);
      onClearInitial();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenStartModal, initialStreamToJoin]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // Apply low-bandwidth bitrate limits on WebRTC senders
  const tuneVideoSender = async (pc: RTCPeerConnection, saver: boolean) => {
    try {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (!sender) return;
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = saver ? 450_000 : 1_600_000;
      params.encodings[0].maxFramerate = saver ? 15 : 30;
      await sender.setParameters(params);
    } catch {
      // Some mobile browsers ignore setParameters constraints gracefully
    }
  };

  // WebSocket signaling handlers for both Host & Viewer
  useEffect(() => {
    const unsub = signaling.subscribe(async (msg) => {
      switch (msg.type) {
        case 'stream:started': {
          setHostedStreamId(msg.streamId);
          setIsHosting(true);
          setViewerCount(0);
          setChatMessages([]);
          window.AndroidMediaProjection?.startCapture?.(msg.streamId);
          break;
        }

        case 'stream:joined': {
          if (msg.streamId === watchingStream?.id) {
            setViewerCount(Number(msg.viewerCount || 0));
            setChatMessages(Array.isArray(msg.recentChat) ? msg.recentChat : []);
          }
          break;
        }

        case 'stream:viewers': {
          if (msg.streamId === activeStreamId) {
            setViewerCount(Number(msg.viewerCount || 0));
          }
          break;
        }

        case 'stream:chat': {
          if (msg.streamId === activeStreamId && msg.message) {
            setChatMessages((prev) =>
              prev.some((m) => m.id === msg.message.id) ? prev : [...prev.slice(-79), msg.message]
            );
          }
          break;
        }

        case 'stream:ended': {
          if (msg.streamId === watchingStream?.id) {
            setViewerStatus('ended');
            closeViewerConnection();
          }
          break;
        }

        // HOST: a new viewer joined without any invite code -> create offer
        case 'webrtc:viewer-joined': {
          if (!isHosting || !localStreamRef.current || msg.streamId !== hostedStreamId) return;
          const viewerPeerId = String(msg.viewerPeerId);
          setViewerCount(Number(msg.viewerCount || 0));

          const pc = new RTCPeerConnection(rtcConfigRef.current);
          hostPeersRef.current.set(viewerPeerId, pc);
          localStreamRef.current.getTracks().forEach((track) => {
            pc.addTrack(track, localStreamRef.current!);
          });
          await tuneVideoSender(pc, lowBandwidth);

          pc.onicecandidate = (e) => {
            if (e.candidate) {
              signaling.send({
                type: 'webrtc:ice',
                streamId: hostedStreamId,
                targetPeerId: viewerPeerId,
                candidate: e.candidate,
              });
            }
          };

          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              pc.close();
              hostPeersRef.current.delete(viewerPeerId);
            }
          };

          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          signaling.send({
            type: 'webrtc:offer',
            streamId: hostedStreamId,
            targetPeerId: viewerPeerId,
            sdp: offer,
          });
          break;
        }

        case 'webrtc:viewer-left': {
          const oldPc = hostPeersRef.current.get(String(msg.viewerPeerId));
          if (oldPc) {
            oldPc.close();
            hostPeersRef.current.delete(String(msg.viewerPeerId));
          }
          if (msg.streamId === hostedStreamId) {
            setViewerCount(Number(msg.viewerCount || 0));
          }
          break;
        }

        // VIEWER: received SDP offer from host
        case 'webrtc:offer': {
          if (!watchingStream || msg.streamId !== watchingStream.id) return;
          closeViewerConnection();
          setViewerStatus('connecting');

          const pc = new RTCPeerConnection(rtcConfigRef.current);
          viewerPcRef.current = pc;

          pc.ontrack = (event) => {
            const [remoteStream] = event.streams;
            if (remoteVideoRef.current && remoteStream) {
              remoteVideoRef.current.srcObject = remoteStream;
              remoteVideoRef.current.play().catch(() => {});
            }
            setViewerStatus('connected');
          };

          pc.onicecandidate = (e) => {
            if (e.candidate) {
              signaling.send({
                type: 'webrtc:ice',
                streamId: watchingStream.id,
                targetPeerId: msg.fromPeerId,
                candidate: e.candidate,
              });
            }
          };

          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          signaling.send({
            type: 'webrtc:answer',
            streamId: watchingStream.id,
            targetPeerId: msg.fromPeerId,
            sdp: answer,
          });
          break;
        }

        // HOST: received SDP answer from viewer
        case 'webrtc:answer': {
          const pc = hostPeersRef.current.get(String(msg.fromPeerId));
          if (pc && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          }
          break;
        }

        // BOTH: received ICE candidate
        case 'webrtc:ice': {
          if (!msg.candidate) return;
          const candidate = new RTCIceCandidate(msg.candidate);
          if (isHosting) {
            const pc = hostPeersRef.current.get(String(msg.fromPeerId));
            if (pc) await pc.addIceCandidate(candidate).catch(() => {});
          } else if (viewerPcRef.current) {
            await viewerPcRef.current.addIceCandidate(candidate).catch(() => {});
          }
          break;
        }

        default:
          break;
      }
    });

    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHosting, hostedStreamId, watchingStream, activeStreamId, lowBandwidth]);

  // Attach local video preview whenever hosting starts
  useEffect(() => {
    if (isHosting && localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play().catch(() => {});
    }
  }, [isHosting, hostedStreamId]);

  const closeViewerConnection = () => {
    if (viewerPcRef.current) {
      viewerPcRef.current.close();
      viewerPcRef.current = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  };

  const captureThumbnail = (videoEl: HTMLVideoElement | null): string => {
    try {
      if (!videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return '';
      const canvas = document.createElement('canvas');
      const maxW = 360;
      const scale = Math.min(1, maxW / videoEl.videoWidth);
      canvas.width = Math.max(1, Math.round(videoEl.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(videoEl.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.65);
    } catch {
      return '';
    }
  };

  const startAutoRecorder = (mediaStream: MediaStream) => {
    recordedChunksRef.current = [];
    recordedBytesRef.current = 0;
    recordStartedAtRef.current = Date.now();
    if (typeof MediaRecorder === 'undefined') return;

    const candidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ];
    const mimeType = candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
    try {
      const recorder = new MediaRecorder(mediaStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: lowBandwidth ? 380_000 : 650_000,
        audioBitsPerSecond: 64_000,
      });
      const MAX_BYTES = 6 * 1024 * 1024; // Cap ~6MB raw so upload stays safe & RAM light
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push({ blob: ev.data, size: ev.data.size });
          recordedBytesRef.current += ev.data.size;
          while (recordedBytesRef.current > MAX_BYTES && recordedChunksRef.current.length > 1) {
            const removed = recordedChunksRef.current.shift();
            if (removed) recordedBytesRef.current -= removed.size;
          }
        }
      };
      recorder.start(3000);
      recorderRef.current = recorder;
    } catch {
      recorderRef.current = null;
    }
  };

  const finalizeAndSaveReplay = async (thumb: string, durationSec: number) => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (!recorder) return;

    await new Promise<void>((resolve) => {
      if (recorder.state === 'inactive') {
        resolve();
        return;
      }
      recorder.onstop = () => resolve();
      try {
        recorder.stop();
      } catch {
        resolve();
      }
    });

    const chunks = recordedChunksRef.current.map((c) => c.blob);
    recordedChunksRef.current = [];
    recordedBytesRef.current = 0;
    if (chunks.length === 0) return;

    const mime = recorder.mimeType?.split(';')[0] || 'video/webm';
    const safeMime = mime === 'video/mp4' ? 'video/mp4' : 'video/webm';
    const blob = new Blob(chunks, { type: safeMime });
    if (blob.size < 4000) return;

    setSavingReplay(true);
    setReplayNotice('Saving live highlight / marudio…');
    try {
      const dataUrl = await fileToDataUrl(blob);
      const uploaded = await uploadMediaToServer(dataUrl, safeMime);
      const replayId = `rep_${Date.now()}`;
      const newReplay: LiveReplay = {
        id: replayId,
        hostUid: currentUser?.uid || `guest_${Date.now()}`,
        hostName: currentUser?.displayName || 'Guest Streamer',
        hostAvatar: currentUser?.photoUrl || '',
        hostTeamName: currentUser?.teamName || '',
        hostTeamLogo: currentUser?.teamLogo || '',
        title: `${streamMetaRef.current.title || `${streamMetaRef.current.game} Live`} (Replay)`.slice(0, 100),
        game: streamMetaRef.current.game || 'eFootball',
        videoUrl: uploaded.url,
        thumbnailUrl: thumb,
        durationSec: Math.max(1, Math.min(7200, Math.round(durationSec))),
        viewsCount: 0,
        createdAt: new Date().toISOString(),
      };

      if (isSignedIn && currentUser?.uid) {
        const { id: _id, ...payload } = newReplay;
        await setDoc(doc(db, 'replays', replayId), {
          ...payload,
          createdAt: serverTimestamp(),
        }).catch(() => {});
        signaling.send({ type: 'replay:new' });
        setReplayNotice('Highlight imehifadhiwa kwenye Highlights & Marudio!');
      } else {
        setReplayNotice('Highlight saved for this session. Sign in to publish to everyone!');
      }
      onReplayAdded(newReplay);
      setTimeout(() => setReplayNotice(''), 5000);
    } catch {
      setReplayNotice('Could not save replay automatically (you can upload a clip below).');
      setTimeout(() => setReplayNotice(''), 5000);
    } finally {
      setSavingReplay(false);
    }
  };

  const stopHosting = () => {
    const thumb = captureThumbnail(localVideoRef.current);
    const elapsedSec = recordStartedAtRef.current
      ? (Date.now() - recordStartedAtRef.current) / 1000
      : 0;
    const hadRecorder = Boolean(recorderRef.current);

    if (hostedStreamId) {
      signaling.send({ type: 'stream:stop', streamId: hostedStreamId });
    }
    window.AndroidMediaProjection?.stopCapture?.();
    for (const pc of hostPeersRef.current.values()) {
      pc.close();
    }
    hostPeersRef.current.clear();

    const finishStop = () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = null;
      }
      setIsHosting(false);
      setHostedStreamId(null);
      setViewerCount(0);
      setChatMessages([]);
    };

    if (hadRecorder) {
      void finalizeAndSaveReplay(thumb, elapsedSec).finally(finishStop);
    } else {
      finishStop();
    }
  };

  const startBroadcast = async (mode: 'screen' | 'camera') => {
    setCaptureError('');
    try {
      let mediaStream: MediaStream;
      if (mode === 'screen') {
        if (window.AndroidMediaProjection?.isAvailable?.() && window.AndroidMediaProjection.startCapture) {
          const finalTitle = streamTitle.trim() || `${streamGame} Live Gameplay`;
          const nativeStreamId = `live_${Date.now()}`;
          streamMetaRef.current = { title: finalTitle, game: streamGame };
          setShowStartModal(false);
          setWatchingStream(null);
          closeViewerConnection();
          signaling.send({
            type: 'stream:start',
            streamId: nativeStreamId,
            hostUid: currentUser?.uid || `guest_${Date.now()}`,
            hostName: currentUser?.displayName || 'Android Streamer',
            hostAvatar: currentUser?.photoUrl || '',
            title: finalTitle,
            game: streamGame,
            lowBandwidth,
          });
          window.AndroidMediaProjection.startCapture(
            nativeStreamId,
            wsUrl(),
            currentUser?.displayName || 'Android Streamer',
            streamGame
          );
          return;
        }
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error(
            'Screen capture requires Android Chrome / desktop browser or the native E_ LIVE TV Android MediaProjection app. You can also stream with Camera below.'
          );
        }
        mediaStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            width: { ideal: lowBandwidth ? 960 : 1280 },
            height: { ideal: lowBandwidth ? 540 : 720 },
            frameRate: { ideal: lowBandwidth ? 15 : 30 },
          },
          audio: true,
        });
      } else {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: lowBandwidth ? 640 : 1280 },
            height: { ideal: lowBandwidth ? 360 : 720 },
            frameRate: { ideal: lowBandwidth ? 15 : 24 },
          },
          audio: true,
        });
      }

      const finalTitle = streamTitle.trim() || `${streamGame} Live Gameplay`;
      streamMetaRef.current = { title: finalTitle, game: streamGame };

      const [videoTrack] = mediaStream.getVideoTracks();
      if (videoTrack) {
        videoTrack.onended = () => stopHosting();
      }

      localStreamRef.current = mediaStream;
      startAutoRecorder(mediaStream);
      setShowStartModal(false);
      setWatchingStream(null);
      closeViewerConnection();

      signaling.send({
        type: 'stream:start',
        hostUid: currentUser?.uid || `guest_${Date.now()}`,
        hostName: currentUser?.displayName || 'Guest Streamer',
        hostAvatar: currentUser?.photoUrl || '',
        title: finalTitle,
        game: streamGame,
        lowBandwidth,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to start capture.';
      setCaptureError(msg);
    }
  };

  const joinStream = (stream: LiveStream) => {
    if (isHosting) stopHosting();
    closeViewerConnection();
    setWatchingStream(stream);
    setViewerStatus('connecting');
    setViewerCount(stream.viewerCount);
    setChatMessages([]);
    signaling.send({ type: 'stream:join', streamId: stream.id });
  };

  const leaveWatching = () => {
    if (watchingStream) {
      signaling.send({ type: 'stream:leave', streamId: watchingStream.id });
    }
    closeViewerConnection();
    setWatchingStream(null);
    setViewerStatus('idle');
    setChatMessages([]);
  };

  const sendStreamChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStreamId || !chatDraft.trim()) return;
    signaling.send({
      type: 'stream:chat',
      streamId: activeStreamId,
      senderName: currentUser?.displayName || 'Guest Viewer',
      senderAvatar: currentUser?.photoUrl || '',
      text: chatDraft.trim(),
    });
    setChatDraft('');
  };

  const filteredStreams =
    selectedGame === 'All' ? streams : streams.filter((s) => s.game === selectedGame);

  // Active Room View (Hosting or Watching)
  if (isHosting || watchingStream) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-8 stadium-card rounded-2xl overflow-hidden flex flex-col">
            <div className="relative bg-black aspect-video w-full flex items-center justify-center">
              {isHosting ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  controls
                  className="w-full h-full object-contain bg-black"
                />
              )}

              <div className="absolute top-3 left-3 flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-extrabold text-white">
                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  {isHosting ? 'BROADCASTING' : viewerStatus === 'ended' ? 'ENDED' : 'LIVE'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-xs font-bold text-yellow-300 tabular-nums">
                  <Eye className="w-3.5 h-3.5" />
                  {formatViewerCount(viewerCount)}
                </span>
              </div>

              {!isHosting && viewerStatus === 'connecting' ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-center p-4">
                  <Radio className="w-8 h-8 text-yellow-400 mb-2" />
                  <p className="text-sm font-bold text-white">Connecting WebRTC stream…</p>
                  <p className="text-xs text-sky-200 mt-1">Direct peer connection — no invite code required</p>
                </div>
              ) : null}

              {!isHosting && viewerStatus === 'ended' ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-center p-4">
                  <p className="text-base font-extrabold text-yellow-400">Live Imeisha — Stream Ended</p>
                  <p className="text-xs text-slate-300 mt-1">
                    Tazama marudio (highlights) za mechi zilizopita hapa chini.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        leaveWatching();
                        setTimeout(() => highlightsRef.current?.scrollIntoView({ behavior: 'smooth' }), 150);
                      }}
                      className="gold-action rounded-xl px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <Film className="w-4 h-4" />
                      Watch Highlights
                    </button>
                    <button
                      type="button"
                      onClick={leaveWatching}
                      className="rounded-xl border border-sky-400/40 bg-slate-900 px-4 py-2 text-xs font-bold text-white"
                    >
                      Back to Live
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <AvatarImage
                  src={isHosting ? currentUser?.photoUrl : watchingStream?.hostAvatar}
                  name={isHosting ? currentUser?.displayName || 'You' : watchingStream?.hostName || 'Streamer'}
                  size={44}
                  className="ring-2 ring-yellow-400/70"
                />
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-white truncate">
                    {isHosting ? streamTitle || `${streamGame} Live Gameplay` : watchingStream?.title}
                  </h2>
                  <p className="text-xs text-sky-200 truncate">
                    {isHosting ? currentUser?.displayName || 'Guest Streamer' : watchingStream?.hostName} ·{' '}
                    {isHosting ? streamGame : watchingStream?.game}
                    {lowBandwidth || watchingStream?.lowBandwidth ? ' · Data Saver' : ''}
                  </p>
                </div>
              </div>

              {isHosting ? (
                <button
                  type="button"
                  onClick={stopHosting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2.5 text-xs font-extrabold text-white"
                >
                  <StopCircle className="w-4 h-4" />
                  Stop Live
                </button>
              ) : (
                <button
                  type="button"
                  onClick={leaveWatching}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/40 bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-bold text-white"
                >
                  <X className="w-4 h-4" />
                  Leave
                </button>
              )}
            </div>
          </div>

          {/* Live Stream Chat */}
          <aside className="lg:col-span-4 navy-panel rounded-2xl flex flex-col max-h-[520px] min-h-[340px]">
            <div className="px-4 py-3 border-b border-sky-500/30 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-yellow-400 tracking-wide">Live Stream Chat</h3>
              <span className="text-[11px] font-semibold text-sky-200 tabular-nums">
                {viewerCount} watching
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {chatMessages.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">
                  No messages yet. Say hello to the streamer!
                </p>
              ) : null}
              {chatMessages.map((msg) => (
                <div key={msg.id} className="flex items-start gap-2">
                  <AvatarImage src={msg.senderAvatar} name={msg.senderName} size={26} />
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-bold text-yellow-300 mr-1.5">{msg.senderName}</span>
                    <span className="text-xs text-slate-100 break-words">{msg.text}</span>
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={sendStreamChat} className="p-2.5 border-t border-sky-500/30 flex items-center gap-2">
              <input
                type="text"
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                placeholder="Write a live comment…"
                maxLength={400}
                className="flex-1 min-w-0 rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
              />
              <button
                type="submit"
                className="gold-action rounded-xl p-2.5 shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Send comment"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="stadium-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1
            className="text-2xl sm:text-3xl font-extrabold italic text-yellow-400 tracking-wide"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            LIVE GAMING ARENA
          </h1>
          <p className="text-xs sm:text-sm text-sky-100 mt-1">
            Share your screen with Android MediaProjection / WebRTC. Anyone can join and watch without invite codes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowStartModal(true)}
          className="gold-action rounded-xl px-5 py-3 text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <MonitorUp className="w-4 h-4" />
          Start Live Screen Share
        </button>
      </div>

      {/* Game Category Filters */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {['All', ...SUPPORTED_GAMES].map((game) => (
          <button
            key={game}
            type="button"
            onClick={() => setSelectedGame(game)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              selectedGame === game
                ? 'bg-yellow-400 text-slate-950'
                : 'bg-[#08193d] text-sky-100 border border-sky-500/30 hover:border-sky-400'
            }`}
          >
            {game}
          </button>
        ))}
      </div>

      {/* Live Stream Grid */}
      {filteredStreams.length === 0 ? (
        <div className="navy-panel rounded-2xl p-8 text-center flex flex-col items-center">
          <Gamepad2 className="w-12 h-12 text-sky-400 mb-3" />
          <h3 className="text-lg font-extrabold text-white">No Live Streams in {selectedGame}</h3>
          <p className="text-xs text-slate-300 mt-1 max-w-md">
            Be the first to go live with eFootball, EA Sports FC 27, or Bus Simulator Multiplayer. Viewers join instantly with one tap.
          </p>
          <button
            type="button"
            onClick={() => setShowStartModal(true)}
            className="mt-4 gold-action rounded-xl px-5 py-2.5 text-sm font-extrabold inline-flex items-center gap-2"
          >
            <Radio className="w-4 h-4" />
            Go Live Now
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredStreams.map((stream) => (
            <button
              key={stream.id}
              type="button"
              onClick={() => joinStream(stream)}
              className="navy-panel rounded-2xl overflow-hidden text-left hover:border-yellow-400 transition-colors flex flex-col"
            >
              <div className="relative aspect-video bg-gradient-to-br from-[#0c2b6b] via-[#071636] to-[#020817] flex flex-col items-center justify-center p-4">
                <Gamepad2 className="w-12 h-12 text-sky-400/70 mb-2" />
                <span className="text-xs font-extrabold text-yellow-300 tracking-wide">{stream.game}</span>
                <span className="absolute top-2.5 left-2.5 rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                  LIVE
                </span>
                <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                  <Users className="w-3 h-3 text-yellow-400" />
                  {formatViewerCount(stream.viewerCount)}
                </span>
                {stream.lowBandwidth ? (
                  <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-sky-950/90 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                    <WifiLow className="w-3 h-3" /> Low Data
                  </span>
                ) : null}
              </div>
              <div className="p-3.5 flex items-center gap-3">
                <AvatarImage src={stream.hostAvatar} name={stream.hostName} size={40} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-extrabold text-white truncate">{stream.title}</h3>
                  <p className="text-xs text-sky-300 truncate">{stream.hostName}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {replayNotice ? (
        <div className="rounded-xl border border-emerald-500/50 bg-emerald-950/70 px-4 py-2.5 text-xs font-bold text-emerald-200">
          {replayNotice}
        </div>
      ) : null}

      {/* HIGHLIGHTS & MARUDIO (Replays saved after live ends or uploaded) */}
      <section ref={highlightsRef} className="navy-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-5 h-5 text-[#ffd600] shrink-0" />
            <div className="min-w-0">
              <h2
                className="text-xl sm:text-2xl font-extrabold italic text-[#ffd600] leading-none"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                HIGHLIGHTS &amp; MARUDIO
              </h2>
              <p className="text-[11px] text-sky-200 mt-0.5">
                Live ikimalizika, marudio huhifadhiwa hapa moja kwa moja.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!isSignedIn) {
                onRequestSignIn();
                return;
              }
              setUploadError('');
              setUploadGame(selectedGame === 'All' ? 'eFootball' : selectedGame);
              setShowUploadReplay(true);
            }}
            className="blue-action rounded-xl px-3.5 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Highlight
          </button>
        </div>

        {(() => {
          const filteredReplays =
            selectedGame === 'All' ? replays : replays.filter((r) => r.game === selectedGame);
          if (filteredReplays.length === 0) {
            return (
              <div className="rounded-xl bg-slate-950/60 border border-sky-500/25 p-6 text-center text-xs text-slate-300">
                Hakuna marudio bado kwa {selectedGame}. Anza live — ikimalizika itahifadhiwa hapa, au pakia kipande cha video ya highlight.
              </div>
            );
          }
          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredReplays.map((rep) => {
                const canDelete = isAdmin || (currentUser?.uid && rep.hostUid === currentUser.uid);
                return (
                  <div
                    key={rep.id}
                    className="rounded-2xl bg-[#04143a] border border-sky-500/35 overflow-hidden flex flex-col hover:border-[#ffd600] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setWatchingReplay(rep);
                        onReplayViewed(rep.id);
                        if (isSignedIn) {
                          updateDoc(doc(db, 'replays', rep.id), {
                            viewsCount: increment(1),
                          }).catch(() => {});
                        }
                      }}
                      className="relative aspect-video bg-gradient-to-br from-[#0c2b6b] to-[#020817] w-full flex items-center justify-center group overflow-hidden"
                    >
                      {rep.thumbnailUrl && isSafeMediaUrl(rep.thumbnailUrl) ? (
                        <img
                          src={rep.thumbnailUrl}
                          alt={rep.title}
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-10 h-10 text-sky-400/50" />
                      )}
                      <div className="absolute inset-0 bg-black/30 group-hover:bg-black/15 transition-colors flex items-center justify-center">
                        <span className="w-12 h-12 rounded-full bg-[#ffd600] text-slate-950 flex items-center justify-center shadow-lg">
                          <Play className="w-6 h-6 fill-slate-950 ml-0.5" />
                        </span>
                      </div>
                      <span className="absolute top-2 left-2 rounded bg-[#031233]/90 border border-sky-400/40 px-2 py-0.5 text-[10px] font-extrabold text-[#ffd600]">
                        REPLAY · {rep.game}
                      </span>
                      <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {formatClock(Math.floor(rep.durationSec / 60), rep.durationSec % 60)}
                      </span>
                    </button>

                    <div className="p-3 flex items-center gap-2.5">
                      <AvatarImage src={rep.hostAvatar} name={rep.hostName} size={36} />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-xs font-extrabold text-white truncate">{rep.title}</h3>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-sky-200 min-w-0">
                          {rep.hostTeamLogo || rep.hostTeamName ? (
                            <span className="inline-flex items-center gap-1 shrink-0">
                              <TeamCrest
                                name={rep.hostTeamName || rep.hostName}
                                shortName={(rep.hostTeamName || 'FC').slice(0, 3).toUpperCase()}
                                logo={rep.hostTeamLogo || ''}
                                color="#2563eb"
                                size={16}
                              />
                              {rep.hostTeamName ? (
                                <span className="font-bold text-[#ffd600] truncate max-w-[70px]">
                                  {rep.hostTeamName}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                          <span className="truncate">{rep.hostName}</span>
                          <span>· {formatViewerCount(rep.viewsCount)} views</span>
                          <span>· {formatRelativeTime(rep.createdAt)}</span>
                        </div>
                      </div>
                      {canDelete ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteDoc(doc(db, 'replays', rep.id)).catch(() => {});
                            onReplayDeleted(rep.id);
                          }}
                          className="p-1.5 rounded-lg bg-red-950/70 text-red-300 border border-red-500/30 shrink-0"
                          aria-label="Delete highlight"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>

      {/* Replay Video Player Modal */}
      {watchingReplay ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3">
          <div className="navy-panel w-full max-w-3xl rounded-3xl overflow-hidden">
            <div className="relative bg-black aspect-video w-full">
              {isSafeMediaUrl(watchingReplay.videoUrl) ? (
                <video
                  src={watchingReplay.videoUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-300">
                  Invalid replay media URL.
                </div>
              )}
              <button
                type="button"
                onClick={() => setWatchingReplay(null)}
                className="absolute top-3 right-3 p-2 rounded-full bg-black/75 text-white hover:text-[#ffd600]"
                aria-label="Close replay player"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <AvatarImage src={watchingReplay.hostAvatar} name={watchingReplay.hostName} size={42} />
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-white truncate">{watchingReplay.title}</h3>
                  <div className="flex items-center gap-2 text-xs text-sky-200 mt-0.5">
                    {watchingReplay.hostTeamLogo || watchingReplay.hostTeamName ? (
                      <span className="inline-flex items-center gap-1">
                        <TeamCrest
                          name={watchingReplay.hostTeamName || watchingReplay.hostName}
                          shortName={(watchingReplay.hostTeamName || 'FC').slice(0, 3).toUpperCase()}
                          logo={watchingReplay.hostTeamLogo || ''}
                          color="#2563eb"
                          size={18}
                        />
                        <span className="font-bold text-[#ffd600]">
                          {watchingReplay.hostTeamName}
                        </span>
                      </span>
                    ) : null}
                    <span>{watchingReplay.hostName}</span>
                    <span>· {watchingReplay.game}</span>
                  </div>
                </div>
              </div>
              <span className="text-xs font-bold text-[#ffd600] tabular-nums shrink-0">
                {formatViewerCount(watchingReplay.viewsCount)} views
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Upload Highlight Modal */}
      {showUploadReplay ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!uploadFile) {
                setUploadError('Choose a short video clip first (MP4 or WebM, max 8MB).');
                return;
              }
              if (uploadFile.size > 8 * 1024 * 1024) {
                setUploadError('Video file exceeds 8MB limit for low-data mobile playback.');
                return;
              }
              setUploadingReplay(true);
              setUploadError('');
              try {
                const dataUrl = await fileToDataUrl(uploadFile);
                const uploaded = await uploadMediaToServer(dataUrl, uploadFile.type || 'video/mp4');
                const replayId = `rep_${Date.now()}`;
                const replay: LiveReplay = {
                  id: replayId,
                  hostUid: currentUser?.uid || `user_${Date.now()}`,
                  hostName: currentUser?.displayName || 'Player',
                  hostAvatar: currentUser?.photoUrl || '',
                  hostTeamName: currentUser?.teamName || '',
                  hostTeamLogo: currentUser?.teamLogo || '',
                  title: (uploadTitle.trim() || `${uploadGame} Highlight`).slice(0, 100),
                  game: uploadGame,
                  videoUrl: uploaded.url,
                  thumbnailUrl: '',
                  durationSec: 30,
                  viewsCount: 0,
                  createdAt: new Date().toISOString(),
                };
                if (isSignedIn && currentUser?.uid) {
                  const { id: _id, ...payload } = replay;
                  await setDoc(doc(db, 'replays', replayId), {
                    ...payload,
                    createdAt: serverTimestamp(),
                  });
                  signaling.send({ type: 'replay:new' });
                }
                onReplayAdded(replay);
                setShowUploadReplay(false);
                setUploadTitle('');
                setUploadFile(null);
                setReplayNotice('Highlight imepakiwa!');
                setTimeout(() => setReplayNotice(''), 4000);
              } catch (err: unknown) {
                setUploadError(err instanceof Error ? err.message : 'Upload failed.');
              } finally {
                setUploadingReplay(false);
              }
            }}
            className="navy-panel w-full max-w-md rounded-3xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2
                className="text-xl font-extrabold italic text-[#ffd600]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                UPLOAD HIGHLIGHT
              </h2>
              <button
                type="button"
                onClick={() => setShowUploadReplay(false)}
                className="p-2 rounded-full bg-slate-900 text-slate-300"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              placeholder="Highlight title (e.g. Last minute winner!)"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              maxLength={100}
              className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-sm text-white"
            />
            <select
              value={uploadGame}
              onChange={(e) => setUploadGame(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-sm text-white"
            >
              {SUPPORTED_GAMES.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
            <input
              type="file"
              accept="video/mp4,video/webm"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-sky-200 file:mr-3 file:rounded-lg file:border-0 file:bg-sky-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white"
            />
            {uploadError ? <p className="text-xs text-red-300 font-semibold">{uploadError}</p> : null}
            <button
              type="submit"
              disabled={uploadingReplay}
              className="w-full gold-action rounded-xl py-2.5 text-xs font-extrabold disabled:opacity-60"
            >
              {uploadingReplay ? 'Uploading…' : 'Publish Highlight'}
            </button>
          </form>
        </div>
      ) : null}

      {savingReplay ? (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#061844] border border-[#ffd600] px-4 py-2 text-xs font-extrabold text-[#ffd600] shadow-xl">
          Saving live highlight replay…
        </div>
      ) : null}

      {/* Start Live Modal */}
      {showStartModal ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-3">
          <div className="navy-panel w-full max-w-md rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2
                className="text-2xl font-extrabold italic text-yellow-400"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                START LIVE STREAM
              </h2>
              <button
                type="button"
                onClick={() => setShowStartModal(false)}
                className="p-2 rounded-full bg-slate-900 text-slate-300 hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-sky-200 mb-1">Stream Title</label>
                <input
                  type="text"
                  value={streamTitle}
                  onChange={(e) => setStreamTitle(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. eFootball Division 1 Ranked!"
                  className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-yellow-400"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-sky-200 mb-1">Game Category</label>
                <select
                  value={streamGame}
                  onChange={(e) => setStreamGame(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                >
                  {SUPPORTED_GAMES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between rounded-xl bg-slate-950/70 border border-sky-500/30 px-3.5 py-3 cursor-pointer">
                <div>
                  <span className="block text-xs font-bold text-white">Low Data Saver (3GB RAM)</span>
                  <span className="block text-[11px] text-slate-400">
                    Caps stream to 540p · 15fps · 450kbps
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={lowBandwidth}
                  onChange={(e) => setLowBandwidth(e.target.checked)}
                  className="w-5 h-5 accent-yellow-400"
                />
              </label>

              {captureError ? (
                <div className="rounded-xl border border-red-500/50 bg-red-950/60 p-3 text-xs text-red-200">
                  {captureError}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => startBroadcast('screen')}
                className="gold-action rounded-xl py-3 text-sm font-extrabold inline-flex items-center justify-center gap-2"
              >
                <MonitorUp className="w-4 h-4" />
                Share Game Screen (WebRTC)
              </button>
              <button
                type="button"
                onClick={() => startBroadcast('camera')}
                className="blue-action rounded-xl py-3 text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                Stream with Camera (Mobile Fallback)
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
