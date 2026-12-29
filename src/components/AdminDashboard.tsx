import React, { useEffect, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Bell,
  Calculator,
  Database,
  ImagePlus,
  Plus,
  Radio,
  Save,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  AppConfig,
  ChatThread,
  LiveStream,
  MatchItem,
  NotificationItem,
  ShowcaseStreamer,
  StandingRow,
  SUPPORTED_GAMES,
  UserProfile,
} from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { signaling } from '../lib/wsClient';
import { compressImageFile } from '../lib/mediaUtils';
import { AvatarImage } from './BrandMark';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_CHAT_THREADS,
  DEFAULT_MATCHES,
  DEFAULT_NOTIFICATIONS,
  DEFAULT_STANDINGS,
  FEATURED_SHOWCASE_STREAMERS,
} from '../data/defaults';

interface AdminDashboardProps {
  open: boolean;
  currentUserUid?: string;
  config: AppConfig;
  matches: MatchItem[];
  standings: StandingRow[];
  showcaseStreamers: ShowcaseStreamer[];
  activeStreams: LiveStream[];
  chatThreads: ChatThread[];
  notifications: NotificationItem[];
  joinedUsers: UserProfile[];
  onClose: () => void;
  onRefreshUsers: () => void;
  onConfigSaved: (cfg: AppConfig) => void;
  onMatchSaved: (match: MatchItem) => void;
  onMatchDeleted: (id: string) => void;
  onStandingSaved: (row: StandingRow) => void;
  onStandingDeleted: (id: string) => void;
  onStreamerSaved: (s: ShowcaseStreamer) => void;
  onStreamerDeleted: (id: string) => void;
  onThreadSaved: (t: ChatThread) => void;
  onThreadDeleted: (id: string) => void;
  onNotificationDeleted: (id: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  open,
  currentUserUid,
  config,
  matches,
  standings,
  showcaseStreamers,
  activeStreams,
  chatThreads,
  notifications,
  joinedUsers,
  onClose,
  onRefreshUsers,
  onConfigSaved,
  onMatchSaved,
  onMatchDeleted,
  onStandingSaved,
  onStandingDeleted,
  onStreamerSaved,
  onStreamerDeleted,
  onThreadSaved,
  onThreadDeleted,
  onNotificationDeleted,
}) => {
  const [tab, setTab] = useState<'text' | 'matches' | 'live' | 'standings' | 'chats' | 'users' | 'notify'>('text');
  const [userSearch, setUserSearch] = useState('');
  const [cfgForm, setCfgForm] = useState<AppConfig>(config);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCfgForm(config);
  }, [config]);

  // Match editor state
  const [matchDraft, setMatchDraft] = useState<MatchItem>({
    id: `match_${Date.now()}`,
    homeTeam: '',
    awayTeam: '',
    homeShort: 'HOM',
    awayShort: 'AWY',
    homeLogo: '',
    awayLogo: '',
    homeColor: '#facc15',
    awayColor: '#38bdf8',
    homeScore: 0,
    awayScore: 0,
    status: 'upcoming',
    league: 'La Liga',
    kickoffLabel: 'Today 20:00',
    minute: 0,
    second: 0,
    isFeatured: false,
    venue: 'Main Stadium',
    statsSummary: 'Possession: 50% - 50% | Shots: 0 - 0',
    predictionInfo: 'Informational outlook pending kickoff.',
    h2hSummary: 'Head-to-head history will appear here.',
  });

  // Showcase streamer editor state
  const [streamerDraft, setStreamerDraft] = useState<ShowcaseStreamer>({
    id: `sc_${Date.now()}`,
    hostName: '',
    hostAvatar: '',
    title: 'Live Gameplay',
    game: 'eFootball',
    viewerCount: 500,
  });

  // Standing editor state
  const [standingDraft, setStandingDraft] = useState<StandingRow>({
    id: `std_${Date.now()}`,
    position: standings.length + 1,
    team: '',
    shortName: 'TEM',
    logo: '',
    color: '#2563eb',
    league: 'La Liga',
    played: 0,
    won: 0,
    draw: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
  });

  // Chat channel editor state
  const [threadDraft, setThreadDraft] = useState<ChatThread>({
    id: `public_${Date.now()}`,
    type: 'public',
    title: '',
    category: 'Gaming',
    participantIds: [],
    lastMessage: 'Welcome to the room!',
  });

  // Broadcast notification state
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [notifCategory, setNotifCategory] = useState<'match' | 'live' | 'chat' | 'system'>('match');

  if (!open) return null;

  const showSuccess = (msg: string) => {
    setError('');
    setStatus(msg);
    setTimeout(() => setStatus(''), 3500);
  };

  const handleUploadToField = async (
    file: File | undefined,
    maxDim: number,
    onDone: (dataUrl: string) => void
  ) => {
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageFile(file, maxDim, 0.72);
      onDone(compressed);
      showSuccess('Image ready! Remember to click Save.');
    } catch {
      setError('Could not process that image.');
    }
  };

  const seedDefaults = async () => {
    setBusy(true);
    setError('');
    try {
      await setDoc(doc(db, 'appConfig', 'main'), {
        ...DEFAULT_APP_CONFIG,
        updatedAt: serverTimestamp(),
      });
      await Promise.all(
        DEFAULT_MATCHES.map((m) =>
          setDoc(doc(db, 'matches', m.id), { ...m, updatedAt: serverTimestamp() })
        )
      );
      await Promise.all(
        DEFAULT_STANDINGS.map((s) =>
          setDoc(doc(db, 'standings', s.id), { ...s, updatedAt: serverTimestamp() })
        )
      );
      await Promise.all(
        FEATURED_SHOWCASE_STREAMERS.map((sc) =>
          setDoc(doc(db, 'showcaseStreamers', sc.id), {
            hostName: sc.hostName,
            hostAvatar: sc.hostAvatar,
            title: sc.title,
            game: sc.game,
            viewerCount: sc.viewerCount,
            updatedAt: serverTimestamp(),
          })
        )
      );
      await Promise.all(
        DEFAULT_CHAT_THREADS.map((c) =>
          setDoc(doc(db, 'chats', c.id), { ...c, updatedAt: serverTimestamp() })
        )
      );
      await Promise.all(
        DEFAULT_NOTIFICATIONS.map((n) =>
          setDoc(doc(db, 'notifications', n.id), {
            title: n.title,
            body: n.body,
            category: n.category,
            targetUid: 'all',
            createdAt: serverTimestamp(),
          })
        )
      );
      signaling.send({ type: 'match:broadcast' });
      showSuccess('Default data seeded to Firestore!');
    } catch (err) {
      setError('Failed to seed Firestore. Make sure you are signed in as admin.');
      handleFirestoreError(err, OperationType.WRITE, 'seed');
    } finally {
      setBusy(false);
    }
  };

  const saveAppConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload: AppConfig = {
        appName: cfgForm.appName || 'E_ LIVE TV',
        tagline: cfgForm.tagline || '',
        matchDayTitle: cfgForm.matchDayTitle || 'MATCH DAY',
        standingsTitle: cfgForm.standingsTitle || 'TOURNAMENT TABLE',
        liveTitle: cfgForm.liveTitle || 'PEOPLE LIVE NOW',
        promoHeadline: cfgForm.promoHeadline || 'E_ LIVE TV',
        promoSubline: cfgForm.promoSubline || 'MORE THAN JUST A GAME!',
        announcement: cfgForm.announcement || '',
        featuredMatchId: cfgForm.featuredMatchId || '',
        heroBgUrl: cfgForm.heroBgUrl || '',
        promoBgUrl: cfgForm.promoBgUrl || '',
        qaLiveTitle: cfgForm.qaLiveTitle || 'LIVE GAMING',
        qaLiveSub: cfgForm.qaLiveSub || 'Share & Watch',
        qaMatchTitle: cfgForm.qaMatchTitle || 'MATCH DAY',
        qaMatchSub: cfgForm.qaMatchSub || 'Live & Schedule',
        qaStatsTitle: cfgForm.qaStatsTitle || 'STATISTICS',
        qaStatsSub: cfgForm.qaStatsSub || 'Info & H2H',
        qaChatTitle: cfgForm.qaChatTitle || 'CHAT',
        qaChatSub: cfgForm.qaChatSub || 'Connect Friends',
        qaAiTitle: cfgForm.qaAiTitle || 'AI ASSISTANT',
        qaAiSub: cfgForm.qaAiSub || 'Ask Anything',
        navHome: cfgForm.navHome || 'HOME',
        navLive: cfgForm.navLive || 'LIVE',
        navMatchDay: cfgForm.navMatchDay || 'MATCH DAY',
        navChat: cfgForm.navChat || 'CHAT',
        navProfile: cfgForm.navProfile || 'PROFILE',
        startLiveTitle: cfgForm.startLiveTitle || 'START LIVE',
        startLiveSub: cfgForm.startLiveSub || 'Share Your Screen',
      };
      await setDoc(doc(db, 'appConfig', 'main'), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      onConfigSaved(payload);
      signaling.send({ type: 'match:broadcast' });
      showSuccess('All app text, labels & banner images saved!');
    } catch (err) {
      setError('Could not save app configuration.');
      handleFirestoreError(err, OperationType.WRITE, 'appConfig/main');
    } finally {
      setBusy(false);
    }
  };

  const saveMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchDraft.homeTeam.trim() || !matchDraft.awayTeam.trim()) {
      setError('Enter both Home and Away team names.');
      return;
    }
    setBusy(true);
    setError('');
    const id = matchDraft.id.replace(/[^a-zA-Z0-9_-]/g, '') || `match_${Date.now()}`;
    const cleanMatch: MatchItem = {
      ...matchDraft,
      id,
      homeTeam: matchDraft.homeTeam.trim(),
      awayTeam: matchDraft.awayTeam.trim(),
      homeShort: (matchDraft.homeShort || matchDraft.homeTeam.slice(0, 3)).toUpperCase().slice(0, 6),
      awayShort: (matchDraft.awayShort || matchDraft.awayTeam.slice(0, 3)).toUpperCase().slice(0, 6),
    };
    const { id: _ignore, ...data } = cleanMatch;
    try {
      await setDoc(doc(db, 'matches', id), { ...data, updatedAt: serverTimestamp() });
      onMatchSaved(cleanMatch);
      signaling.send({ type: 'match:broadcast' });
      showSuccess(`Saved ${cleanMatch.homeTeam} vs ${cleanMatch.awayTeam}`);
      setMatchDraft({ ...cleanMatch, id: `match_${Date.now()}`, homeTeam: '', awayTeam: '' });
    } catch (err) {
      setError('Could not save match.');
      handleFirestoreError(err, OperationType.WRITE, `matches/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const quickBumpScore = async (m: MatchItem, side: 'home' | 'away') => {
    const updated: MatchItem = {
      ...m,
      homeScore: side === 'home' ? m.homeScore + 1 : m.homeScore,
      awayScore: side === 'away' ? m.awayScore + 1 : m.awayScore,
      status: 'live',
    };
    const { id, ...data } = updated;
    try {
      await setDoc(doc(db, 'matches', id), { ...data, updatedAt: serverTimestamp() });
      onMatchSaved(updated);
      signaling.send({ type: 'match:broadcast' });
      showSuccess(`Score updated: ${updated.homeTeam} ${updated.homeScore}-${updated.awayScore} ${updated.awayTeam}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `matches/${id}`);
    }
  };

  const removeMatch = async (id: string) => {
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'matches', id));
      onMatchDeleted(id);
      signaling.send({ type: 'match:broadcast' });
      showSuccess('Match removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `matches/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const saveStreamer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!streamerDraft.hostName.trim()) {
      setError('Enter streamer name.');
      return;
    }
    setBusy(true);
    const id = streamerDraft.id.replace(/[^a-zA-Z0-9_-]/g, '') || `sc_${Date.now()}`;
    const clean: ShowcaseStreamer = {
      ...streamerDraft,
      id,
      hostName: streamerDraft.hostName.trim().slice(0, 60),
      title: streamerDraft.title.trim().slice(0, 100) || 'Live Gameplay',
    };
    try {
      await setDoc(doc(db, 'showcaseStreamers', id), {
        hostName: clean.hostName,
        hostAvatar: clean.hostAvatar,
        title: clean.title,
        game: clean.game,
        viewerCount: clean.viewerCount,
        updatedAt: serverTimestamp(),
      });
      onStreamerSaved(clean);
      signaling.send({ type: 'match:broadcast' });
      showSuccess(`Saved live card: ${clean.hostName}`);
      setStreamerDraft({
        id: `sc_${Date.now()}`,
        hostName: '',
        hostAvatar: '',
        title: 'Live Gameplay',
        game: 'eFootball',
        viewerCount: 500,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `showcaseStreamers/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const removeStreamer = async (id: string) => {
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'showcaseStreamers', id));
      onStreamerDeleted(id);
      signaling.send({ type: 'match:broadcast' });
      showSuccess('Live card removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `showcaseStreamers/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const saveStanding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!standingDraft.team.trim()) {
      setError('Enter a team name.');
      return;
    }
    setBusy(true);
    const id = standingDraft.id.replace(/[^a-zA-Z0-9_-]/g, '') || `std_${Date.now()}`;
    const cleanRow: StandingRow = {
      ...standingDraft,
      id,
      team: standingDraft.team.trim(),
      shortName: (standingDraft.shortName || standingDraft.team.slice(0, 3)).toUpperCase().slice(0, 6),
      gd: standingDraft.gf - standingDraft.ga,
    };
    const { id: _ignore, ...data } = cleanRow;
    try {
      await setDoc(doc(db, 'standings', id), { ...data, updatedAt: serverTimestamp() });
      onStandingSaved(cleanRow);
      signaling.send({ type: 'match:broadcast' });
      showSuccess(`Saved ${cleanRow.team} to tournament table`);
      setStandingDraft({
        ...cleanRow,
        id: `std_${Date.now()}`,
        position: standings.length + 2,
        team: '',
      });
    } catch (err) {
      setError('Could not save standings row.');
      handleFirestoreError(err, OperationType.WRITE, `standings/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const removeStanding = async (id: string) => {
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'standings', id));
      onStandingDeleted(id);
      signaling.send({ type: 'match:broadcast' });
      showSuccess('Team removed from standings.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `standings/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const saveChatThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!threadDraft.title.trim()) {
      setError('Enter channel title.');
      return;
    }
    setBusy(true);
    const id = threadDraft.id.replace(/[^a-zA-Z0-9_-]/g, '') || `public_${Date.now()}`;
    const clean: ChatThread = {
      id,
      type: 'public',
      title: threadDraft.title.trim().slice(0, 80),
      category: (threadDraft.category || 'Community').slice(0, 40),
      participantIds: [],
      lastMessage: (threadDraft.lastMessage || 'Welcome!').slice(0, 200),
    };
    try {
      await setDoc(doc(db, 'chats', id), { ...clean, updatedAt: serverTimestamp() });
      onThreadSaved(clean);
      signaling.send({ type: 'match:broadcast' });
      showSuccess(`Saved chat room: ${clean.title}`);
      setThreadDraft({
        id: `public_${Date.now()}`,
        type: 'public',
        title: '',
        category: 'Gaming',
        participantIds: [],
        lastMessage: 'Welcome!',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `chats/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const removeChatThread = async (id: string) => {
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'chats', id));
      onThreadDeleted(id);
      signaling.send({ type: 'match:broadcast' });
      showSuccess('Chat room removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `chats/${id}`);
    } finally {
      setBusy(false);
    }
  };

  const sendBroadcastNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifBody.trim()) return;
    setBusy(true);
    try {
      const id = `notif_${Date.now()}`;
      await setDoc(doc(db, 'notifications', id), {
        title: notifTitle.trim().slice(0, 80),
        body: notifBody.trim().slice(0, 240),
        category: notifCategory,
        targetUid: 'all',
        createdAt: serverTimestamp(),
      });
      signaling.send({
        type: 'notification:broadcast',
        title: notifTitle.trim(),
        body: notifBody.trim(),
        category: notifCategory,
      });
      setNotifTitle('');
      setNotifBody('');
      showSuccess('Broadcast notification sent to all users!');
    } catch (err) {
      setError('Could not send notification.');
      handleFirestoreError(err, OperationType.WRITE, 'notifications');
    } finally {
      setBusy(false);
    }
  };

  const removeNotification = async (id: string) => {
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'notifications', id));
      onNotificationDeleted(id);
      showSuccess('Notification deleted.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4">
      <div className="navy-panel w-full max-w-4xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-sky-500/30 bg-[#05163d] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Shield className="w-6 h-6 text-[#ffd600] shrink-0" />
            <div className="min-w-0">
              <h2
                className="text-xl sm:text-2xl font-extrabold italic text-[#ffd600] leading-none truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                ADMIN DASHBOARD — EDIT EVERYTHING
              </h2>
              <p className="text-[11px] text-sky-200 mt-0.5 truncate">
                Text, banners, buttons, nav, matches, logos, live cards, table, chats & push alerts
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={seedDefaults}
              className="rounded-xl bg-sky-600/30 border border-sky-400/40 px-2.5 py-2 text-[11px] font-bold text-sky-100 inline-flex items-center gap-1"
            >
              <Database className="w-3.5 h-3.5" /> Seed
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-slate-900 text-slate-300 hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Close Admin Dashboard"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-3 sm:px-4 py-2 border-b border-sky-500/20 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {([
            ['text', 'Text & Banners'],
            ['matches', 'Matches & Logos'],
            ['live', 'Live Cards'],
            ['standings', 'Tournament Table'],
            ['chats', 'Chat Rooms'],
            ['users', `Watu (${joinedUsers.length})`],
            ['notify', 'Push Alerts'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-xl px-3 py-2 text-xs font-extrabold whitespace-nowrap ${
                tab === key ? 'bg-[#ffd600] text-slate-950' : 'bg-slate-900 text-sky-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {status ? (
            <div className="rounded-xl bg-emerald-950/70 border border-emerald-500/50 px-3.5 py-2 text-xs font-bold text-emerald-200">
              {status}
            </div>
          ) : null}
          {error ? (
            <div className="rounded-xl bg-red-950/70 border border-red-500/50 px-3.5 py-2 text-xs font-bold text-red-200">
              {error}
            </div>
          ) : null}

          {/* TAB 1: ALL TEXT, BANNERS, QUICK ACTIONS, NAV LABELS */}
          {tab === 'text' ? (
            <form onSubmit={saveAppConfig} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {([
                  ['appName', 'App Name'],
                  ['tagline', 'Header Tagline'],
                  ['matchDayTitle', 'Match Day Heading'],
                  ['liveTitle', 'Live Section Heading'],
                  ['standingsTitle', 'Tournament Table Heading'],
                  ['startLiveTitle', 'Start Live Button Title'],
                  ['startLiveSub', 'Start Live Button Subtitle'],
                  ['promoHeadline', 'Promo Banner Title'],
                  ['promoSubline', 'Promo Banner Subtitle'],
                  ['featuredMatchId', 'Featured Match ID'],
                ] as const).map(([field, label]) => (
                  <div key={field}>
                    <label className="block font-bold text-sky-200 mb-1">{label}</label>
                    <input
                      type="text"
                      value={String(cfgForm[field] || '')}
                      onChange={(e) => setCfgForm({ ...cfgForm, [field]: e.target.value })}
                      className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
                    />
                  </div>
                ))}
                <div className="sm:col-span-2">
                  <label className="block font-bold text-sky-200 mb-1">Announcement Text</label>
                  <input
                    type="text"
                    value={cfgForm.announcement || ''}
                    onChange={(e) => setCfgForm({ ...cfgForm, announcement: e.target.value })}
                    className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
                  />
                </div>
              </div>

              {/* Banner Backgrounds with direct phone gallery upload */}
              <div className="rounded-2xl bg-slate-950/60 border border-sky-500/30 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#ffd600] mb-1">Match Day Hero Background</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Image URL or upload"
                      value={cfgForm.heroBgUrl || ''}
                      onChange={(e) => setCfgForm({ ...cfgForm, heroBgUrl: e.target.value })}
                      className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                    />
                    <label className="cursor-pointer rounded-xl bg-sky-600 px-3 py-2 font-bold text-white inline-flex items-center gap-1 shrink-0">
                      <ImagePlus className="w-4 h-4" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleUploadToField(e.target.files?.[0], 680, (url) =>
                            setCfgForm((prev) => ({ ...prev, heroBgUrl: url }))
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-[#ffd600] mb-1">Promo Banner Background</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Image URL or upload"
                      value={cfgForm.promoBgUrl || ''}
                      onChange={(e) => setCfgForm({ ...cfgForm, promoBgUrl: e.target.value })}
                      className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                    />
                    <label className="cursor-pointer rounded-xl bg-sky-600 px-3 py-2 font-bold text-white inline-flex items-center gap-1 shrink-0">
                      <ImagePlus className="w-4 h-4" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleUploadToField(e.target.files?.[0], 680, (url) =>
                            setCfgForm((prev) => ({ ...prev, promoBgUrl: url }))
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Quick Action Buttons Labels */}
              <div className="rounded-2xl bg-slate-950/60 border border-sky-500/30 p-3.5 space-y-2.5">
                <div className="font-extrabold text-[#ffd600]">5 Quick Action Tiles Labels</div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {([
                    ['qaLiveTitle', 'qaLiveSub', 'Tile 1'],
                    ['qaMatchTitle', 'qaMatchSub', 'Tile 2'],
                    ['qaStatsTitle', 'qaStatsSub', 'Tile 3'],
                    ['qaChatTitle', 'qaChatSub', 'Tile 4'],
                    ['qaAiTitle', 'qaAiSub', 'Tile 5'],
                  ] as const).map(([tKey, sKey, lbl]) => (
                    <div key={tKey} className="space-y-1">
                      <span className="text-[10px] text-sky-300 font-bold">{lbl}</span>
                      <input
                        value={String(cfgForm[tKey] || '')}
                        onChange={(e) => setCfgForm({ ...cfgForm, [tKey]: e.target.value })}
                        className="w-full rounded-lg bg-slate-900 border border-sky-500/40 px-2 py-1.5 text-white text-[11px]"
                      />
                      <input
                        value={String(cfgForm[sKey] || '')}
                        onChange={(e) => setCfgForm({ ...cfgForm, [sKey]: e.target.value })}
                        className="w-full rounded-lg bg-slate-900 border border-sky-500/30 px-2 py-1 text-sky-200 text-[10px]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Bottom Navigation Labels */}
              <div className="rounded-2xl bg-slate-950/60 border border-sky-500/30 p-3.5 space-y-2">
                <div className="font-extrabold text-[#ffd600]">Bottom Navigation Labels</div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {([
                    ['navHome', 'Tab 1'],
                    ['navLive', 'Tab 2'],
                    ['navMatchDay', 'Tab 3'],
                    ['navChat', 'Tab 4'],
                    ['navProfile', 'Tab 5'],
                  ] as const).map(([k, lbl]) => (
                    <div key={k}>
                      <span className="text-[10px] text-sky-300">{lbl}</span>
                      <input
                        value={String(cfgForm[k] || '')}
                        onChange={(e) => setCfgForm({ ...cfgForm, [k]: e.target.value })}
                        className="w-full rounded-lg bg-slate-900 border border-sky-500/40 px-2 py-1.5 text-white text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="gold-action rounded-xl px-6 py-3 text-xs font-extrabold inline-flex items-center gap-2"
              >
                <Save className="w-4 h-4" /> Save All App Text & Images
              </button>
            </form>
          ) : null}

          {/* TAB 2: MATCHES, QUICK SCORES & GALLERY LOGOS */}
          {tab === 'matches' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                {matches.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl bg-slate-950/80 border border-sky-500/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-extrabold text-white">
                        {m.homeTeam} {m.homeScore} - {m.awayScore} {m.awayTeam}
                      </div>
                      <div className="text-[11px] text-sky-300">
                        {m.league} · {m.status.toUpperCase()} · {m.minute}&apos; · ID: {m.id}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => quickBumpScore(m, 'home')}
                        className="rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white"
                      >
                        +1 {m.homeShort}
                      </button>
                      <button
                        type="button"
                        onClick={() => quickBumpScore(m, 'away')}
                        className="rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white"
                      >
                        +1 {m.awayShort}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMatchDraft(m)}
                        className="rounded-lg bg-sky-600/30 border border-sky-400/40 px-3 py-1.5 font-bold text-sky-100"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => removeMatch(m.id)}
                        className="rounded-lg bg-red-950 border border-red-500/40 p-1.5 text-red-300"
                        aria-label="Delete match"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={saveMatch}
                className="rounded-2xl bg-slate-950/60 border border-yellow-400/30 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
              >
                <div className="sm:col-span-2 font-extrabold text-[#ffd600] flex items-center gap-1.5">
                  <Plus className="w-4 h-4" /> Add / Update Match (Full Fields)
                </div>
                <input
                  placeholder="Home Team"
                  value={matchDraft.homeTeam}
                  onChange={(e) => setMatchDraft({ ...matchDraft, homeTeam: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Away Team"
                  value={matchDraft.awayTeam}
                  onChange={(e) => setMatchDraft({ ...matchDraft, awayTeam: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Home Short (e.g. RMA)"
                  value={matchDraft.homeShort}
                  onChange={(e) => setMatchDraft({ ...matchDraft, homeShort: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Away Short (e.g. BAR)"
                  value={matchDraft.awayShort}
                  onChange={(e) => setMatchDraft({ ...matchDraft, awayShort: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <div className="flex gap-2">
                  <input
                    placeholder="Home Logo URL or upload"
                    value={matchDraft.homeLogo}
                    onChange={(e) => setMatchDraft({ ...matchDraft, homeLogo: e.target.value })}
                    className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                  />
                  <label className="cursor-pointer rounded-xl bg-sky-600 px-3 py-2 text-white inline-flex items-center">
                    <ImagePlus className="w-4 h-4" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadToField(e.target.files?.[0], 200, (url) =>
                          setMatchDraft((p) => ({ ...p, homeLogo: url }))
                        )
                      }
                    />
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    placeholder="Away Logo URL or upload"
                    value={matchDraft.awayLogo}
                    onChange={(e) => setMatchDraft({ ...matchDraft, awayLogo: e.target.value })}
                    className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                  />
                  <label className="cursor-pointer rounded-xl bg-sky-600 px-3 py-2 text-white inline-flex items-center">
                    <ImagePlus className="w-4 h-4" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadToField(e.target.files?.[0], 200, (url) =>
                          setMatchDraft((p) => ({ ...p, awayLogo: url }))
                        )
                      }
                    />
                  </label>
                </div>
                <input
                  type="number"
                  min={0}
                  max={99}
                  placeholder="Home Score"
                  value={matchDraft.homeScore}
                  onChange={(e) => setMatchDraft({ ...matchDraft, homeScore: Number(e.target.value) })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={99}
                  placeholder="Away Score"
                  value={matchDraft.awayScore}
                  onChange={(e) => setMatchDraft({ ...matchDraft, awayScore: Number(e.target.value) })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <select
                  value={matchDraft.status}
                  onChange={(e) =>
                    setMatchDraft({ ...matchDraft, status: e.target.value as MatchItem['status'] })
                  }
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                >
                  <option value="live">Live</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="finished">Finished</option>
                </select>
                <input
                  placeholder="Kickoff Label (e.g. Today 20:00)"
                  value={matchDraft.kickoffLabel}
                  onChange={(e) => setMatchDraft({ ...matchDraft, kickoffLabel: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="League"
                  value={matchDraft.league}
                  onChange={(e) => setMatchDraft({ ...matchDraft, league: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Venue / Stadium"
                  value={matchDraft.venue}
                  onChange={(e) => setMatchDraft({ ...matchDraft, venue: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={130}
                  placeholder="Timer Minute"
                  value={matchDraft.minute}
                  onChange={(e) => setMatchDraft({ ...matchDraft, minute: Number(e.target.value) })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={59}
                  placeholder="Timer Second"
                  value={matchDraft.second}
                  onChange={(e) => setMatchDraft({ ...matchDraft, second: Number(e.target.value) })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Stats Summary"
                  value={matchDraft.statsSummary}
                  onChange={(e) => setMatchDraft({ ...matchDraft, statsSummary: e.target.value })}
                  className="sm:col-span-2 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Head-to-Head (H2H) Summary"
                  value={matchDraft.h2hSummary}
                  onChange={(e) => setMatchDraft({ ...matchDraft, h2hSummary: e.target.value })}
                  className="sm:col-span-2 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Informational Prediction Outlook (no betting)"
                  value={matchDraft.predictionInfo}
                  onChange={(e) => setMatchDraft({ ...matchDraft, predictionInfo: e.target.value })}
                  className="sm:col-span-2 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="sm:col-span-2 gold-action rounded-xl py-2.5 font-extrabold"
                >
                  Save Match to Firestore
                </button>
              </form>
            </div>
          ) : null}

          {/* TAB 3: LIVE SHOWCASE CARDS & ACTIVE STREAM MONITOR */}
          {tab === 'live' ? (
            <div className="space-y-4 text-xs">
              <div className="rounded-2xl bg-slate-950/70 border border-sky-500/30 p-3.5 space-y-2">
                <div className="font-extrabold text-[#ffd600] flex items-center gap-1.5">
                  <Radio className="w-4 h-4" /> Active WebRTC Live Streams ({activeStreams.length})
                </div>
                {activeStreams.length === 0 ? (
                  <p className="text-slate-400">No active WebRTC hosts broadcasting right now.</p>
                ) : (
                  activeStreams.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 bg-slate-900 rounded-xl p-2.5">
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{s.hostName} · {s.game}</div>
                        <div className="text-[11px] text-sky-300 truncate">{s.title} ({s.viewerCount} viewers)</div>
                      </div>
                      {currentUserUid && s.hostUid === currentUserUid ? (
                        <button
                          type="button"
                          onClick={() => signaling.send({ type: 'stream:stop', streamId: s.id })}
                          className="rounded-lg bg-red-900 px-2.5 py-1 text-[10px] font-bold text-red-100 shrink-0"
                        >
                          End
                        </button>
                      ) : (
                        <span className="rounded-lg bg-emerald-950/80 border border-emerald-500/40 px-2.5 py-1 text-[10px] font-bold text-emerald-200 shrink-0">
                          Live (Host)
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <div className="font-extrabold text-sky-200">Featured Live Cards (Home Screen)</div>
                {showcaseStreamers.map((sc) => (
                  <div
                    key={sc.id}
                    className="rounded-xl bg-slate-950/80 border border-sky-500/30 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarImage src={sc.hostAvatar} name={sc.hostName} size={38} />
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{sc.hostName}</div>
                        <div className="text-[11px] text-sky-300 truncate">
                          {sc.game} · {sc.viewerCount} viewers
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setStreamerDraft(sc)}
                        className="rounded-lg bg-sky-600/30 border border-sky-400/40 px-3 py-1.5 font-bold text-sky-100"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => removeStreamer(sc.id)}
                        className="rounded-lg bg-red-950 border border-red-500/40 p-1.5 text-red-300"
                        aria-label="Delete live card"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={saveStreamer}
                className="rounded-2xl bg-slate-950/60 border border-yellow-400/30 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <div className="sm:col-span-2 font-extrabold text-[#ffd600]">Add / Edit Live Card</div>
                <input
                  placeholder="Streamer Name"
                  value={streamerDraft.hostName}
                  onChange={(e) => setStreamerDraft({ ...streamerDraft, hostName: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <select
                  value={streamerDraft.game}
                  onChange={(e) => setStreamerDraft({ ...streamerDraft, game: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                >
                  {SUPPORTED_GAMES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                <input
                  placeholder="Stream Title"
                  value={streamerDraft.title}
                  onChange={(e) => setStreamerDraft({ ...streamerDraft, title: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Viewer Count"
                  value={streamerDraft.viewerCount}
                  onChange={(e) =>
                    setStreamerDraft({ ...streamerDraft, viewerCount: Number(e.target.value) })
                  }
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <div className="sm:col-span-2 flex gap-2">
                  <input
                    placeholder="Avatar URL or upload from gallery"
                    value={streamerDraft.hostAvatar}
                    onChange={(e) => setStreamerDraft({ ...streamerDraft, hostAvatar: e.target.value })}
                    className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                  />
                  <label className="cursor-pointer rounded-xl bg-sky-600 px-3 py-2 text-white inline-flex items-center gap-1 font-bold shrink-0">
                    <ImagePlus className="w-4 h-4" /> Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadToField(e.target.files?.[0], 240, (url) =>
                          setStreamerDraft((p) => ({ ...p, hostAvatar: url }))
                        )
                      }
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="sm:col-span-2 gold-action rounded-xl py-2.5 font-extrabold"
                >
                  Save Live Card
                </button>
              </form>
            </div>
          ) : null}

          {/* TAB 4: TOURNAMENT TABLE WITH LOGO UPLOAD & AUTO GD/PTS */}
          {tab === 'standings' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                {[...standings]
                  .sort((a, b) => a.position - b.position)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl bg-slate-950/80 border border-sky-500/30 p-3 flex items-center justify-between gap-2 text-xs tabular-nums"
                    >
                      <div className="min-w-0">
                        <span className="font-extrabold text-[#ffd600] mr-2">#{s.position}</span>
                        <span className="font-bold text-white">{s.team}</span>
                        <span className="text-sky-300 ml-2">
                          P:{s.played} W:{s.won} D:{s.draw} L:{s.lost} GD:{s.gd} PTS:{s.points}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setStandingDraft(s)}
                          className="rounded-lg bg-sky-600/30 border border-sky-400/40 px-3 py-1 font-bold text-sky-100"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStanding(s.id)}
                          className="rounded-lg bg-red-950 border border-red-500/40 p-1.5 text-red-300"
                          aria-label="Delete row"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>

              <form
                onSubmit={saveStanding}
                className="rounded-2xl bg-slate-950/60 border border-yellow-400/30 p-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs"
              >
                <div className="col-span-2 sm:col-span-4 flex items-center justify-between">
                  <span className="font-extrabold text-[#ffd600]">Add / Update Table Row</span>
                  <button
                    type="button"
                    onClick={() =>
                      setStandingDraft((prev) => ({
                        ...prev,
                        played: prev.won + prev.draw + prev.lost,
                        gd: prev.gf - prev.ga,
                        points: prev.won * 3 + prev.draw,
                      }))
                    }
                    className="rounded-lg bg-sky-700 px-2.5 py-1 text-[10px] font-bold text-white inline-flex items-center gap-1"
                  >
                    <Calculator className="w-3 h-3" /> Auto P / GD / PTS
                  </button>
                </div>
                <input
                  placeholder="Team Name"
                  value={standingDraft.team}
                  onChange={(e) => setStandingDraft({ ...standingDraft, team: e.target.value })}
                  className="col-span-2 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <div className="col-span-2 flex gap-2">
                  <input
                    placeholder="Logo URL or upload"
                    value={standingDraft.logo}
                    onChange={(e) => setStandingDraft({ ...standingDraft, logo: e.target.value })}
                    className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                  />
                  <label className="cursor-pointer rounded-xl bg-sky-600 px-3 py-2 text-white inline-flex items-center">
                    <ImagePlus className="w-4 h-4" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadToField(e.target.files?.[0], 180, (url) =>
                          setStandingDraft((p) => ({ ...p, logo: url }))
                        )
                      }
                    />
                  </label>
                </div>
                <input
                  placeholder="Short (e.g. RMA)"
                  value={standingDraft.shortName}
                  onChange={(e) => setStandingDraft({ ...standingDraft, shortName: e.target.value })}
                  className="col-span-2 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="League"
                  value={standingDraft.league}
                  onChange={(e) => setStandingDraft({ ...standingDraft, league: e.target.value })}
                  className="col-span-2 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                {([
                  ['position', 'Pos'],
                  ['played', 'P'],
                  ['won', 'W'],
                  ['draw', 'D'],
                  ['lost', 'L'],
                  ['gf', 'GF'],
                  ['ga', 'GA'],
                  ['points', 'PTS'],
                ] as const).map(([key, label]) => (
                  <label key={key} className="block">
                    <span className="text-[10px] font-bold text-sky-300">{label}</span>
                    <input
                      type="number"
                      min={0}
                      value={standingDraft[key]}
                      onChange={(e) =>
                        setStandingDraft({ ...standingDraft, [key]: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-900 border border-sky-500/40 px-2.5 py-2 text-white tabular-nums"
                    />
                  </label>
                ))}
                <button
                  type="submit"
                  disabled={busy}
                  className="col-span-2 sm:col-span-4 gold-action rounded-xl py-2.5 font-extrabold"
                >
                  Save Standings Row
                </button>
              </form>
            </div>
          ) : null}

          {/* TAB 5: PUBLIC CHAT ROOMS */}
          {tab === 'chats' ? (
            <div className="space-y-4 text-xs">
              <div className="space-y-2">
                {chatThreads.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl bg-slate-950/80 border border-sky-500/30 p-3 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-white">{t.title}</div>
                      <div className="text-[11px] text-sky-300">{t.category} · ID: {t.id}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setThreadDraft(t)}
                        className="rounded-lg bg-sky-600/30 border border-sky-400/40 px-3 py-1 font-bold text-sky-100"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => removeChatThread(t.id)}
                        className="rounded-lg bg-red-950 border border-red-500/40 p-1.5 text-red-300"
                        aria-label="Delete chat room"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <form
                onSubmit={saveChatThread}
                className="rounded-2xl bg-slate-950/60 border border-yellow-400/30 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <div className="sm:col-span-2 font-extrabold text-[#ffd600]">Add / Edit Public Chat Room</div>
                <input
                  placeholder="Room Title (e.g. eFootball Tanzania)"
                  value={threadDraft.title}
                  onChange={(e) => setThreadDraft({ ...threadDraft, title: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Category / Game"
                  value={threadDraft.category || ''}
                  onChange={(e) => setThreadDraft({ ...threadDraft, category: e.target.value })}
                  className="rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <input
                  placeholder="Welcome Message"
                  value={threadDraft.lastMessage || ''}
                  onChange={(e) => setThreadDraft({ ...threadDraft, lastMessage: e.target.value })}
                  className="sm:col-span-2 rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="sm:col-span-2 gold-action rounded-xl py-2.5 font-extrabold"
                >
                  Save Chat Room
                </button>
              </form>
            </div>
          ) : null}

          {/* TAB 6: PUSH NOTIFICATIONS */}
          {tab === 'notify' ? (
            <div className="space-y-4 text-xs">
              <form onSubmit={sendBroadcastNotification} className="space-y-3">
                <input
                  placeholder="Notification Title (e.g. Kickoff Starting Now!)"
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  maxLength={80}
                  className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-white"
                />
                <textarea
                  placeholder="Message to all E_ LIVE TV users…"
                  value={notifBody}
                  onChange={(e) => setNotifBody(e.target.value)}
                  maxLength={240}
                  rows={3}
                  className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-white"
                />
                <select
                  value={notifCategory}
                  onChange={(e) =>
                    setNotifCategory(e.target.value as 'match' | 'live' | 'chat' | 'system')
                  }
                  className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-white"
                >
                  <option value="match">Match Day</option>
                  <option value="live">Live Stream</option>
                  <option value="chat">Community Chat</option>
                  <option value="system">Announcement</option>
                </select>
                <button
                  type="submit"
                  disabled={busy || !notifTitle.trim() || !notifBody.trim()}
                  className="gold-action rounded-xl px-5 py-3 font-extrabold inline-flex items-center gap-2 disabled:opacity-50"
                >
                  <Bell className="w-4 h-4" /> Send Broadcast Notification
                </button>
              </form>

              <div className="space-y-2 pt-2 border-t border-sky-500/25">
                <div className="font-extrabold text-sky-200">Recent Broadcasts</div>
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl bg-slate-950/70 border border-sky-500/25 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{n.title}</div>
                      <div className="text-[11px] text-slate-300 truncate">{n.body}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeNotification(n.id)}
                      className="rounded-lg bg-red-950 border border-red-500/40 p-1.5 text-red-300 shrink-0"
                      aria-label="Delete notification"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* TAB 7: JOINED USERS (WATU WALIOINGIA) */}
          {tab === 'users' ? (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-[#ffd600]">
                  <Users className="w-4 h-4" />
                  Watu Walioingia ({joinedUsers.length})
                </div>
                <button
                  type="button"
                  onClick={onRefreshUsers}
                  className="blue-action rounded-lg px-3 py-1.5 text-[11px] font-bold"
                >
                  Refresh List
                </button>
              </div>
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Tafuta jina, @username, au timu…"
                className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-white"
              />
              <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
                {joinedUsers
                  .filter((u) => {
                    const q = userSearch.trim().toLowerCase();
                    if (!q) return true;
                    return `${u.displayName} ${u.username} ${u.teamName || ''} ${u.favoriteGame || ''}`
                      .toLowerCase()
                      .includes(q);
                  })
                  .map((u) => (
                    <div
                      key={u.uid}
                      className="rounded-xl bg-slate-950/75 border border-sky-500/25 p-3 flex items-center gap-3"
                    >
                      <AvatarImage src={u.photoUrl} name={u.displayName} size={40} />
                      <div className="min-w-0 flex-1">
                        <div className="font-extrabold text-white truncate">{u.displayName}</div>
                        <div className="text-[11px] text-sky-300 truncate">
                          @{u.username} · {u.favoriteGame || 'eFootball'}
                          {u.teamName ? ` · ${u.teamName}` : ''}
                        </div>
                      </div>
                      <div className="text-right text-[10px] text-slate-400 shrink-0 tabular-nums">
                        <div className="text-[#ffd600] font-bold">{u.followersCount} followers</div>
                        <div className="truncate max-w-[90px]">{u.uid.slice(0, 8)}</div>
                      </div>
                    </div>
                  ))}
                {joinedUsers.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 border border-sky-500/25 p-6 text-center text-slate-400">
                    Hakuna watumiaji waliopatikana bado.
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
