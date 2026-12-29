import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  Eye,
  Gamepad2,
  MessageSquare,
  Radio,
  Trophy,
  Users,
} from 'lucide-react';
import {
  AppConfig,
  LiveStream,
  MatchItem,
  ShowcaseStreamer,
  StandingRow,
  TabId,
} from '../types';
import {
  MATCHDAY_HERO_BG,
  MATCHDAY_HERO_SLIDES,
  PROMO_BANNER_BG,
} from '../data/defaults';
import { AvatarImage, TeamCrest } from './BrandMark';
import { formatClock, formatViewerCount, isSafeMediaUrl } from '../lib/mediaUtils';

interface HomeViewProps {
  config: AppConfig;
  matches: MatchItem[];
  standings: StandingRow[];
  streams: LiveStream[];
  showcaseStreamers: ShowcaseStreamer[];
  onlineCount: number;
  onNavigate: (tab: TabId) => void;
  onOpenMatch: (match: MatchItem, showStats?: boolean) => void;
  onJoinStream: (stream: LiveStream) => void;
  onStartLive: () => void;
  onOpenAI: () => void;
}

const SoccerBallIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />
    <polygon points="12,7 16,10 14.5,14.8 9.5,14.8 8,10" fill="#0f172a" />
    <path d="M12 2v5M21 9l-5 1M17.5 20l-3-5.2M6.5 20l3-5.2M3 9l5 1" stroke="#0f172a" strokeWidth="1.4" />
  </svg>
);

