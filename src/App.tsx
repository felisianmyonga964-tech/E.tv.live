import React, { Component, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInAnonymously, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  Home,
  MessageSquare,
  Search,
  Trophy,
  Tv,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  AppConfig,
  ChatThread,
  ExternalLive,
  LiveReplay,
  LiveStream,
  MatchItem,
  NotificationItem,
  ShowcaseStreamer,
  StandingRow,
  TabId,
  UserProfile,
} from './types';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_CHAT_THREADS,
  DEFAULT_MATCHES,
  DEFAULT_NOTIFICATIONS,
  DEFAULT_STANDINGS,
  FEATURED_SHOWCASE_STREAMERS,
} from './data/defaults';
import {
  auth,
  db,
  refreshCurrentUser,
  resendVerificationEmail,
  showLocalNotification,
  signOutUser,
  testFirestoreConnection,
} from './lib/firebase';
import { signaling } from './lib/wsClient';
import { AvatarImage, BrandLogo } from './components/BrandMark';
import { HomeView } from './components/HomeView';
import { LiveView } from './components/LiveView';
import { MatchDayView } from './components/MatchDayView';
import { ChatView } from './components/ChatView';
import { ProfileView } from './components/ProfileView';
import { AIAssistantModal } from './components/AIAssistantModal';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { formatRelativeTime } from './lib/mediaUtils';
import { isCapacitorNative } from './lib/apiBase';

