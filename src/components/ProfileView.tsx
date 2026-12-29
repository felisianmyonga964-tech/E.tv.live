import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  Camera,
  Download,
  LogIn,
  LogOut,
  Save,
  Settings,
  Shield,
  Smartphone,
  UserPlus,
  UserCheck,
  WifiLow,
} from 'lucide-react';
import { SUPPORTED_GAMES, UserProfile } from '../types';
import { signInAnonymously } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  requestPushPermission,
} from '../lib/firebase';
import { compressImageFile } from '../lib/mediaUtils';
import { apiUrl, getApiBaseUrl, hasConfiguredBackend, isCapacitorNative, setApiBaseUrl } from '../lib/apiBase';
import { signaling } from '../lib/wsClient';
import { AvatarImage, TeamCrest } from './BrandMark';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface ProfileViewProps {
  userEmail: string | null;
  profile: UserProfile | null;
  isSignedIn: boolean;
  isAdmin: boolean;
  dataSaver: boolean;
  onToggleDataSaver: (val: boolean) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onProfileUpdated: (updated: UserProfile) => void;
  onOpenAdmin: () => void;
  isCompactLiveMode?: boolean;
  isLiveCompanionDefault?: boolean;
  onToggleFullApp?: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  userEmail,
  profile,
  isSignedIn,
  isAdmin,
  dataSaver,
  onToggleDataSaver,
  onSignIn,
  onSignOut,
  onProfileUpdated,
  onOpenAdmin,
  isCompactLiveMode = false,
  isLiveCompanionDefault = false,
  onToggleFullApp,
}) => {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [favoriteGame, setFavoriteGame] = useState(profile?.favoriteGame || 'eFootball');
  const [teamName, setTeamName] = useState(profile?.teamName || '');
  const [teamLogo, setTeamLogo] = useState(profile?.teamLogo || '');
  const [photoUrl, setPhotoUrl] = useState(profile?.photoUrl || '');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [pushStatus, setPushStatus] = useState<string>('default');
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [serverSavedMsg, setServerSavedMsg] = useState('');
  const [testingServer, setTestingServer] = useState(false);
  const [serverHealth, setServerHealth] = useState<{
    ok: boolean;
    aiConfigured?: boolean;
    turnConfigured?: boolean;
    wsConnected?: boolean;
    message?: string;
  } | null>(null);
  const [community, setCommunity] = useState<UserProfile[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());

  const isNative = isCapacitorNative();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const teamLogoFileRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setUsername(profile.username);
      setBio(profile.bio || '');
      setFavoriteGame(profile.favoriteGame || 'eFootball');
      setTeamName(profile.teamName || '');
      setTeamLogo(profile.teamLogo || '');
      setPhotoUrl(profile.photoUrl || '');
    }
  }, [profile]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPushStatus(Notification.permission);
    }
  }, []);

  useEffect(() => {
    if (!isSignedIn || !profile?.uid) return;
    getDocs(query(collection(db, 'users'), where('uid', '!=', ''), limit(20)))
      .then(async (snap) => {
        const others = snap.docs
          .map((d) => d.data() as UserProfile)
          .filter((u) => u.uid !== profile.uid);
        setCommunity(others);

        const followed = new Set<string>();
        await Promise.all(
          others.slice(0, 12).map(async (u) => {
            try {
              const edge = await getDoc(doc(db, 'users', u.uid, 'followers', profile.uid));
              if (edge.exists()) followed.add(u.uid);
            } catch {
              // ignore
            }
          })
        );
        setFollowingIds(followed);
      })
      .catch(() => {});
  }, [isSignedIn, profile?.uid]);

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    try {
      // Compress heavily for 3GB RAM phones, fast loads, and compact Firestore storage
      const compressed = await compressImageFile(file, 260, 0.72);
      setPhotoUrl(compressed);
      setStatusMsg('Photo ready! Tap Save Profile to publish.');
    } catch {
      setErrorMsg('Could not process that gallery photo.');
    }
  };

  const handleTeamLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    try {
      const compressed = await compressImageFile(file, 220, 0.74);
      setTeamLogo(compressed);
      setStatusMsg('Logo ya timu iko tayari! Bonyeza Save Profile kuhifadhi.');
    } catch {
      setErrorMsg('Could not process that team logo image.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      let activeUser = auth.currentUser;
      if (!activeUser) {
        const cred = await signInAnonymously(auth);
        activeUser = cred.user;
      }
      const uid = profile?.uid || activeUser.uid;
      const defaultName =
        profile?.displayName ||
        activeUser.displayName ||
        `Player ${uid.slice(0, 4).toUpperCase()}`;
      const cleanUsername =
        username.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 32) ||
        profile?.username ||
        `player_${uid.slice(0, 6)}`;
      const updated: UserProfile = {
        uid,
        displayName: displayName.trim().slice(0, 60) || defaultName,
        username: cleanUsername.length >= 2 ? cleanUsername : `player_${uid.slice(0, 6)}`,
        bio: bio.trim().slice(0, 240),
        favoriteGame,
        teamName: teamName.trim().slice(0, 40),
        teamLogo,
        photoUrl,
        followersCount: profile?.followersCount ?? 0,
        followingCount: profile?.followingCount ?? 0,
      };

      await setDoc(
        doc(db, 'users', updated.uid),
        {
          uid: updated.uid,
          displayName: updated.displayName,
          username: updated.username,
          bio: updated.bio,
          favoriteGame: updated.favoriteGame,
          teamName: updated.teamName || '',
          teamLogo: updated.teamLogo || '',
          photoUrl: updated.photoUrl,
          followersCount: updated.followersCount,
          followingCount: updated.followingCount,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      onProfileUpdated(updated);
      setStatusMsg('Profile na logo ya timu zimehifadhiwa!');
    } catch (err) {
      setErrorMsg('Imeshindwa kuhifadhi profile. Angalia mtandao wako kisha ujaribu tena.');
      console.error('Save profile error:', err);
    } finally {
      setSaving(false);
    }
  };

  const toggleFollow = async (target: UserProfile) => {
    if (!profile) return;
    const isFollowing = followingIds.has(target.uid);
    const nextSet = new Set(followingIds);

    try {
      const edgeRef = doc(db, 'users', target.uid, 'followers', profile.uid);
      const targetRef = doc(db, 'users', target.uid);
      const selfRef = doc(db, 'users', profile.uid);

      if (isFollowing) {
        nextSet.delete(target.uid);
        await deleteDoc(edgeRef);
        await updateDoc(targetRef, { followersCount: increment(-1), updatedAt: serverTimestamp() });
        await updateDoc(selfRef, { followingCount: increment(-1), updatedAt: serverTimestamp() });
      } else {
        nextSet.add(target.uid);
        await setDoc(edgeRef, { followerUid: profile.uid, createdAt: serverTimestamp() });
        await updateDoc(targetRef, { followersCount: increment(1), updatedAt: serverTimestamp() });
        await updateDoc(selfRef, { followingCount: increment(1), updatedAt: serverTimestamp() });
      }
      setFollowingIds(nextSet);
      setCommunity((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? { ...u, followersCount: Math.max(0, u.followersCount + (isFollowing ? -1 : 1)) }
            : u
        )
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${target.uid}/followers`);
    }
  };

  const enableNotifications = async () => {
    const res = await requestPushPermission();
    setPushStatus(res);
    if (profile && res === 'granted') {
      await setDoc(
        doc(db, 'users', profile.uid, 'private', 'info'),
        {
          email: userEmail || '',
          dataSaver,
          notificationsEnabled: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }
  };

  const handleSaveAndTestServer = async (autoTestOnly = false) => {
    if (!autoTestOnly) {
      setApiBaseUrl(serverUrlInput);
      signaling.reconnectNow();
      setServerSavedMsg('URL imehifadhiwa — inapima server…');
    }
    if (!hasConfiguredBackend()) {
      setServerSavedMsg('');
      setServerHealth({
        ok: false,
        wsConnected: false,
        message: 'Weka Server URL (https://...) kisha bonyeza Save & Test.',
      });
      return;
    }
    setTestingServer(true);
    try {
      const res = await fetch(apiUrl('/api/health'));
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error(`HTTP ${res.status} — hakikisha URL ni sahihi na server iko live.`);
      }
      const data = await res.json();
      setServerHealth({
        ok: Boolean(data.ok),
        aiConfigured: Boolean(data.aiConfigured),
        turnConfigured: Boolean(data.turnConfigured),
        wsConnected: signaling.connected,
        message: data.ok ? 'Server imeunganishwa kikamilifu!' : 'Server haikujibu sawa.',
      });
      setServerSavedMsg('');
    } catch (err) {
      setServerSavedMsg('');
      setServerHealth({
        ok: false,
        wsConnected: signaling.connected,
        message:
          err instanceof Error && err.message.includes('HTTP')
            ? err.message
            : 'Imeshindwa kufikia server. Angalia URL au mtandao wako.',
      });
    } finally {
      setTestingServer(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="stadium-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="relative">
            <AvatarImage
              src={photoUrl || profile?.photoUrl}
              name={displayName || profile?.displayName || 'Guest'}
              size={74}
              className="ring-3 ring-yellow-400"
            />
            {isSignedIn ? (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={handleGalleryUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-yellow-400 text-slate-950 flex items-center justify-center shadow-lg"
                  aria-label="Upload profile photo from gallery"
                >
                  <Camera className="w-4 h-4" />
                </button>
              </>
            ) : null}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-xl font-extrabold text-white truncate">
                {profile?.displayName || 'Guest Gamer'}
              </h1>
              {teamLogo || teamName ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#061844] border border-yellow-400/50 px-2 py-0.5 text-[10px] font-bold text-[#ffd600] shrink-0">
                  <TeamCrest
                    name={teamName || 'My Team'}
                    shortName={(teamName || 'FC').slice(0, 3).toUpperCase()}
                    logo={teamLogo}
                    color="#2563eb"
                    size={16}
                  />
                  {teamName || 'My Team'}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-sky-200 truncate">
              {profile
                ? `@${profile.username}${userEmail ? ` · ${userEmail}` : ''}`
                : 'Inaandaa profile yako…'}
            </p>
            {profile ? (
              <div className="flex items-center gap-4 mt-2 text-xs tabular-nums">
                <span>
                  <strong className="text-yellow-400">{profile.followersCount}</strong>{' '}
                  <span className="text-slate-300">Followers</span>
                </span>
                <span>
                  <strong className="text-yellow-400">{profile.followingCount}</strong>{' '}
                  <span className="text-slate-300">Following</span>
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAdmin}
            className="gold-action rounded-xl px-4 py-2.5 text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Shield className="w-4 h-4" />
            Admin Dashboard
          </button>

          {isSignedIn && userEmail ? (
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-xl border border-sky-500/40 bg-slate-900 px-4 py-2.5 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5"
            >
              <LogOut className="w-4 h-4" />
              Sign Out Admin
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Edit Profile Form */}
        <div className="lg:col-span-7 navy-panel rounded-2xl p-4 sm:p-5 space-y-4">
          <h2
            className="text-xl font-extrabold italic text-yellow-400"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            PLAYER PROFILE
          </h2>

          <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-sky-200 mb-1">Display Name</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-sky-200 mb-1">Username</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    maxLength={32}
                    className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-sky-200 mb-1">Bio</label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={240}
                  rows={2}
                  placeholder="Share your favorite squad, eFootball division, or Bus convoy route…"
                  className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-sky-200 mb-1">Favorite Live Game</label>
                <select
                  value={favoriteGame}
                  onChange={(e) => setFavoriteGame(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                >
                  {SUPPORTED_GAMES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              {/* Custom Team Name & Logo Upload */}
              <div className="rounded-2xl bg-slate-950/70 border border-yellow-400/35 p-3.5 space-y-2.5">
                <div className="text-xs font-extrabold text-[#ffd600]">
                  MY TEAM &amp; LOGO (TIMU YANGU)
                </div>
                <div className="flex items-center gap-3">
                  <TeamCrest
                    name={teamName || displayName || 'My Team'}
                    shortName={(teamName || 'FC').slice(0, 3).toUpperCase()}
                    logo={teamLogo}
                    color="#2563eb"
                    size={52}
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <input
                      type="text"
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      maxLength={40}
                      placeholder="Jina la timu yako (mf. Simba SC, My FC)"
                      className="w-full rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={teamLogoFileRef}
                        type="file"
                        accept="image/*"
                        onChange={handleTeamLogoUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => teamLogoFileRef.current?.click()}
                        className="blue-action rounded-lg px-3 py-1.5 text-[11px] font-bold inline-flex items-center gap-1.5"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Badilisha Logo ya Timu
                      </button>
                      {teamLogo ? (
                        <button
                          type="button"
                          onClick={() => setTeamLogo('')}
                          className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-300"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              {statusMsg ? <p className="text-xs text-emerald-300 font-semibold">{statusMsg}</p> : null}
              {errorMsg ? <p className="text-xs text-red-300 font-semibold">{errorMsg}</p> : null}

              <button
                type="submit"
                disabled={saving}
                className="gold-action rounded-xl px-5 py-2.5 text-xs font-extrabold inline-flex items-center gap-2 disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving…' : 'Save Profile'}
              </button>
            </form>
        </div>

        {/* Settings: 3GB RAM Data Saver, Push, PWA Install, Setup Guide */}
        <div className="lg:col-span-5 navy-panel rounded-2xl p-4 sm:p-5 space-y-3">
          <h2
            className="text-xl font-extrabold italic text-yellow-400"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ANDROID & APP SETTINGS
          </h2>

          {isLiveCompanionDefault && onToggleFullApp ? (
            <div className="rounded-xl bg-sky-950/70 border border-yellow-400/40 p-3 space-y-2 text-[11px] text-sky-100">
              <p>
                <strong className="text-[#ffd600]">
                  {isCompactLiveMode ? 'Live & Screen Share Mode:' : 'App Kamili Mode:'}
                </strong>{' '}
                {isCompactLiveMode
                  ? 'App hii ya Android imefunguliwa kwa ajili ya kuona Live na kushare screen tu (kujiunga na usimamizi wote ni kwenye Web).'
                  : 'Unaona tab zote za Home, Live, Match Day, Chat na Profile ndani ya APK.'}
              </p>
              <button
                type="button"
                onClick={onToggleFullApp}
                className="blue-action rounded-lg px-3 py-1.5 text-[11px] font-bold"
              >
                {isCompactLiveMode ? 'Fungua App Kamili' : 'Rudi Live Mode Pekee'}
              </button>
            </div>
          ) : null}

          <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-950/70 border border-sky-500/30 p-3 cursor-pointer">
            <div className="flex items-center gap-2.5">
              <WifiLow className="w-5 h-5 text-yellow-400 shrink-0" />
              <div>
                <div className="text-xs font-bold text-white">Low Data & 3GB RAM Mode</div>
                <div className="text-[11px] text-slate-400">Reduces animations, image sizes & WebRTC bitrate</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={dataSaver}
              onChange={(e) => onToggleDataSaver(e.target.checked)}
              className="w-5 h-5 accent-yellow-400 shrink-0"
            />
          </label>

          <button
            type="button"
            onClick={enableNotifications}
            className="w-full rounded-xl bg-slate-950/70 border border-sky-500/30 p-3 flex items-center justify-between hover:border-sky-400 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Bell className="w-5 h-5 text-sky-400 shrink-0" />
              <div>
                <div className="text-xs font-bold text-white">Push Notifications (FCM)</div>
                <div className="text-[11px] text-slate-400">
                  Status: {pushStatus === 'granted' ? 'Enabled' : pushStatus === 'denied' ? 'Blocked in browser' : 'Tap to enable'}
                </div>
              </div>
            </div>
          </button>

          {!isInstalled && isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="w-full blue-action rounded-xl p-3 flex items-center justify-center gap-2 text-xs font-extrabold"
            >
              <Download className="w-4 h-4" />
              Install E_ LIVE TV App on Android
            </button>
          ) : isIOS && !isInstalled ? (
            <div className="rounded-xl bg-sky-950/60 border border-sky-500/30 p-3 text-[11px] text-sky-100">
              <strong className="text-yellow-300">Install on iPhone:</strong> Tap Share → Add to Home Screen.
            </div>
          ) : null}

          <div className="rounded-xl bg-slate-950/70 border border-sky-500/30 p-3 space-y-2.5">
            <div className="text-xs font-bold text-white">APK Backend Server URL</div>
            <div className="text-[10.5px] text-slate-400 leading-snug">
              Weka URL ya server yako ya E_ LIVE TV (https://...) ili <strong>AI Assistant</strong>, <strong>Live Streaming</strong>, na <strong>Upload ya picha/video</strong> zifanye kazi ndani ya Android APK.
            </div>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={serverUrlInput}
                onChange={(e) => {
                  setServerUrlInput(e.target.value);
                  setServerSavedMsg('');
                  setServerHealth(null);
                }}
                placeholder="https://your-server.run.app"
                className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-sky-500/40 px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:ring-2 focus:ring-yellow-400"
              />
              <button
                type="button"
                disabled={testingServer}
                onClick={() => handleSaveAndTestServer(false)}
                className="blue-action rounded-lg px-3 py-1.5 text-[11px] font-bold shrink-0 disabled:opacity-60"
              >
                {testingServer ? 'Testing…' : 'Save & Test'}
              </button>
            </div>
            {serverSavedMsg ? (
              <div className="text-[10.5px] text-emerald-300 font-semibold">{serverSavedMsg}</div>
            ) : null}
            {serverHealth ? (
              <div
                className={`rounded-lg border p-2.5 text-[10.5px] space-y-1 ${
                  serverHealth.ok
                    ? 'bg-emerald-950/50 border-emerald-400/40 text-emerald-100'
                    : 'bg-red-950/50 border-red-400/40 text-red-100'
                }`}
              >
                <div className="font-bold">{serverHealth.message}</div>
                {serverHealth.ok ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] opacity-90">
                    <span>API: OK</span>
                    <span>AI Gemini: {serverHealth.aiConfigured ? 'OK' : 'Missing Key'}</span>
                    <span>WebRTC: {serverHealth.turnConfigured ? 'TURN + STUN' : 'STUN Ready'}</span>
                    <span>Live WS: {serverHealth.wsConnected ? 'Connected' : 'Connecting…'}</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setShowSetupGuide((v) => !v)}
            className="w-full rounded-xl bg-slate-950/70 border border-sky-500/30 p-3 flex items-center gap-2.5 text-left hover:border-yellow-400"
          >
            <Settings className="w-5 h-5 text-yellow-400 shrink-0" />
            <div>
              <div className="text-xs font-bold text-white">External Services & GitHub Guide</div>
              <div className="text-[11px] text-slate-400">Firebase, TURN server, FCM VAPID & Android MediaProjection</div>
            </div>
          </button>

          {showSetupGuide ? (
            <div className="rounded-xl bg-slate-950 border border-sky-500/30 p-3.5 text-[11px] text-slate-200 space-y-2 leading-relaxed">
              <p>
                <strong className="text-yellow-300">1. Firebase:</strong> Authentication (Google), Firestore rules (`firestore.rules`), and Storage rules (`storage.rules`) are included.
              </p>
              <p>
                <strong className="text-yellow-300">2. WebRTC TURN Server:</strong> Add `TURN_SERVER_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` in server env vars for reliable mobile 4G/5G screen sharing across NATs.
              </p>
              <p>
                <strong className="text-yellow-300">3. FCM Push:</strong> Add `VITE_FCM_VAPID_KEY` from Firebase Console → Cloud Messaging and paste your web config in `public/firebase-messaging-sw.js`.
              </p>
              <p>
                <strong className="text-yellow-300">4. Native Android MediaProjection:</strong> Wrap this app in Capacitor/Android Studio using the Kotlin foreground service snippet in `android-kotlin-bridge/README.md`.
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {/* Community Gamers & Followers */}
      {isSignedIn && community.length > 0 ? (
        <section className="navy-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-yellow-400" />
            <h3 className="text-sm font-extrabold text-yellow-400 tracking-wide">DISCOVER PLAYERS</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {community.map((u) => {
              const following = followingIds.has(u.uid);
              return (
                <div
                  key={u.uid}
                  className="rounded-xl bg-slate-950/70 border border-sky-500/25 p-3 flex items-center gap-3"
                >
                  <AvatarImage src={u.photoUrl} name={u.displayName} size={42} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-bold text-white truncate">{u.displayName}</span>
                      {u.teamLogo || u.teamName ? (
                        <span className="inline-flex items-center gap-1 shrink-0 rounded bg-[#061844] px-1.5 py-0.5 text-[9px] font-bold text-[#ffd600]">
                          <TeamCrest
                            name={u.teamName || u.displayName}
                            shortName={(u.teamName || 'FC').slice(0, 3).toUpperCase()}
                            logo={u.teamLogo || ''}
                            color="#2563eb"
                            size={14}
                          />
                          {u.teamName ? <span className="truncate max-w-[60px]">{u.teamName}</span> : null}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-sky-300 truncate">
                      @{u.username} · {u.followersCount} followers
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFollow(u)}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 ${
                      following
                        ? 'bg-sky-900 text-sky-200 border border-sky-400/40'
                        : 'bg-yellow-400 text-slate-950'
                    }`}
                  >
                    {following ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                    {following ? 'Following' : 'Follow'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
};