export const HomeView: React.FC<HomeViewProps> = ({
  config,
  matches,
  standings,
  streams,
  showcaseStreamers,
  onNavigate,
  onOpenMatch,
  onJoinStream,
  onStartLive,
  onOpenAI,
}) => {
  const orderedMatches = useMemo(() => {
    const statusWeight: Record<MatchItem['status'], number> = {
      live: 0,
      upcoming: 1,
      finished: 2,
    };
    return [...matches].sort((a, b) => {
      if (a.id === config.featuredMatchId) return -1;
      if (b.id === config.featuredMatchId) return 1;
      if (a.isFeatured && !b.isFeatured) return -1;
      if (!a.isFeatured && b.isFeatured) return 1;
      return statusWeight[a.status] - statusWeight[b.status];
    });
  }, [matches, config.featuredMatchId]);

  const [matchSlideIdx, setMatchSlideIdx] = useState(0);

  useEffect(() => {
    if (orderedMatches.length <= 1) return;
    const timer = window.setInterval(() => {
      setMatchSlideIdx((prev) => (prev + 1) % orderedMatches.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [orderedMatches.length]);

  const safeMatchIdx = orderedMatches.length > 0 ? matchSlideIdx % orderedMatches.length : 0;
  const featured = orderedMatches[safeMatchIdx];
  const topStandings = [...standings].sort((a, b) => a.position - b.position).slice(0, 5);

  const activeHeroBg = useMemo(() => {
    if (featured?.bgImageUrl && isSafeMediaUrl(featured.bgImageUrl)) {
      return featured.bgImageUrl;
    }
    if (safeMatchIdx === 0 && isSafeMediaUrl(config.heroBgUrl)) {
      return config.heroBgUrl!;
    }
    return MATCHDAY_HERO_SLIDES[safeMatchIdx % MATCHDAY_HERO_SLIDES.length] || MATCHDAY_HERO_BG;
  }, [featured?.bgImageUrl, safeMatchIdx, config.heroBgUrl]);

  const promoBg = isSafeMediaUrl(config.promoBgUrl) ? config.promoBgUrl! : PROMO_BANNER_BG;

  // Real live WebRTC streams appear first; showcase cards fill remaining slots up to 3
  const combinedLiveCards: Array<{
    id: string;
    hostName: string;
    hostAvatar: string;
    game: string;
    title: string;
    viewerCount: number;
    realStream?: LiveStream;
  }> = [
    ...streams.map((s) => ({
      id: s.id,
      hostName: s.hostName,
      hostAvatar: s.hostAvatar,
      game: s.game,
      title: s.title,
      viewerCount: s.viewerCount,
      realStream: s,
    })),
    ...showcaseStreamers
      .slice(0, Math.max(0, 3 - streams.length))
      .map((sc) => ({
        id: sc.id,
        hostName: sc.hostName,
        hostAvatar: sc.hostAvatar,
        game: sc.game,
        title: sc.title,
        viewerCount: sc.viewerCount,
      })),
  ];

  const totalWatching =
    streams.length > 0
      ? streams.reduce((sum, s) => sum + s.viewerCount, 0)
      : showcaseStreamers.reduce((sum, s) => sum + s.viewerCount, 0);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 1. MATCH DAY HERO CAROUSEL (Rotates ALL posted Match Days every 3s) */}
      {featured ? (
        <div className="relative w-full overflow-hidden rounded-2xl border-2 border-[#38bdf8]/80 shadow-[0_0_24px_rgba(14,165,233,0.3)]">
          <button
            type="button"
            onClick={() => onOpenMatch(featured, false)}
            className="relative w-full text-left transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 block"
          >
            <img
              key={`${featured.id}-${safeMatchIdx}`}
              src={activeHeroBg}
              alt={`${featured.homeTeam} vs ${featured.awayTeam}`}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-[75%_20%] transition-opacity duration-500"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, rgba(2,14,46,0.88) 0%, rgba(4,27,82,0.72) 52%, rgba(2,14,46,0.22) 80%, rgba(2,10,30,0.45) 100%)',
              }}
            />

            <div className="relative z-10 p-3.5 sm:p-5 pb-7 sm:pb-8">
              <div className="flex items-center justify-between gap-2 mb-3 sm:mb-4">
                <div className="flex items-center gap-2 min-w-0">
                  <SoccerBallIcon className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                  <div className="min-w-0">
                    <h2
                      className="text-xl sm:text-3xl font-extrabold italic tracking-wide text-[#ffd600] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] truncate leading-none"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {config.matchDayTitle}
                    </h2>
                    <div className="text-[10px] sm:text-xs font-bold text-sky-200 truncate mt-0.5">
                      {featured.league}
                      {featured.createdByName ? ` · by ${featured.createdByName}` : ''}
                    </div>
                  </div>
                </div>

                <div className="mr-[18%] sm:mr-[24%] shrink-0">
                  {featured.status === 'live' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e51919] px-3 py-0.5 text-[11px] sm:text-xs font-extrabold text-white shadow-lg border border-red-300/40">
                      <span className="w-2 h-2 rounded-full bg-white" />
                      LIVE
                    </span>
                  ) : featured.status === 'finished' ? (
                    <span className="inline-flex rounded-full bg-slate-800/90 border border-sky-400/40 px-3 py-0.5 text-[11px] font-extrabold text-sky-100">
                      FT
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-yellow-400 px-3 py-0.5 text-[11px] font-extrabold text-slate-950">
                      {featured.kickoffLabel}
                    </span>
                  )}
                </div>
              </div>

              <div className="w-[74%] sm:w-[70%] grid grid-cols-3 items-center gap-1 sm:gap-3 pt-1">
                <div className="flex flex-col items-center gap-1.5 text-center">
                  <TeamCrest
                    name={featured.homeTeam}
                    shortName={featured.homeShort}
                    logo={featured.homeLogo}
                    color={featured.homeColor}
                    size={58}
                  />
                  <span className="text-[11px] sm:text-sm font-extrabold uppercase tracking-tight text-white drop-shadow line-clamp-1">
                    {featured.homeTeam}
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center gap-1.5">
                  <div
                    className="text-[34px] sm:text-6xl font-extrabold text-white tabular-nums tracking-tight leading-none drop-shadow-[0_3px_10px_rgba(0,0,0,0.8)] whitespace-nowrap"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {featured.homeScore} - {featured.awayScore}
                  </div>
                  <div className="rounded-md bg-[#ffd600] px-2.5 sm:px-4 py-0.5 text-xs sm:text-base font-extrabold text-slate-950 tabular-nums shadow-md">
                    {featured.status === 'live'
                      ? formatClock(featured.minute, featured.second)
                      : featured.kickoffLabel}
                  </div>
                </div>

                <div className="flex flex-col items-center gap-1.5 text-center">
                  <TeamCrest
                    name={featured.awayTeam}
                    shortName={featured.awayShort}
                    logo={featured.awayLogo}
                    color={featured.awayColor}
                    size={58}
                  />
                  <span className="text-[11px] sm:text-sm font-extrabold uppercase tracking-tight text-white drop-shadow line-clamp-1">
                    {featured.awayTeam}
                  </span>
                </div>
              </div>
            </div>
          </button>

          {orderedMatches.length > 1 ? (
            <div className="absolute bottom-2 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
              <div className="flex items-center gap-1 pointer-events-auto">
                <button
                  type="button"
                  onClick={() =>
                    setMatchSlideIdx((prev) => (prev - 1 + orderedMatches.length) % orderedMatches.length)
                  }
                  className="w-6 h-6 rounded-full bg-black/55 border border-sky-400/40 text-white flex items-center justify-center hover:border-[#ffd600]"
                  aria-label="Previous match day"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setMatchSlideIdx((prev) => (prev + 1) % orderedMatches.length)}
                  className="w-6 h-6 rounded-full bg-black/55 border border-sky-400/40 text-white flex items-center justify-center hover:border-[#ffd600]"
                  aria-label="Next match day"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <span className="ml-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-extrabold text-[#ffd600] tabular-nums">
                  {safeMatchIdx + 1}/{orderedMatches.length}
                </span>
              </div>

              <div className="flex items-center gap-1 pointer-events-auto max-w-[55%] overflow-hidden">
                {orderedMatches.slice(0, 10).map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMatchSlideIdx(idx)}
                    aria-label={`View match ${m.homeTeam} vs ${m.awayTeam}`}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      idx === safeMatchIdx ? 'w-5 bg-[#ffd600]' : 'w-1.5 bg-white/50 hover:bg-white/80'
                    }`}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 2. PEOPLE LIVE NOW (Moved right under MATCH DAY!) */}
      <section className="navy-panel rounded-2xl p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Radio className="w-5 h-5 text-[#ffd600] shrink-0" />
            <h2
              className="text-lg sm:text-2xl font-extrabold italic tracking-wide text-[#ffd600] truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {config.liveTitle}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-[#ffd600] tabular-nums shrink-0">
            <Users className="w-4 h-4" />
            <span>{formatViewerCount(totalWatching)} Watching</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 sm:gap-3">
          {combinedLiveCards.slice(0, 3).map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => {
                if (card.realStream) {
                  onJoinStream(card.realStream);
                } else {
                  onNavigate('live');
                }
              }}
              className="relative rounded-xl border border-[#2582ff]/70 bg-gradient-to-b from-[#072159] to-[#020a1f] p-2 sm:p-3 flex flex-col items-center text-center gap-1 hover:border-[#ffd600] transition-colors min-w-0"
            >
              <span className="absolute top-1.5 right-1.5 rounded bg-[#e51919] px-1.5 py-0.5 text-[9px] sm:text-[10px] font-extrabold text-white z-10">
                LIVE
              </span>
              <div className="mt-1 rounded-full overflow-hidden ring-2 ring-white/90 shadow-md w-[54px] h-[54px] sm:w-[74px] sm:h-[74px] shrink-0 bg-[#06163a]">
                <AvatarImage
                  src={card.hostAvatar}
                  name={card.hostName}
                  size={74}
                  className="w-full h-full object-cover scale-110"
                />
              </div>
              <div className="w-full mt-0.5">
                <div className="text-[10px] sm:text-xs font-extrabold text-white truncate">
                  {card.hostName}
                </div>
                <div className="text-[9px] sm:text-[10px] text-sky-300 truncate">
                  {card.game}
                </div>
                <div className="inline-flex items-center justify-center gap-1 text-[10px] sm:text-xs font-bold text-slate-200 tabular-nums mt-0.5">
                  <Eye className="w-3 h-3 text-white shrink-0" />
                  {formatViewerCount(card.viewerCount)}
                </div>
              </div>
            </button>
          ))}

          {/* Bright Yellow START LIVE Card */}
          <button
            type="button"
            onClick={onStartLive}
            className="gold-action rounded-xl p-2 sm:p-3 flex flex-col items-center justify-center text-center gap-1 transition-transform active:scale-[0.98] min-w-0"
          >
            <Radio className="w-7 h-7 sm:w-9 sm:h-9 text-slate-950" strokeWidth={2.5} />
            <span
              className="text-sm sm:text-xl font-extrabold tracking-tight leading-none text-slate-950"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {config.startLiveTitle || 'START LIVE'}
            </span>
            <span className="text-[9px] sm:text-[11px] font-bold text-slate-900 leading-tight">
              {config.startLiveSub || 'Share Your Screen'}
            </span>
          </button>
        </div>

        {/* Extra live rooms strip if > 3 active streams */}
        {streams.length > 3 ? (
          <div className="mt-2.5 pt-2.5 border-t border-sky-500/25 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {streams.slice(3).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onJoinStream(s)}
                className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-[#051842] border border-sky-500/40 px-2.5 py-1.5 text-[11px] font-bold text-white hover:border-[#ffd600]"
              >
                <span className="w-2 h-2 rounded-full bg-red-500" />
                <span className="truncate max-w-[140px]">{s.hostName}</span>
                <span className="text-sky-300">{s.game}</span>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {/* 3. 5-COLUMN QUICK ACTION TILES */}
      <section className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
        <button
          type="button"
          onClick={() => onNavigate('live')}
          className="blue-action rounded-xl sm:rounded-2xl py-2.5 px-1 sm:p-3.5 flex flex-col items-center justify-center text-center gap-1 min-h-[84px] sm:min-h-[104px] transition-transform active:scale-[0.98]"
        >
          <Gamepad2 className="w-6 h-6 sm:w-8 sm:h-8 text-white" />
          <span
            className="text-[11px] sm:text-base font-extrabold leading-none text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {config.qaLiveTitle || 'LIVE GAMING'}
          </span>
          <span className="text-[8.5px] sm:text-[11px] text-sky-100 leading-tight">
            {config.qaLiveSub || 'Share & Watch'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('matchday')}
          className="gold-action rounded-xl sm:rounded-2xl py-2.5 px-1 sm:p-3.5 flex flex-col items-center justify-center text-center gap-1 min-h-[84px] sm:min-h-[104px] transition-transform active:scale-[0.98]"
        >
          <SoccerBallIcon className="w-6 h-6 sm:w-8 sm:h-8" />
          <span
            className="text-[11px] sm:text-base font-extrabold leading-none text-slate-950"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {config.qaMatchTitle || 'MATCH DAY'}
          </span>
          <span className="text-[8.5px] sm:text-[11px] text-slate-900 font-semibold leading-tight">
            {config.qaMatchSub || 'Live & Schedule'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (featured) onOpenMatch(featured, true);
            else onNavigate('matchday');
          }}
          className="blue-action rounded-xl sm:rounded-2xl py-2.5 px-1 sm:p-3.5 flex flex-col items-center justify-center text-center gap-1 min-h-[84px] sm:min-h-[104px] transition-transform active:scale-[0.98]"
        >
          <Trophy className="w-6 h-6 sm:w-8 sm:h-8 text-[#ffd600]" />
          <span
            className="text-[11px] sm:text-base font-extrabold leading-none text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {config.qaStatsTitle || 'STATISTICS'}
          </span>
          <span className="text-[8.5px] sm:text-[11px] text-sky-100 leading-tight">
            {config.qaStatsSub || 'Info & H2H'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('chat')}
          className="gold-action rounded-xl sm:rounded-2xl py-2.5 px-1 sm:p-3.5 flex flex-col items-center justify-center text-center gap-1 min-h-[84px] sm:min-h-[104px] transition-transform active:scale-[0.98]"
        >
          <MessageSquare className="w-6 h-6 sm:w-8 sm:h-8 text-slate-950" />
          <span
            className="text-[11px] sm:text-base font-extrabold leading-none text-slate-950"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {config.qaChatTitle || 'CHAT'}
          </span>
          <span className="text-[8.5px] sm:text-[11px] text-slate-900 font-semibold leading-tight">
            {config.qaChatSub || 'Connect Friends'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenAI}
          className="blue-action rounded-xl sm:rounded-2xl py-2.5 px-1 sm:p-3.5 flex flex-col items-center justify-center text-center gap-1 min-h-[84px] sm:min-h-[104px] transition-transform active:scale-[0.98]"
        >
          <Bot className="w-6 h-6 sm:w-8 sm:h-8 text-white" />
          <span
            className="text-[11px] sm:text-base font-extrabold leading-none text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {config.qaAiTitle || 'AI ASSISTANT'}
          </span>
          <span className="text-[8.5px] sm:text-[11px] text-sky-100 leading-tight">
            {config.qaAiSub || 'Ask Anything'}
          </span>
        </button>
      </section>

      {/* 4. PROMO BANNER */}
      <section className="relative w-full overflow-hidden rounded-2xl border-2 border-[#38bdf8]/75 shadow-[0_0_22px_rgba(14,165,233,0.28)] min-h-[126px] sm:min-h-[175px] flex items-center justify-center">
        <img
          src={promoBg}
          alt="E_ LIVE TV Trophy and Football Players"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(2,14,46,0.12) 0%, rgba(3,20,66,0.72) 28%, rgba(3,20,66,0.72) 60%, rgba(2,14,46,0.1) 100%)',
          }}
        />
        <div className="relative z-10 text-center px-4 mr-[18%] sm:mr-[14%]">
          <h3
            className="text-3xl sm:text-5xl font-extrabold italic tracking-wide leading-none drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {config.promoHeadline.toUpperCase().includes('LIVE TV') ? (
              <>
                <span className="text-white">
                  {config.promoHeadline.replace(/\s*LIVE\s*TV$/i, '')}{' '}
                </span>
                <span className="text-[#ffd600]">LIVE TV</span>
              </>
            ) : (
              <span className="text-[#ffd600]">{config.promoHeadline}</span>
            )}
          </h3>
          <p
            className="text-sm sm:text-2xl font-extrabold italic text-white tracking-wide mt-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {config.promoSubline}
          </p>
          <div className="mx-auto mt-1.5 h-1.5 w-36 sm:w-52 rounded-full bg-[#ffd600] -rotate-1 shadow" />
        </div>
      </section>

      {/* 5. TOURNAMENT TABLE (Moved to VERY BOTTOM as requested!) */}
      <section className="navy-panel rounded-2xl overflow-hidden">
        <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 bg-gradient-to-r from-[#0a2a72] via-[#071c52] to-[#08205b] border-b border-sky-400/35">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className="w-5 h-5 text-[#ffd600] shrink-0" />
            <h2
              className="text-lg sm:text-2xl font-extrabold italic tracking-wide text-[#ffd600] truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {config.standingsTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('matchday')}
            className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold text-white hover:text-[#ffd600] whitespace-nowrap shrink-0 min-h-[34px]"
          >
            VIEW ALL <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm tabular-nums border-collapse">
            <thead>
              <tr className="bg-[#0b2768] text-[11px] sm:text-xs font-extrabold text-sky-100 border-b border-sky-400/25">
                <th className="text-left py-1.5 pl-3.5 pr-1 w-8">#</th>
                <th className="text-left py-1.5 px-2">TEAM</th>
                <th className="text-center py-1.5 px-1.5">P</th>
                <th className="text-center py-1.5 px-1.5">W</th>
                <th className="text-center py-1.5 px-1.5">D</th>
                <th className="text-center py-1.5 px-1.5">L</th>
                <th className="text-center py-1.5 px-1.5">GD</th>
                <th className="text-center py-1.5 pl-1 pr-3 w-16">PTS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-400/20">
              {topStandings.map((row, idx) => (
                <tr
                  key={row.id}
                  onClick={() => onNavigate('matchday')}
                  className={`cursor-pointer ${
                    idx % 2 === 0 ? 'bg-[#04143a]' : 'bg-[#071d50]'
                  } hover:bg-[#0d2c75] transition-colors`}
                >
                  <td className="py-2 pl-3.5 pr-1 font-extrabold text-white text-sm">{row.position}</td>
                  <td className="py-2 px-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest
                        name={row.team}
                        shortName={row.shortName}
                        logo={row.logo}
                        color={row.color}
                        size={26}
                      />
                      <span className="font-bold text-white truncate max-w-[115px] sm:max-w-none">
                        {row.team}
                      </span>
                    </div>
                  </td>
                  <td className="text-center py-2 px-1.5 font-bold text-slate-100">{row.played}</td>
                  <td className="text-center py-2 px-1.5 font-bold text-slate-100">{row.won}</td>
                  <td className="text-center py-2 px-1.5 font-bold text-slate-100">{row.draw}</td>
                  <td className="text-center py-2 px-1.5 font-bold text-slate-100">{row.lost}</td>
                  <td className="text-center py-2 px-1.5 font-bold text-sky-100">
                    {row.gd > 0 ? `+${row.gd}` : row.gd}
                  </td>
                  <td className="py-1 pl-1 pr-2">
                    <div
                      className={`rounded py-1 text-center font-extrabold text-sm ${
                        row.position <= 3
                          ? 'bg-[#ffd600] text-slate-950'
                          : 'bg-sky-900/90 text-white'
                      }`}
                    >
                      {row.points}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
