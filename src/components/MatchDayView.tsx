import React, { useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  BarChart3,
  Bot,
  Calendar,
  ImagePlus,
  Info,
  Plus,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  MatchAnalysisResult,
  MatchItem,
  StandingRow,
  UserProfile,
} from '../types';
import { signInAnonymously } from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase';
import { signaling } from '../lib/wsClient';
import { TeamCrest } from './BrandMark';
import { compressImageFile, formatClock } from '../lib/mediaUtils';

interface MatchDayViewProps {
  matches: MatchItem[];
  standings: StandingRow[];
  currentUser: UserProfile | null;
  isSignedIn: boolean;
  isAdmin: boolean;
  initialMatch: MatchItem | null;
  onClearInitialMatch: () => void;
  onMatchSaved: (match: MatchItem) => void;
  onMatchDeleted: (id: string) => void;
  onRequestSignIn: () => void;
}

export const MatchDayView: React.FC<MatchDayViewProps> = ({
  matches,
  standings,
  currentUser,
  isSignedIn,
  isAdmin,
  initialMatch,
  onClearInitialMatch,
  onMatchSaved,
  onMatchDeleted,
  onRequestSignIn,
}) => {
  const [section, setSection] = useState<'matches' | 'standings'>('matches');
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'upcoming' | 'finished'>('all');
  const [selectedMatch, setSelectedMatch] = useState<MatchItem | null>(initialMatch);
  const [analysis, setAnalysis] = useState<MatchAnalysisResult | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState('');

  // Post / Edit Match Day Modal state
  const [showPostModal, setShowPostModal] = useState(false);
  const [savingPost, setSavingPost] = useState(false);
  const [postError, setPostError] = useState('');
  const [actionError, setActionError] = useState('');
  const [postDraft, setPostDraft] = useState<MatchItem>({
    id: `match_${Date.now()}`,
    homeTeam: '',
    awayTeam: '',
    homeShort: 'HOM',
    awayShort: 'AWY',
    homeLogo: '',
    awayLogo: '',
    homeColor: '#2563eb',
    awayColor: '#ef4444',
    homeScore: 0,
    awayScore: 0,
    status: 'upcoming',
    league: 'eFootball League',
    kickoffLabel: 'Today 20:00',
    minute: 0,
    second: 0,
    isFeatured: false,
    venue: 'E_ LIVE TV Arena',
    statsSummary: 'Possession: 50% - 50% | Shots: 0 - 0',
    predictionInfo: 'Community Match Day — for football information only.',
    h2hSummary: 'New matchup on E_ LIVE TV.',
    bgImageUrl: '',
  });

  React.useEffect(() => {
    if (initialMatch) {
      setSelectedMatch(initialMatch);
      setAnalysis(null);
      setAnalysisError('');
      onClearInitialMatch();
    }
  }, [initialMatch, onClearInitialMatch]);

  const filteredMatches =
    statusFilter === 'all' ? matches : matches.filter((m) => m.status === statusFilter);

  const sortedStandings = [...standings].sort((a, b) => a.position - b.position);

  const runAiAnalysis = async (match: MatchItem) => {
    setAnalysisError('');
    if (!hasConfiguredBackend()) {
      setAnalysisError(
        'APK haijaunganishwa na server ya AI bado. Weka Server URL kwenye Profile → Settings.'
      );
      return;
    }
    setAnalysisLoading(true);
    try {
      const res = await fetch(apiUrl('/api/ai/analyze-match'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          league: match.league,
          score: `${match.homeScore} - ${match.awayScore} (${match.status})`,
          statsSummary: match.statsSummary,
          h2hSummary: match.h2hSummary,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(`Server haijibu AI kwa usahihi (HTTP ${res.status}).`);
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      setAnalysis(data as MatchAnalysisResult);
    } catch (err: unknown) {
      setAnalysisError(err instanceof Error ? err.message : 'Unable to run match analysis.');
    } finally {
      setAnalysisLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            className="text-2xl sm:text-3xl font-extrabold italic text-yellow-400 tracking-wide"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            MATCH DAY & STANDINGS
          </h1>
          <p className="text-xs text-sky-200 mt-0.5">
            Live scores, schedules, head-to-head stats & informational analysis (no betting).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPostError('');
              setActionError('');
              setPostDraft({
                id: `match_${Date.now()}`,
                homeTeam: currentUser?.teamName || '',
                awayTeam: '',
                homeShort: (currentUser?.teamName || 'HOM').slice(0, 3).toUpperCase(),
                awayShort: 'AWY',
                homeLogo: currentUser?.teamLogo || '',
                awayLogo: '',
                homeColor: '#2563eb',
                awayColor: '#ef4444',
                homeScore: 0,
                awayScore: 0,
                status: 'live',
                league: currentUser?.favoriteGame || 'eFootball League',
                kickoffLabel: 'Today 20:00',
                minute: 0,
                second: 0,
                isFeatured: false,
                venue: 'E_ LIVE TV Arena',
                statsSummary: 'Possession: 50% - 50% | Shots: 0 - 0',
                predictionInfo: 'Community Match Day — for information only.',
                h2hSummary: 'Community matchup on E_ LIVE TV.',
                bgImageUrl: '',
              });
              setShowPostModal(true);
            }}
            className="gold-action rounded-xl px-3.5 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Post Match Day
          </button>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#071636] border border-sky-500/30">
            <button
              type="button"
              onClick={() => setSection('matches')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap ${
                section === 'matches' ? 'bg-yellow-400 text-slate-950' : 'text-sky-100 hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" /> Matches
            </button>
            <button
              type="button"
              onClick={() => setSection('standings')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap ${
                section === 'standings' ? 'bg-yellow-400 text-slate-950' : 'text-sky-100 hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" /> Standings
            </button>
          </div>
        </div>
      </div>

      {section === 'matches' ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {(['all', 'live', 'upcoming', 'finished'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold capitalize whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-sky-500 text-white'
                    : 'bg-[#071636] text-sky-200 border border-sky-500/30'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredMatches.map((match) => (
              <button
                key={match.id}
                type="button"
                onClick={() => {
                  setSelectedMatch(match);
                  setAnalysis(null);
                  setAnalysisError('');
                }}
                className="stadium-card rounded-2xl p-4 text-left hover:border-yellow-400 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold text-sky-200 truncate">{match.league}</span>
                  {match.status === 'live' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      LIVE · {formatClock(match.minute, match.second)}
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-yellow-300">{match.kickoffLabel}</span>
                  )}
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <TeamCrest
                      name={match.homeTeam}
                      shortName={match.homeShort}
                      logo={match.homeLogo}
                      color={match.homeColor}
                      size={48}
                    />
                    <span className="text-xs font-extrabold text-white line-clamp-1">{match.homeTeam}</span>
                  </div>

                  <div className="text-center">
                    <div
                      className="text-3xl font-extrabold text-white tabular-nums"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {match.homeScore} - {match.awayScore}
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <TeamCrest
                      name={match.awayTeam}
                      shortName={match.awayShort}
                      logo={match.awayLogo}
                      color={match.awayColor}
                      size={48}
                    />
                    <span className="text-xs font-extrabold text-white line-clamp-1">{match.awayTeam}</span>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-sky-400/20 flex items-center justify-between gap-2 text-[11px] text-sky-200">
                  <span className="truncate">
                    {match.venue}
                    {match.createdByName ? ` · by ${match.createdByName}` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-yellow-300 shrink-0">
                    <BarChart3 className="w-3.5 h-3.5" /> Stats & H2H
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="navy-panel rounded-2xl p-4 overflow-x-auto">
          <table className="w-full text-xs sm:text-sm tabular-nums min-w-[460px]">
            <thead>
              <tr className="border-b border-sky-500/30 text-[11px] font-bold text-sky-300">
                <th className="text-left py-2 pr-2">#</th>
                <th className="text-left py-2 pr-3">TEAM</th>
                <th className="text-center py-2 px-1.5">P</th>
                <th className="text-center py-2 px-1.5">W</th>
                <th className="text-center py-2 px-1.5">D</th>
                <th className="text-center py-2 px-1.5">L</th>
                <th className="text-center py-2 px-1.5">GF</th>
                <th className="text-center py-2 px-1.5">GA</th>
                <th className="text-center py-2 px-1.5">GD</th>
                <th className="text-right py-2 pl-2">PTS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-900/60">
              {sortedStandings.map((row) => (
                <tr key={row.id} className="hover:bg-sky-900/25">
                  <td className="py-2.5 pr-2 font-extrabold text-slate-200">{row.position}</td>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2.5">
                      <TeamCrest
                        name={row.team}
                        shortName={row.shortName}
                        logo={row.logo}
                        color={row.color}
                        size={28}
                      />
                      <div>
                        <div className="font-bold text-white">{row.team}</div>
                        <div className="text-[11px] text-sky-300">{row.league}</div>
                      </div>
                    </div>
                  </td>
                  <td className="text-center py-2.5 px-1.5 text-slate-200">{row.played}</td>
                  <td className="text-center py-2.5 px-1.5 text-slate-200">{row.won}</td>
                  <td className="text-center py-2.5 px-1.5 text-slate-200">{row.draw}</td>
                  <td className="text-center py-2.5 px-1.5 text-slate-200">{row.lost}</td>
                  <td className="text-center py-2.5 px-1.5 text-slate-200">{row.gf}</td>
                  <td className="text-center py-2.5 px-1.5 text-slate-200">{row.ga}</td>
                  <td className="text-center py-2.5 px-1.5 text-sky-200">
                    {row.gd > 0 ? `+${row.gd}` : row.gd}
                  </td>
                  <td className="text-right py-2.5 pl-2">
                    <span
                      className={`inline-flex min-w-[38px] justify-center rounded-md px-2 py-0.5 font-extrabold ${
                        row.position <= 3
                          ? 'bg-yellow-400 text-slate-950'
                          : 'bg-sky-900/80 text-white'
                      }`}
                    >
                      {row.points}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Match Stats, Informational Predictions & H2H Sheet */}
      {selectedMatch ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-3">
          <div className="navy-panel w-full max-w-lg rounded-3xl p-5 max-h-[88vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-yellow-400 uppercase tracking-wide">
                {selectedMatch.league} · Match Analysis
              </span>
              <button
                type="button"
                onClick={() => setSelectedMatch(null)}
                className="p-2 rounded-full bg-slate-900 text-slate-300 hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close match details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="stadium-card rounded-2xl p-4 grid grid-cols-3 items-center text-center gap-2">
              <div className="flex flex-col items-center gap-1.5">
                <TeamCrest
                  name={selectedMatch.homeTeam}
                  shortName={selectedMatch.homeShort}
                  logo={selectedMatch.homeLogo}
                  color={selectedMatch.homeColor}
                  size={52}
                />
                <span className="text-xs font-extrabold text-white">{selectedMatch.homeTeam}</span>
              </div>
              <div>
                <div
                  className="text-4xl font-extrabold text-white tabular-nums"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {selectedMatch.homeScore} - {selectedMatch.awayScore}
                </div>
                <div className="text-[11px] font-bold text-yellow-300 mt-1">
                  {selectedMatch.status === 'live'
                    ? formatClock(selectedMatch.minute, selectedMatch.second)
                    : selectedMatch.kickoffLabel}
                </div>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <TeamCrest
                  name={selectedMatch.awayTeam}
                  shortName={selectedMatch.awayShort}
                  logo={selectedMatch.awayLogo}
                  color={selectedMatch.awayColor}
                  size={52}
                />
                <span className="text-xs font-extrabold text-white">{selectedMatch.awayTeam}</span>
              </div>
            </div>

            {isAdmin ||
            Boolean(
              (currentUser?.uid || auth.currentUser?.uid) &&
                selectedMatch.createdByUid === (currentUser?.uid || auth.currentUser?.uid)
            ) ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/75 border border-yellow-400/30 p-2.5 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        setActionError('');
                        try {
                          const updated: MatchItem = {
                            ...selectedMatch,
                            homeScore: Math.min(99, selectedMatch.homeScore + 1),
                            status: 'live',
                          };
                          const { id, ...rawData } = updated;
                          const cleanData = Object.fromEntries(
                            Object.entries(rawData).filter(([, v]) => v !== undefined)
                          );
                          await setDoc(doc(db, 'matches', id), {
                            ...cleanData,
                            updatedAt: serverTimestamp(),
                          });
                          onMatchSaved(updated);
                          setSelectedMatch(updated);
                          signaling.send({ type: 'match:broadcast' });
                        } catch {
                          setActionError('Imeshindwa kusasisha matokeo. Jaribu tena.');
                        }
                      }}
                      className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white"
                    >
                      +1 {selectedMatch.homeShort}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setActionError('');
                        try {
                          const updated: MatchItem = {
                            ...selectedMatch,
                            awayScore: Math.min(99, selectedMatch.awayScore + 1),
                            status: 'live',
                          };
                          const { id, ...rawData } = updated;
                          const cleanData = Object.fromEntries(
                            Object.entries(rawData).filter(([, v]) => v !== undefined)
                          );
                          await setDoc(doc(db, 'matches', id), {
                            ...cleanData,
                            updatedAt: serverTimestamp(),
                          });
                          onMatchSaved(updated);
                          setSelectedMatch(updated);
                          signaling.send({ type: 'match:broadcast' });
                        } catch {
                          setActionError('Imeshindwa kusasisha matokeo. Jaribu tena.');
                        }
                      }}
                      className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white"
                    >
                      +1 {selectedMatch.awayShort}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPostDraft(selectedMatch);
                        setPostError('');
                        setSelectedMatch(null);
                        setShowPostModal(true);
                      }}
                      className="rounded-lg bg-sky-600/40 border border-sky-400/40 px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setActionError('');
                        try {
                          await deleteDoc(doc(db, 'matches', selectedMatch.id));
                          onMatchDeleted(selectedMatch.id);
                          signaling.send({ type: 'match:broadcast' });
                          setSelectedMatch(null);
                        } catch {
                          setActionError('Imeshindwa kufuta mechi hii.');
                        }
                      }}
                      className="rounded-lg bg-red-950 border border-red-500/40 p-1.5 text-red-300"
                      aria-label="Delete match day"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {actionError ? <p className="text-[11px] text-red-300 font-semibold">{actionError}</p> : null}
              </div>
            ) : null}

            <div className="space-y-3 text-xs">
              <div className="rounded-xl bg-slate-950/70 border border-sky-500/25 p-3.5">
                <h4 className="font-extrabold text-sky-300 mb-1">Match Statistics</h4>
                <p className="text-slate-100 leading-relaxed">{selectedMatch.statsSummary}</p>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-sky-500/25 p-3.5">
                <h4 className="font-extrabold text-sky-300 mb-1">Head-to-Head (H2H)</h4>
                <p className="text-slate-100 leading-relaxed">{selectedMatch.h2hSummary}</p>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-yellow-400/30 p-3.5">
                <h4 className="font-extrabold text-yellow-300 mb-1">Informational Outlook</h4>
                <p className="text-slate-100 leading-relaxed">{selectedMatch.predictionInfo}</p>
                <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
                  <Info className="w-3.5 h-3.5 shrink-0" /> For football information only — no betting.
                </p>
              </div>
            </div>

            {/* Server-side Gemini Tactical Breakdown */}
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={analysisLoading}
                onClick={() => runAiAnalysis(selectedMatch)}
                className="w-full gold-action rounded-xl py-3 text-xs font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Bot className="w-4 h-4" />
                {analysisLoading ? 'Analyzing Match with AI…' : 'Generate AI Tactical Breakdown'}
              </button>

              {analysisError ? (
                <p className="text-xs text-red-300 bg-red-950/50 border border-red-500/40 rounded-xl p-3">
                  {analysisError}
                </p>
              ) : null}

              {analysis ? (
                <div className="rounded-2xl bg-sky-950/60 border border-sky-400/40 p-4 space-y-3 text-xs">
                  <div>
                    <div className="flex justify-between font-bold text-slate-100 mb-1.5 tabular-nums">
                      <span>{selectedMatch.homeShort} {analysis.homeWinPct}%</span>
                      <span>Draw {analysis.drawPct}%</span>
                      <span>{selectedMatch.awayShort} {analysis.awayWinPct}%</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-900">
                      <div style={{ width: `${analysis.homeWinPct}%` }} className="bg-yellow-400" />
                      <div style={{ width: `${analysis.drawPct}%` }} className="bg-slate-400" />
                      <div style={{ width: `${analysis.awayWinPct}%` }} className="bg-sky-400" />
                    </div>
                  </div>
                  <p className="text-slate-100 leading-relaxed">{analysis.tacticalSummary}</p>
                  {analysis.keyBattles?.length ? (
                    <ul className="list-disc list-inside space-y-1 text-sky-100">
                      {analysis.keyBattles.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="text-yellow-300 font-semibold">{analysis.infoOutlook}</p>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Post / Edit Match Day Modal (for signed-in users & admins) */}
      {showPostModal ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!postDraft.homeTeam.trim() || !postDraft.awayTeam.trim()) {
                setPostError('Weka majina ya timu zote mbili (Home na Away).');
                return;
              }
              setSavingPost(true);
              setPostError('');
              try {
                let activeUser = auth.currentUser;
                if (!activeUser) {
                  const cred = await signInAnonymously(auth);
                  activeUser = cred.user;
                }
                const id = postDraft.id.replace(/[^a-zA-Z0-9_-]/g, '') || `match_${Date.now()}`;
                const homeScore = Math.max(0, Math.min(99, Math.floor(Number(postDraft.homeScore) || 0)));
                const awayScore = Math.max(0, Math.min(99, Math.floor(Number(postDraft.awayScore) || 0)));
                const clean: MatchItem = {
                  ...postDraft,
                  id,
                  homeTeam: postDraft.homeTeam.trim().slice(0, 60),
                  awayTeam: postDraft.awayTeam.trim().slice(0, 60),
                  homeShort: (postDraft.homeShort || postDraft.homeTeam.slice(0, 3)).toUpperCase().slice(0, 6),
                  awayShort: (postDraft.awayShort || postDraft.awayTeam.slice(0, 3)).toUpperCase().slice(0, 6),
                  homeScore,
                  awayScore,
                  league: (postDraft.league || 'eFootball League').trim().slice(0, 60),
                  kickoffLabel: (postDraft.kickoffLabel || 'Today 20:00').trim().slice(0, 40),
                  venue: (postDraft.venue || 'E_ LIVE TV Arena').trim().slice(0, 80),
                  createdByUid: postDraft.createdByUid || activeUser.uid,
                  createdByName:
                    postDraft.createdByName ||
                    currentUser?.displayName ||
                    activeUser.displayName ||
                    `Player ${activeUser.uid.slice(0, 4).toUpperCase()}`,
                };
                const { id: _ignore, ...rawData } = clean;
                const cleanData = Object.fromEntries(
                  Object.entries(rawData).filter(([, v]) => v !== undefined)
                );
                await setDoc(doc(db, 'matches', id), {
                  ...cleanData,
                  updatedAt: serverTimestamp(),
                });
                onMatchSaved(clean);
                signaling.send({ type: 'match:broadcast' });
                setShowPostModal(false);
              } catch (err: unknown) {
                setPostError(err instanceof Error ? err.message : 'Imeshindwa kuhifadhi Match Day.');
              } finally {
                setSavingPost(false);
              }
            }}
            className="navy-panel w-full max-w-lg rounded-3xl p-5 max-h-[90vh] overflow-y-auto space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2
                className="text-xl font-extrabold italic text-[#ffd600]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                POST MATCH DAY
              </h2>
              <button
                type="button"
                onClick={() => setShowPostModal(false)}
                className="p-2 rounded-full bg-slate-900 text-slate-300"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] text-sky-200">
              Match Day utakayopost itaonekana kwenye mzunguko wa juu wa Home (kila sekunde 3) na kwenye orodha yote ya Match Day.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                placeholder="Home Team"
                value={postDraft.homeTeam}
                onChange={(e) => setPostDraft({ ...postDraft, homeTeam: e.target.value })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              />
              <input
                placeholder="Away Team"
                value={postDraft.awayTeam}
                onChange={(e) => setPostDraft({ ...postDraft, awayTeam: e.target.value })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              />
              <label className="cursor-pointer rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-sky-100 inline-flex items-center justify-between gap-2">
                <span className="truncate flex items-center gap-1.5">
                  <ImagePlus className="w-4 h-4 text-[#ffd600]" />
                  {postDraft.homeLogo ? 'Home Logo Ready' : 'Upload Home Logo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const url = await compressImageFile(f, 200, 0.72).catch(() => '');
                    if (url) setPostDraft((p) => ({ ...p, homeLogo: url }));
                  }}
                />
              </label>
              <label className="cursor-pointer rounded-xl bg-slate-900 border border-sky-500/40 px-3 py-2 text-sky-100 inline-flex items-center justify-between gap-2">
                <span className="truncate flex items-center gap-1.5">
                  <ImagePlus className="w-4 h-4 text-[#ffd600]" />
                  {postDraft.awayLogo ? 'Away Logo Ready' : 'Upload Away Logo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const url = await compressImageFile(f, 200, 0.72).catch(() => '');
                    if (url) setPostDraft((p) => ({ ...p, awayLogo: url }));
                  }}
                />
              </label>
              <input
                type="number"
                min={0}
                max={99}
                placeholder="Home Score"
                value={postDraft.homeScore}
                onChange={(e) => setPostDraft({ ...postDraft, homeScore: Number(e.target.value) })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              />
              <input
                type="number"
                min={0}
                max={99}
                placeholder="Away Score"
                value={postDraft.awayScore}
                onChange={(e) => setPostDraft({ ...postDraft, awayScore: Number(e.target.value) })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              />
              <select
                value={postDraft.status}
                onChange={(e) => setPostDraft({ ...postDraft, status: e.target.value as MatchItem['status'] })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              >
                <option value="live">Live</option>
                <option value="upcoming">Upcoming</option>
                <option value="finished">Finished</option>
              </select>
              <input
                placeholder="Kickoff Time (e.g. Today 21:00)"
                value={postDraft.kickoffLabel}
                onChange={(e) => setPostDraft({ ...postDraft, kickoffLabel: e.target.value })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              />
              <input
                placeholder="League / Game (e.g. eFootball)"
                value={postDraft.league}
                onChange={(e) => setPostDraft({ ...postDraft, league: e.target.value })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              />
              <input
                placeholder="Stadium / Room"
                value={postDraft.venue}
                onChange={(e) => setPostDraft({ ...postDraft, venue: e.target.value })}
                className="rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2 text-white"
              />
              <label className="sm:col-span-2 cursor-pointer rounded-xl bg-slate-900 border border-yellow-400/40 px-3 py-2.5 text-yellow-200 inline-flex items-center justify-center gap-2 font-bold">
                <ImagePlus className="w-4 h-4" />
                {postDraft.bgImageUrl ? 'Match Poster Background Ready (Tap to change)' : 'Upload Match Poster Photo (Optional)'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const url = await compressImageFile(f, 640, 0.72).catch(() => '');
                    if (url) setPostDraft((p) => ({ ...p, bgImageUrl: url }));
                  }}
                />
              </label>
            </div>

            {postError ? <p className="text-xs text-red-300 font-semibold">{postError}</p> : null}

            <button
              type="submit"
              disabled={savingPost}
              className="w-full gold-action rounded-xl py-3 text-xs font-extrabold disabled:opacity-60"
            >
              {savingPost ? 'Publishing…' : 'Publish Match Day'}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
};
