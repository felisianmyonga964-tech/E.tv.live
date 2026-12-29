import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Mic,
  Send,
  Square,
  Users,
  Video,
} from 'lucide-react';
import { ChatMessage, ChatThread, UserProfile } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { signaling } from '../lib/wsClient';
import {
  compressImageFile,
  fileToDataUrl,
  formatRelativeTime,
  isSafeMediaUrl,
  uploadMediaToServer,
} from '../lib/mediaUtils';
import { AvatarImage } from './BrandMark';

interface ChatViewProps {
  threads: ChatThread[];
  currentUser: UserProfile | null;
  authReady: boolean;
  isSignedIn: boolean;
  dataSaver: boolean;
  onRequestSignIn: () => void;
  onUnreadReset: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  threads,
  currentUser,
  authReady,
  isSignedIn,
  dataSaver,
  onRequestSignIn,
  onUnreadReset,
}) => {
  const [activeTab, setActiveTab] = useState<'public' | 'private'>('public');
  const [selectedThread, setSelectedThread] = useState<ChatThread | null>(threads[0] || null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [directoryUsers, setDirectoryUsers] = useState<UserProfile[]>([]);
  const [privateThreads, setPrivateThreads] = useState<ChatThread[]>([]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordIntervalRef = useRef<number | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const activeThreadId = selectedThread?.id || 'public-global';

  useEffect(() => {
    onUnreadReset();
  }, [onUnreadReset]);

  // Load community directory for starting private DMs
  useEffect(() => {
    if (!authReady || !isSignedIn) return;
    getDocs(query(collection(db, 'users'), limit(30)))
      .then((snap) => {
        const list = snap.docs
          .map((d) => d.data() as UserProfile)
          .filter((u) => u.uid !== currentUser?.uid);
        setDirectoryUsers(list);
      })
      .catch(() => {});
  }, [authReady, isSignedIn, currentUser?.uid]);

  // Listen to WebSocket live chat messages for instant multi-user delivery
  useEffect(() => {
    signaling.send({ type: 'chat:join', chatId: activeThreadId });
    const unsub = signaling.subscribe((msg) => {
      if (msg.type === 'chat:message' && msg.chatId === activeThreadId && msg.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === msg.message.id) ? prev : [...prev.slice(-99), msg.message]
        );
      }
    });
    return unsub;
  }, [activeThreadId]);

  // Sync Firestore message history for selected thread
  useEffect(() => {
    setMessages([]);
    if (!authReady) return;
    const isPrivate = selectedThread?.type === 'private';
    if (isPrivate && !isSignedIn) return;

    const path = `chats/${activeThreadId}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((d) => {
          const data = d.data();
          const created = data.createdAt?.toDate
            ? data.createdAt.toDate().toISOString()
            : typeof data.createdAt === 'string'
              ? data.createdAt
              : new Date().toISOString();
          return {
            id: d.id,
            senderUid: data.senderUid,
            senderName: data.senderName,
            senderAvatar: data.senderAvatar,
            messageType: data.messageType || 'text',
            text: data.text || '',
            mediaUrl: data.mediaUrl,
            mimeType: data.mimeType,
            durationSec: data.durationSec,
            createdAt: created,
          } as ChatMessage;
        });
        setMessages(docs);
      },
      () => {
        // Thread may not exist in Firestore yet — WebSocket still works seamlessly
      }
    );
    return unsub;
  }, [authReady, isSignedIn, activeThreadId, selectedThread?.type]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const dispatchMessage = async (
    payload: Omit<ChatMessage, 'id' | 'createdAt' | 'senderUid' | 'senderName' | 'senderAvatar'>
  ) => {
    const id = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const senderUid = currentUser?.uid || signaling.peerId || `guest_${Date.now()}`;
    const senderName = currentUser?.displayName || 'Guest Player';
    const senderAvatar = currentUser?.photoUrl || '';
    const message: ChatMessage = {
      id,
      senderUid,
      senderName,
      senderAvatar,
      messageType: payload.messageType,
      text: payload.text.slice(0, 1200),
      ...(payload.mediaUrl ? { mediaUrl: payload.mediaUrl } : {}),
      ...(payload.mimeType ? { mimeType: payload.mimeType } : {}),
      ...(payload.durationSec !== undefined ? { durationSec: payload.durationSec } : {}),
      createdAt: new Date().toISOString(),
    };

    // Broadcast instantly via WebSocket
    signaling.send({ type: 'chat:message', chatId: activeThreadId, message });

    // Optimistic append
    setMessages((prev) => (prev.some((m) => m.id === id) ? prev : [...prev.slice(-99), message]));

    // Persist in Firestore if authenticated
    if (isSignedIn && currentUser) {
      try {
        await setDoc(doc(db, 'chats', activeThreadId, 'messages', id), {
          senderUid: currentUser.uid,
          senderName: currentUser.displayName,
          senderAvatar: currentUser.photoUrl || '',
          messageType: message.messageType,
          text: message.text,
          ...(message.mediaUrl ? { mediaUrl: message.mediaUrl } : {}),
          ...(message.mimeType ? { mimeType: message.mimeType } : {}),
          ...(message.durationSec !== undefined ? { durationSec: message.durationSec } : {}),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `chats/${activeThreadId}/messages/${id}`);
      }
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const text = draft.trim();
    setDraft('');
    await dispatchMessage({ messageType: 'text', text });
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploading(true);
    try {
      const compressed = await compressImageFile(file, dataSaver ? 640 : 1080, dataSaver ? 0.6 : 0.78);
      const uploaded = await uploadMediaToServer(compressed, 'image/jpeg');
      await dispatchMessage({
        messageType: 'image',
        text: file.name.slice(0, 80),
        mediaUrl: uploaded.url,
        mimeType: uploaded.mimeType,
      });
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleVideoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    if (file.size > 9.5 * 1024 * 1024) {
      setUploadError('Please choose a short video clip under 9.5 MB for low-data mobile chat.');
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      const uploaded = await uploadMediaToServer(dataUrl, file.type || 'video/mp4');
      await dispatchMessage({
        messageType: 'video',
        text: 'Video clip',
        mediaUrl: uploaded.url,
        mimeType: uploaded.mimeType,
      });
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const toggleVoiceRecording = async () => {
    setUploadError('');
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      if (recordIntervalRef.current) window.clearInterval(recordIntervalRef.current);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      recordChunksRef.current = [];
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      const startTime = Date.now();
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
        const blob = new Blob(recordChunksRef.current, { type: mime });
        setUploading(true);
        try {
          const dataUrl = await fileToDataUrl(blob);
          const uploaded = await uploadMediaToServer(dataUrl, mime);
          await dispatchMessage({
            messageType: 'audio',
            text: `Voice note (${durationSec}s)`,
            mediaUrl: uploaded.url,
            mimeType: uploaded.mimeType,
            durationSec,
          });
        } catch (err: unknown) {
          setUploadError(err instanceof Error ? err.message : 'Voice note upload failed.');
        } finally {
          setUploading(false);
          setRecordSeconds(0);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      recordIntervalRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setUploadError('Microphone permission is needed to record voice notes.');
    }
  };

  const openPrivateChat = async (target: UserProfile) => {
    if (!currentUser) {
      onRequestSignIn();
      return;
    }
    const pair = [currentUser.uid, target.uid].sort();
    const dmId = `dm_${pair[0].slice(0, 14)}_${pair[1].slice(0, 14)}`;
    const thread: ChatThread = {
      id: dmId,
      type: 'private',
      title: target.displayName,
      category: `@${target.username}`,
      participantIds: pair,
    };

    try {
      await setDoc(
        doc(db, 'chats', dmId),
        {
          type: 'private',
          title: target.displayName,
          category: `@${target.username}`,
          participantIds: pair,
          lastMessage: 'Private conversation started',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Fall back to direct live room if offline
    }

    setPrivateThreads((prev) => (prev.some((t) => t.id === dmId) ? prev : [thread, ...prev]));
    setSelectedThread(thread);
    setMobileShowThread(true);
  };

  const visibleThreads = activeTab === 'public' ? threads : privateThreads;

  return (
    <div className="navy-panel rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[540px] max-h-[76vh]">
      {/* Channel / DM List */}
      <aside
        className={`lg:col-span-4 border-r border-sky-500/25 flex flex-col ${
          mobileShowThread ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-3 border-b border-sky-500/25 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2
              className="text-xl font-extrabold italic text-yellow-400"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              COMMUNITY CHAT
            </h2>
            <span className="text-[11px] font-semibold text-sky-300">Text · Photo · Audio · Video</span>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950/80 border border-sky-500/25">
            <button
              type="button"
              onClick={() => setActiveTab('public')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold ${
                activeTab === 'public' ? 'bg-yellow-400 text-slate-950' : 'text-sky-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Public
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('private')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold ${
                activeTab === 'private' ? 'bg-yellow-400 text-slate-950' : 'text-sky-200'
              }`}
            >
              <Lock className="w-3.5 h-3.5" /> Private DMs
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {visibleThreads.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSelectedThread(t);
                setMobileShowThread(true);
              }}
              className={`w-full rounded-xl p-3 text-left flex items-center gap-3 transition-colors ${
                activeThreadId === t.id
                  ? 'bg-sky-600/35 border border-yellow-400/70'
                  : 'hover:bg-sky-900/30 border border-transparent'
              }`}
            >
              <div className="w-10 h-10 rounded-full bg-sky-950 border border-sky-400/40 flex items-center justify-center shrink-0">
                {t.type === 'private' ? (
                  <Lock className="w-4 h-4 text-yellow-400" />
                ) : (
                  <MessageSquare className="w-4 h-4 text-yellow-400" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white truncate">{t.title}</div>
                <div className="text-[11px] text-sky-300 truncate">{t.category || t.lastMessage}</div>
              </div>
            </button>
          ))}

          {activeTab === 'private' ? (
            <div className="pt-3 mt-2 border-t border-sky-500/20 px-1 space-y-1.5">
              <div className="text-[11px] font-bold text-sky-300 px-2">Start Private Chat</div>
              {!isSignedIn ? (
                <button
                  type="button"
                  onClick={onRequestSignIn}
                  className="w-full gold-action rounded-xl py-2.5 text-xs font-extrabold"
                >
                  Sign in with Google for Private DMs
                </button>
              ) : directoryUsers.length === 0 ? (
                <p className="text-xs text-slate-400 px-2 py-2">
                  No other registered profiles yet. Invite friends to sign in!
                </p>
              ) : (
                directoryUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => openPrivateChat(u)}
                    className="w-full rounded-xl p-2 flex items-center gap-2.5 hover:bg-sky-900/30 text-left"
                  >
                    <AvatarImage src={u.photoUrl} name={u.displayName} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">{u.displayName}</div>
                      <div className="text-[11px] text-slate-400 truncate">@{u.username}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      </aside>

      {/* Active Conversation Panel */}
      <section
        className={`lg:col-span-8 flex flex-col min-h-[460px] ${
          mobileShowThread ? 'flex' : 'hidden lg:flex'
        }`}
      >
        <div className="px-3.5 py-3 border-b border-sky-500/25 flex items-center gap-2.5 bg-[#04102b]/80">
          <button
            type="button"
            onClick={() => setMobileShowThread(false)}
            className="lg:hidden p-1.5 rounded-lg bg-slate-900 text-sky-200 min-h-[38px] min-w-[38px] flex items-center justify-center"
            aria-label="Back to channels"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-extrabold text-white truncate">
              {selectedThread?.title || 'E_ LIVE TV Lobby'}
            </h3>
            <p className="text-[11px] text-sky-300 truncate">
              {selectedThread?.type === 'private'
                ? 'Private 1-on-1 encrypted-rule room'
                : selectedThread?.category || 'Public room'}
            </p>
          </div>
          {!isSignedIn ? (
            <button
              type="button"
              onClick={onRequestSignIn}
              className="rounded-lg bg-sky-600/30 border border-sky-400/40 px-2.5 py-1.5 text-[11px] font-bold text-sky-100 whitespace-nowrap"
            >
              Sign in to Save
            </button>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#020817]/60">
          {messages.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400">
              Start chatting! Send text, compressed photos, voice notes, or short video clips.
            </div>
          ) : null}

          {messages.map((msg) => {
            const mine = Boolean(
              (currentUser && msg.senderUid === currentUser.uid) ||
                (!currentUser && msg.senderUid === signaling.peerId)
            );
            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
              >
                {!mine ? (
                  <AvatarImage src={msg.senderAvatar} name={msg.senderName} size={28} />
                ) : null}
                <div
                  className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1.5 ${
                    mine
                      ? 'bg-sky-600 text-white rounded-br-sm'
                      : 'bg-[#0a1d44] border border-sky-500/30 text-slate-100 rounded-bl-sm'
                  }`}
                >
                  {!mine ? (
                    <div className="text-[11px] font-bold text-yellow-300">{msg.senderName}</div>
                  ) : null}

                  {msg.messageType === 'image' && msg.mediaUrl && isSafeMediaUrl(msg.mediaUrl) ? (
                    <img
                      src={msg.mediaUrl}
                      alt={msg.text || 'Shared photo'}
                      referrerPolicy="no-referrer"
                      className="rounded-xl max-h-60 w-auto object-cover"
                    />
                  ) : null}

                  {msg.messageType === 'video' && msg.mediaUrl && isSafeMediaUrl(msg.mediaUrl) ? (
                    <video
                      src={msg.mediaUrl}
                      controls
                      preload="metadata"
                      className="rounded-xl max-h-60 w-full bg-black"
                    />
                  ) : null}

                  {msg.messageType === 'audio' && msg.mediaUrl && isSafeMediaUrl(msg.mediaUrl) ? (
                    <audio src={msg.mediaUrl} controls preload="metadata" className="w-56 max-w-full h-9" />
                  ) : null}

                  {msg.text ? <p className="leading-relaxed break-words">{msg.text}</p> : null}
                  <div className={`text-[10px] ${mine ? 'text-sky-100/80 text-right' : 'text-slate-400'}`}>
                    {formatRelativeTime(msg.createdAt)}
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {uploadError ? (
          <div className="px-3.5 py-1.5 text-[11px] text-red-200 bg-red-950/70 border-t border-red-500/30">
            {uploadError}
          </div>
        ) : null}

        <form
          onSubmit={handleSendText}
          className="p-2.5 border-t border-sky-500/25 bg-[#04102b]/90 flex items-center gap-1.5"
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            onChange={handleImagePick}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            onChange={handleVideoPick}
            className="hidden"
          />

          <button
            type="button"
            disabled={uploading}
            onClick={() => imageInputRef.current?.click()}
            className="p-2 rounded-xl bg-slate-900 border border-sky-500/30 text-sky-300 hover:text-yellow-300 min-h-[42px] min-w-[42px] flex items-center justify-center shrink-0"
            aria-label="Send image"
          >
            <ImageIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={uploading}
            onClick={() => videoInputRef.current?.click()}
            className="p-2 rounded-xl bg-slate-900 border border-sky-500/30 text-sky-300 hover:text-yellow-300 min-h-[42px] min-w-[42px] flex items-center justify-center shrink-0"
            aria-label="Send video"
          >
            <Video className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={uploading}
            onClick={toggleVoiceRecording}
            className={`p-2 rounded-xl border min-h-[42px] min-w-[42px] flex items-center justify-center shrink-0 ${
              recording
                ? 'bg-red-600 border-red-400 text-white'
                : 'bg-slate-900 border-sky-500/30 text-sky-300 hover:text-yellow-300'
            }`}
            aria-label={recording ? 'Stop voice recording' : 'Record voice note'}
          >
            {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              recording
                ? `Recording voice… ${recordSeconds}s`
                : uploading
                  ? 'Uploading media…'
                  : 'Type a message…'
            }
            maxLength={1200}
            className="flex-1 min-w-0 rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
          />

          <button
            type="submit"
            disabled={!draft.trim() || uploading}
            className="gold-action rounded-xl p-2.5 min-h-[42px] min-w-[42px] flex items-center justify-center shrink-0 disabled:opacity-50"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </section>
    </div>
  );
};