// Error boundary so Firestore or runtime errors surface gracefully
class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 text-center bg-[#020614] text-slate-100">
          <div className="navy-panel max-w-md rounded-2xl p-6 space-y-3">
            <h2 className="text-xl font-extrabold text-yellow-400">Something went wrong</h2>
            <p className="text-xs text-slate-300 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="gold-action rounded-xl px-5 py-2.5 text-xs font-extrabold"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ELiveTvApp() {
  const isLiveCompanionDefault =
    isCapacitorNative() ||
    (typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('mode') === 'live');
  const [showFullApp, setShowFullApp] = useState(false);
  const isCompactLiveMode = isLiveCompanionDefault && !showFullApp;

  const [activeTab, setActiveTab] = useState<TabId>(isLiveCompanionDefault ? 'live' : 'home');
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [config, setConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [matches, setMatches] = useState<MatchItem[]>(DEFAULT_MATCHES);
  const [standings, setStandings] = useState<StandingRow[]>(DEFAULT_STANDINGS);
  const [threads, setThreads] = useState<ChatThread[]>(DEFAULT_CHAT_THREADS);
  const [notifications, setNotifications] = useState<NotificationItem[]>(DEFAULT_NOTIFICATIONS);
  const [showcaseStreamers, setShowcaseStreamers] = useState<ShowcaseStreamer[]>(
    FEATURED_SHOWCASE_STREAMERS.map((s) => ({
      id: s.id,
      hostName: s.hostName,
      hostAvatar: s.hostAvatar,
      title: s.title,
      game: s.game,
      viewerCount: s.viewerCount,
    }))
  );
  const [streams, setStreams] = useState<LiveStream[]>([]);
  const [replays, setReplays] = useState<LiveReplay[]>([]);
  const [externalLives, setExternalLives] = useState<ExternalLive[]>([]);
  const [joinedUsers, setJoinedUsers] = useState<UserProfile[]>([]);
  const [onlineCount, setOnlineCount] = useState(1);

  const [unreadChat, setUnreadChat] = useState(0);
  const [unreadNotif, setUnreadNotif] = useState(2);

  // Modals & navigation handoff
  const [showAI, setShowAI] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState('');
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  const [showSearchPanel, setShowSearchPanel] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [streamToJoin, setStreamToJoin] = useState<LiveStream | null>(null);
  const [autoOpenStartLive, setAutoOpenStartLive] = useState(false);
  const [matchToOpen, setMatchToOpen] = useState<MatchItem | null>(null);

  const [dataSaver, setDataSaver] = useState<boolean>(() => {
    try {
      return localStorage.getItem('e_live_tv_data_saver') === '1';
    } catch {
      return false;
    }
  });

  const isOnline = useOnlineStatus();
  const isAdmin = Boolean(
    fbUser?.email && isEmailVerified && fbUser.email.toLowerCase() === ADMIN_EMAIL
  );
  const autoAuthAttemptedRef = useRef(false);

  // Apply 3GB RAM / Data Saver class
  useEffect(() => {
    document.documentElement.classList.toggle('data-saver', dataSaver);
    try {
      localStorage.setItem('e_live_tv_data_saver', dataSaver ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [dataSaver]);

  // Boot Firestore connection check & Auth listener (auto-enter silently for regular players)
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user && !autoAuthAttemptedRef.current) {
        autoAuthAttemptedRef.current = true;
        try {
          await signInAnonymously(auth);
          return;
        } catch {
          // Fall through cleanly if Anonymous Auth is disabled or offline
        }
      }
      setFbUser(user);
      setIsEmailVerified(Boolean(user?.emailVerified));
      if (user) {
        try {
          const userDocRef = doc(db, 'users', user.uid);
          const snap = await getDoc(userDocRef);
          if (snap.exists()) {
            const p = snap.data() as UserProfile;
            setProfile(p);
            signaling.setIdentity({
              userId: p.uid,
              userName: p.displayName,
              userAvatar: p.photoUrl || '',
            });
          } else {
            const shortCode = user.uid.slice(0, 4).toUpperCase();
            const defaultUsername = (user.email?.split('@')[0] || `player_${user.uid.slice(0, 6)}`)
              .replace(/[^a-zA-Z0-9_.-]/g, '')
              .slice(0, 28);
            const created: UserProfile = {
              uid: user.uid,
              displayName: user.displayName || (user.email ? defaultUsername : `Player ${shortCode}`),
              username: defaultUsername,
              bio: 'Playing live on E_ LIVE TV',
              photoUrl: user.photoURL || '',
              favoriteGame: 'eFootball',
              followersCount: 0,
              followingCount: 0,
            };
            await setDoc(userDocRef, { ...created, updatedAt: serverTimestamp() }).catch(() => {});
            if (user.email) {
              await setDoc(
                doc(db, 'users', user.uid, 'private', 'info'),
                {
                  email: user.email,
                  dataSaver,
                  notificationsEnabled: false,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ).catch(() => {});
            }
            setProfile(created);
            signaling.setIdentity({
              userId: created.uid,
              userName: created.displayName,
              userAvatar: created.photoUrl,
            });
          }
        } catch {
          // Safe fallback if rules block temporary read
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load public Firestore collections once on boot + on broadcast refresh
  const loadPublicData = useCallback(async () => {
    try {
      const cfgSnap = await getDoc(doc(db, 'appConfig', 'main'));
      if (cfgSnap.exists()) {
        setConfig({ ...DEFAULT_APP_CONFIG, ...(cfgSnap.data() as Partial<AppConfig>) });
      }
    } catch {
      // keep defaults
    }

    try {
      const mSnap = await getDocs(
        query(collection(db, 'matches'), where('status', 'in', ['live', 'upcoming', 'finished']), limit(30))
      );
      if (!mSnap.empty) {
        setMatches(mSnap.docs.map((d) => ({ ...(d.data() as Omit<MatchItem, 'id'>), id: d.id })));
      }
    } catch {
      // keep defaults
    }

    try {
      const sSnap = await getDocs(
        query(collection(db, 'standings'), where('league', '!=', ''), limit(30))
      );
      if (!sSnap.empty) {
        setStandings(sSnap.docs.map((d) => ({ ...(d.data() as Omit<StandingRow, 'id'>), id: d.id })));
      }
    } catch {
      // keep defaults
    }

    try {
      const scSnap = await getDocs(query(collection(db, 'showcaseStreamers'), limit(12)));
      if (!scSnap.empty) {
        setShowcaseStreamers(
          scSnap.docs.map((d) => ({ ...(d.data() as Omit<ShowcaseStreamer, 'id'>), id: d.id }))
        );
      }
    } catch {
      // keep defaults
    }

    try {
      const cSnap = await getDocs(
        query(collection(db, 'chats'), where('type', '==', 'public'), limit(15))
      );
      if (!cSnap.empty) {
        setThreads(cSnap.docs.map((d) => ({ ...(d.data() as Omit<ChatThread, 'id'>), id: d.id })));
      }
    } catch {
      // keep defaults
    }

    try {
      const nSnap = await getDocs(
        query(collection(db, 'notifications'), where('targetUid', '==', 'all'), limit(20))
      );
      if (!nSnap.empty) {
        setNotifications(
          nSnap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              title: data.title,
              body: data.body,
              category: data.category || 'system',
              targetUid: data.targetUid,
              createdAt: data.createdAt?.toDate
                ? data.createdAt.toDate().toISOString()
                : new Date().toISOString(),
            } as NotificationItem;
          })
        );
      }
    } catch {
      // keep defaults
    }

    try {
      const extSnap = await getDocs(
        query(collection(db, 'externalLives'), where('platform', 'in', ['youtube', 'tiktok']), limit(30))
      );
      setExternalLives(
        extSnap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Omit<ExternalLive, 'id' | 'createdAt'>),
            id: d.id,
            createdAt: data.createdAt?.toDate
              ? data.createdAt.toDate().toISOString()
              : new Date().toISOString(),
          };
        })
      );
    } catch {
      // ignore
    }

    try {
      const uSnap = await getDocs(query(collection(db, 'users'), where('uid', '!=', ''), limit(100)));
      if (!uSnap.empty) {
        setJoinedUsers(uSnap.docs.map((d) => d.data() as UserProfile));
      }
    } catch {
      // ignore
    }

    try {
      const rSnap = await getDocs(
        query(collection(db, 'replays'), where('game', '!=', ''), limit(30))
      );
      const list: LiveReplay[] = rSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          hostUid: String(data.hostUid || ''),
          hostName: String(data.hostName || 'Streamer'),
          hostAvatar: data.hostAvatar || '',
          hostTeamName: data.hostTeamName || '',
          hostTeamLogo: data.hostTeamLogo || '',
          title: String(data.title || 'Live Replay'),
          game: String(data.game || 'eFootball'),
          videoUrl: String(data.videoUrl || ''),
          thumbnailUrl: data.thumbnailUrl || '',
          durationSec: Number(data.durationSec || 0),
          viewsCount: Number(data.viewsCount || 0),
          createdAt: data.createdAt?.toDate
            ? data.createdAt.toDate().toISOString()
            : new Date().toISOString(),
        };
      });
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setReplays(list);
    } catch {
      // keep existing replays
    }
  }, []);

  useEffect(() => {
    loadPublicData();
  }, [loadPublicData]);

  // Connect real-time WebSocket signaling server
  useEffect(() => {
    signaling.connect();
    const unsub = signaling.subscribe((msg) => {
      switch (msg.type) {
        case 'welcome':
          if (Array.isArray(msg.streams)) setStreams(msg.streams);
          if (typeof msg.onlineCount === 'number') setOnlineCount(msg.onlineCount);
          break;
        case 'streams:list':
          if (Array.isArray(msg.streams)) setStreams(msg.streams);
          break;
        case 'presence:online':
          if (typeof msg.onlineCount === 'number') setOnlineCount(msg.onlineCount);
          break;
        case 'match:updated':
        case 'replay:updated':
          loadPublicData();
          break;
        case 'notification:live':
          if (msg.notification) {
            setNotifications((prev) => [msg.notification, ...prev.slice(0, 29)]);
            setUnreadNotif((c) => c + 1);
            showLocalNotification(msg.notification.title, msg.notification.body);
          }
          break;
        case 'chat:message':
          if (activeTab !== 'chat') {
            setUnreadChat((c) => c + 1);
          }
          break;
        default:
          break;
      }
    });
    return unsub;
  }, [activeTab, loadPublicData]);

  const handleSignIn = async () => {
    if (auth.currentUser) return;
    try {
      await signInAnonymously(auth);
    } catch {
      setShowAuth(true);
    }
  };

  const handleOpenAdmin = () => {
    if (isAdmin) {
      setShowAdmin(true);
    } else {
      setShowAuth(true);
    }
  };

  const handleCheckEmailVerified = async () => {
    try {
      const updated = await refreshCurrentUser();
      if (updated?.emailVerified) {
        setIsEmailVerified(true);
        setVerifyNotice('Email imethibitishwa! Sasa unaweza kuhifadhi profile na kupakia picha.');
        window.setTimeout(() => setVerifyNotice(''), 3500);
      } else {
        setVerifyNotice('Bado haijathibitishwa — fungua email yako uguse link ya uthibitisho.');
      }
    } catch {
      setVerifyNotice('Imeshindwa kuangalia uthibitisho. Jaribu tena.');
    }
  };

  const handleResendEmailVerification = async () => {
    try {
      await resendVerificationEmail();
      setVerifyNotice('Link mpya imetumwa kwenye email yako.');
    } catch {
      setVerifyNotice('Imeshindwa kutuma link. Subiri kidogo ujaribu tena.');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setProfile(null);
    setIsEmailVerified(false);
    setShowAdmin(false);
    setVerifyNotice('');
    // Return smoothly to a regular player session with zero login screen
    try {
      await signInAnonymously(auth);
    } catch {
      // ignore if offline
    }
  };

  const resetUnreadChat = useCallback(() => setUnreadChat(0), []);

  const searchResults = searchQuery.trim()
    ? {
        matches: matches.filter((m) =>
          `${m.homeTeam} ${m.awayTeam} ${m.league}`.toLowerCase().includes(searchQuery.toLowerCase())
        ),
        streams: streams.filter((s) =>
          `${s.title} ${s.hostName} ${s.game}`.toLowerCase().includes(searchQuery.toLowerCase())
        ),
        teams: standings.filter((r) =>
          r.team.toLowerCase().includes(searchQuery.toLowerCase())
        ),
      }
    : null;

  return (
    <div className="min-h-screen flex flex-col text-slate-100">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-sky-400/35 bg-[#030d26]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-3 sm:px-5 h-16 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2 text-left min-w-0 shrink-0"
          >
            <BrandLogo size={42} />
            <div className="min-w-0">
              <div
                className="text-[22px] sm:text-3xl font-extrabold italic leading-none tracking-wide whitespace-nowrap"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                <span className="text-white">
                  {config.appName.replace(/\s*TV$/i, '')}{' '}
                </span>
                <span className="text-[#ffd600]">TV</span>
              </div>
              <div className="text-[8.5px] sm:text-[10px] font-bold italic tracking-wider text-sky-100/90 whitespace-nowrap mt-0.5">
                {config.tagline}
              </div>
            </div>
          </button>

          {/* Desktop Quick Nav */}
          <nav className="hidden md:flex items-center gap-5 text-xs font-extrabold tracking-wide uppercase">
            {(isCompactLiveMode
              ? ([
                  ['live', 'Live & Screen Share'],
                  ['profile', 'Server & Timu'],
                ] as const)
              : ([
                  ['home', 'Home'],
                  ['live', 'Live'],
                  ['matchday', 'Match Day'],
                  ['chat', 'Chat'],
                  ['profile', 'Profile'],
                ] as const)
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`whitespace-nowrap transition-colors pb-1 border-b-2 ${
                  activeTab === id
                    ? 'text-[#ffd600] border-[#ffd600]'
                    : 'text-slate-100 border-transparent hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Header Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSearchPanel(true)}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#061844] border border-sky-400/70 flex items-center justify-center text-white hover:border-[#ffd600]"
              aria-label="Search matches and live streams"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowNotifPanel(true);
                setUnreadNotif(0);
              }}
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#061844] border border-sky-400/70 flex items-center justify-center text-white hover:border-[#ffd600]"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotif > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] rounded-full bg-[#e51919] px-1 text-[10px] font-extrabold text-white flex items-center justify-center tabular-nums">
                  {unreadNotif}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="relative rounded-full ring-2 ring-white hover:ring-[#ffd600] transition-colors"
              aria-label="Open profile"
            >
              <AvatarImage
                src={profile?.photoUrl || '/src/assets/images/streamer_dj_ege_1798528434795.jpg'}
                name={profile?.displayName || 'Guest'}
                size={36}
                className="scale-105"
              />
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#030d26]" />
            </button>
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {!isOnline ? (
        <div className="bg-amber-600 text-slate-950 text-xs font-bold py-1.5 px-4 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5" />
          Offline Mode — showing cached E_ LIVE TV data
        </div>
      ) : null}

      {/* Email Verification Banner (only for non-anonymous email/admin accounts) */}
      {fbUser && !fbUser.isAnonymous && fbUser.email && !isEmailVerified ? (
        <div className="bg-sky-950/95 border-b border-yellow-400/40 text-sky-100 text-[11px] font-semibold py-2 px-3 flex flex-wrap items-center justify-center gap-2">
          <span>
            Thibitisha email yako (<strong>{fbUser.email}</strong>) ili kuhifadhi profile na kupakia picha.
          </span>
          <button
            type="button"
            onClick={handleCheckEmailVerified}
            className="gold-action rounded-lg px-2.5 py-1 text-[10px] font-extrabold"
          >
            Nimethibitisha
          </button>
          <button
            type="button"
            onClick={handleResendEmailVerification}
            className="blue-action rounded-lg px-2.5 py-1 text-[10px] font-bold"
          >
            Tuma Tena Link
          </button>
          {verifyNotice ? <span className="text-[#ffd600]">{verifyNotice}</span> : null}
        </div>
      ) : verifyNotice ? (
        <div className="bg-emerald-900/90 border-b border-emerald-400/40 text-emerald-100 text-[11px] font-bold py-1.5 px-3 text-center">
          {verifyNotice}
        </div>
      ) : null}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-2.5 sm:px-5 py-3 pb-24">
        {activeTab === 'home' ? (
          <HomeView
            config={config}
            matches={matches}
            standings={standings}
            streams={streams}
            showcaseStreamers={showcaseStreamers}
            onlineCount={onlineCount}
            onNavigate={setActiveTab}
            onOpenMatch={(match) => {
              setMatchToOpen(match);
              setActiveTab('matchday');
            }}
            onJoinStream={(stream) => {
              setStreamToJoin(stream);
              setActiveTab('live');
            }}
            onStartLive={() => {
              setAutoOpenStartLive(true);
              setActiveTab('live');
            }}
            onOpenAI={() => setShowAI(true)}
          />
        ) : null}

        {activeTab === 'live' ? (
          <LiveView
            streams={streams}
            replays={replays}
            externalLives={externalLives}
            joinedUsers={joinedUsers}
            currentUser={profile}
            isSignedIn={Boolean(fbUser)}
            isAdmin={isAdmin}
            dataSaver={dataSaver}
            initialStreamToJoin={streamToJoin}
            autoOpenStartModal={autoOpenStartLive}
            onClearInitial={() => {
              setStreamToJoin(null);
              setAutoOpenStartLive(false);
            }}
            onReplayAdded={(rep) =>
              setReplays((prev) => (prev.some((x) => x.id === rep.id) ? prev : [rep, ...prev]))
            }
            onReplayDeleted={(id) => setReplays((prev) => prev.filter((x) => x.id !== id))}
            onReplayViewed={(id) =>
              setReplays((prev) =>
                prev.map((x) => (x.id === id ? { ...x, viewsCount: x.viewsCount + 1 } : x))
              )
            }
            onExternalLiveAdded={(item) =>
              setExternalLives((prev) =>
                prev.some((x) => x.id === item.id)
                  ? prev.map((x) => (x.id === item.id ? item : x))
                  : [item, ...prev]
              )
            }
            onExternalLiveDeleted={(id) =>
              setExternalLives((prev) => prev.filter((x) => x.id !== id))
            }
            onRequestSignIn={handleSignIn}
          />
        ) : null}

        {activeTab === 'matchday' ? (
          <MatchDayView
            matches={matches}
            standings={standings}
            currentUser={profile}
            isSignedIn={Boolean(fbUser)}
            isAdmin={isAdmin}
            initialMatch={matchToOpen}
            onClearInitialMatch={() => setMatchToOpen(null)}
            onMatchSaved={(m) =>
              setMatches((prev) =>
                prev.some((x) => x.id === m.id) ? prev.map((x) => (x.id === m.id ? m : x)) : [m, ...prev]
              )
            }
            onMatchDeleted={(id) => setMatches((prev) => prev.filter((x) => x.id !== id))}
            onRequestSignIn={handleSignIn}
          />
        ) : null}

        {activeTab === 'chat' ? (
          <ChatView
            threads={threads}
            currentUser={profile}
            authReady={authReady}
            isSignedIn={Boolean(fbUser)}
            dataSaver={dataSaver}
            onRequestSignIn={handleSignIn}
            onUnreadReset={resetUnreadChat}
          />
        ) : null}

        {activeTab === 'profile' ? (
          <ProfileView
            userEmail={fbUser?.email || null}
            profile={profile}
            isSignedIn={Boolean(fbUser)}
            isAdmin={isAdmin}
            dataSaver={dataSaver}
            onToggleDataSaver={setDataSaver}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onProfileUpdated={(updated) => {
              setProfile(updated);
              setJoinedUsers((prev) =>
                prev.some((u) => u.uid === updated.uid)
                  ? prev.map((u) => (u.uid === updated.uid ? updated : u))
                  : [updated, ...prev]
              );
            }}
            isCompactLiveMode={isCompactLiveMode}
            isLiveCompanionDefault={isLiveCompanionDefault}
            onToggleFullApp={() => setShowFullApp((prev) => !prev)}
            onOpenAdmin={handleOpenAdmin}
          />
        ) : null}
      </main>

      {/* Fixed Bottom Navigation: Streamlined 2-tab Live companion in APK, full 5 tabs on Web */}
      <nav
        aria-label="Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-[#030e2a]/95 backdrop-blur-md border-t-2 border-[#2582ff]/80 shadow-[0_-4px_20px_rgba(14,165,233,0.25)] pb-safe"
      >
        <div
          className={`max-w-5xl mx-auto grid h-16 ${
            isCompactLiveMode ? 'grid-cols-2' : 'grid-cols-5'
          }`}
        >
          {(isCompactLiveMode
            ? [
                { id: 'live' as const, label: 'LIVE & SCREEN SHARE', icon: Tv, badge: 0 },
                { id: 'profile' as const, label: 'SERVER & TIMU', icon: UserIcon, badge: 0 },
              ]
            : [
                { id: 'home' as const, label: config.navHome || 'HOME', icon: Home, badge: 0 },
                { id: 'live' as const, label: config.navLive || 'LIVE', icon: Tv, badge: 0 },
                { id: 'matchday' as const, label: config.navMatchDay || 'MATCH DAY', icon: Trophy, badge: 0 },
                { id: 'chat' as const, label: config.navChat || 'CHAT', icon: MessageSquare, badge: unreadChat },
                { id: 'profile' as const, label: config.navProfile || 'PROFILE', icon: UserIcon, badge: 0 },
              ]
          ).map(({ id, label, icon: Icon, badge }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                  active ? 'text-[#ffd600]' : 'text-white/90 hover:text-white'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.6 : 2} />
                  {badge && badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] rounded-full bg-[#e51919] px-1 text-[10px] font-extrabold text-white flex items-center justify-center tabular-nums">
                      {badge}
                    </span>
                  ) : null}
                </div>
                <span className="text-[10px] font-extrabold tracking-wide whitespace-nowrap">
                  {label}
                </span>
                {active ? (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 rounded-t-full bg-[#ffd600] shadow-[0_0_8px_#ffd600]" />
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Search Modal */}
      {showSearchPanel ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-4 pt-16">
          <div className="navy-panel w-full max-w-lg rounded-3xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search eFootball, FC 27, Real Madrid, teams…"
                className="flex-1 rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
              />
              <button
                type="button"
                onClick={() => {
                  setShowSearchPanel(false);
                  setSearchQuery('');
                }}
                className="p-2.5 rounded-xl bg-slate-900 text-slate-200"
                aria-label="Close search"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {searchResults ? (
              <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
                {searchResults.matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMatchToOpen(m);
                      setActiveTab('matchday');
                      setShowSearchPanel(false);
                    }}
                    className="w-full rounded-xl bg-slate-950/70 p-3 text-left hover:bg-sky-900/30"
                  >
                    <span className="font-bold text-white">
                      {m.homeTeam} vs {m.awayTeam}
                    </span>
                    <span className="text-sky-300 ml-2">{m.league}</span>
                  </button>
                ))}
                {searchResults.streams.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setStreamToJoin(s);
                      setActiveTab('live');
                      setShowSearchPanel(false);
                    }}
                    className="w-full rounded-xl bg-slate-950/70 p-3 text-left hover:bg-sky-900/30"
                  >
                    <span className="font-bold text-yellow-300">LIVE:</span>{' '}
                    <span className="text-white">{s.title}</span> ({s.game})
                  </button>
                ))}
                {searchResults.teams.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setActiveTab('matchday');
                      setShowSearchPanel(false);
                    }}
                    className="w-full rounded-xl bg-slate-950/70 p-3 text-left hover:bg-sky-900/30"
                  >
                    <span className="font-bold text-white">#{r.position} {r.team}</span>{' '}
                    <span className="text-yellow-300">{r.points} PTS</span>
                  </button>
                ))}
                {!searchResults.matches.length &&
                !searchResults.streams.length &&
                !searchResults.teams.length ? (
                  <p className="text-slate-400 text-center py-6">No matching results found.</p>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-slate-400 px-1 py-2">
                Type a team, match, streamer, or game name.
              </p>
            )}
          </div>
        </div>
      ) : null}

      {/* Notifications Drawer */}
      {showNotifPanel ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-3">
          <div className="navy-panel w-full max-w-md max-h-[75vh] rounded-3xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2
                className="text-xl font-extrabold italic text-yellow-400"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                NOTIFICATIONS
              </h2>
              <button
                type="button"
                onClick={() => setShowNotifPanel(false)}
                className="p-2 rounded-full bg-slate-900 text-slate-200"
                aria-label="Close notifications"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl bg-slate-950/80 border border-sky-500/25 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-yellow-300">{n.title}</span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {formatRelativeTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{n.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Admin Login Modal (regular players enter automatically without signing up) */}
      {showAuth ? (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={() => {
            if (auth.currentUser) {
              setFbUser(auth.currentUser);
              setIsEmailVerified(Boolean(auth.currentUser.emailVerified));
              if (
                auth.currentUser.email &&
                auth.currentUser.emailVerified &&
                auth.currentUser.email.toLowerCase() === ADMIN_EMAIL
              ) {
                setShowAdmin(true);
              }
            }
          }}
        />
      ) : null}

      {/* AI Assistant Modal */}
      <AIAssistantModal
        open={showAI}
        matches={matches}
        standings={standings}
        onClose={() => setShowAI(false)}
        onOpenSettings={() => setActiveTab('profile')}
      />

      {/* Admin Dashboard Modal */}
      <AdminDashboard
        open={showAdmin && isAdmin}
        currentUserUid={fbUser?.uid}
        config={config}
        matches={matches}
        standings={standings}
        showcaseStreamers={showcaseStreamers}
        activeStreams={streams}
        chatThreads={threads}
        notifications={notifications}
        joinedUsers={joinedUsers}
        onClose={() => setShowAdmin(false)}
        onRefreshUsers={loadPublicData}
        onConfigSaved={setConfig}
        onMatchSaved={(m) =>
          setMatches((prev) =>
            prev.some((x) => x.id === m.id) ? prev.map((x) => (x.id === m.id ? m : x)) : [m, ...prev]
          )
        }
        onMatchDeleted={(id) => setMatches((prev) => prev.filter((x) => x.id !== id))}
        onStandingSaved={(row) =>
          setStandings((prev) =>
            prev.some((x) => x.id === row.id)
              ? prev.map((x) => (x.id === row.id ? row : x))
              : [...prev, row]
          )
        }
        onStandingDeleted={(id) => setStandings((prev) => prev.filter((x) => x.id !== id))}
        onStreamerSaved={(s) =>
          setShowcaseStreamers((prev) =>
            prev.some((x) => x.id === s.id) ? prev.map((x) => (x.id === s.id ? s : x)) : [...prev, s]
          )
        }
        onStreamerDeleted={(id) => setShowcaseStreamers((prev) => prev.filter((x) => x.id !== id))}
        onThreadSaved={(t) =>
          setThreads((prev) =>
            prev.some((x) => x.id === t.id) ? prev.map((x) => (x.id === t.id ? t : x)) : [...prev, t]
          )
        }
        onThreadDeleted={(id) => setThreads((prev) => prev.filter((x) => x.id !== id))}
        onNotificationDeleted={(id) => setNotifications((prev) => prev.filter((x) => x.id !== id))}
      />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ELiveTvApp />
    </AppErrorBoundary>
  );
}
