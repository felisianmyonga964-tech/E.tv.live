export type TabId = 'home' | 'live' | 'matchday' | 'chat' | 'profile';

export interface ShowcaseStreamer {
  id: string;
  hostName: string;
  hostAvatar: string;
  title: string;
  game: string;
  viewerCount: number;
}

export interface AppConfig {
  appName: string;
  tagline: string;
  matchDayTitle: string;
  standingsTitle: string;
  liveTitle: string;
  promoHeadline: string;
  promoSubline: string;
  announcement?: string;
  featuredMatchId?: string;
  heroBgUrl?: string;
  promoBgUrl?: string;
  qaLiveTitle?: string;
  qaLiveSub?: string;
  qaMatchTitle?: string;
  qaMatchSub?: string;
  qaStatsTitle?: string;
  qaStatsSub?: string;
  qaChatTitle?: string;
  qaChatSub?: string;
  qaAiTitle?: string;
  qaAiSub?: string;
  navHome?: string;
  navLive?: string;
  navMatchDay?: string;
  navChat?: string;
  navProfile?: string;
  startLiveTitle?: string;
  startLiveSub?: string;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  username: string;
  bio: string;
  photoUrl: string;
  favoriteGame: string;
  teamName?: string;
  teamLogo?: string;
  followersCount: number;
  followingCount: number;
  updatedAt?: string;
}

export interface MatchItem {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeShort: string;
  awayShort: string;
  homeLogo: string;
  awayLogo: string;
  homeColor: string;
  awayColor: string;
  homeScore: number;
  awayScore: number;
  status: 'live' | 'upcoming' | 'finished';
  league: string;
  kickoffLabel: string;
  kickoffIso?: string;
  minute: number;
  second: number;
  isFeatured: boolean;
  venue: string;
  statsSummary: string;
  predictionInfo: string;
  h2hSummary: string;
  createdByUid?: string;
  createdByName?: string;
  bgImageUrl?: string;
  updatedAt?: string;
}

export interface StandingRow {
  id: string;
  position: number;
  team: string;
  shortName: string;
  logo: string;
  color: string;
  league: string;
  played: number;
  won: number;
  draw: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  updatedAt?: string;
}

export interface LiveStream {
  id: string;
  hostUid: string;
  hostName: string;
  hostAvatar: string;
  title: string;
  game: string;
  isLive: boolean;
  viewerCount: number;
  lowBandwidth: boolean;
  mode?: 'webrtc' | 'relay';
  startedAt: string;
}

export interface LiveReplay {
  id: string;
  hostUid: string;
  hostName: string;
  hostAvatar?: string;
  hostTeamName?: string;
  hostTeamLogo?: string;
  title: string;
  game: string;
  videoUrl: string;
  thumbnailUrl?: string;
  durationSec: number;
  viewsCount: number;
  createdAt: string;
}

export interface ExternalLive {
  id: string;
  platform: 'youtube' | 'tiktok';
  title: string;
  hostUid: string;
  hostName: string;
  hostAvatar?: string;
  url: string;
  embedId?: string;
  game: string;
  createdAt: string;
}

export interface StreamChatMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  type: 'public' | 'private';
  title: string;
  category?: string;
  participantIds: string[];
  lastMessage?: string;
  updatedAt?: string;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  messageType: 'text' | 'image' | 'audio' | 'video';
  text: string;
  mediaUrl?: string;
  mimeType?: string;
  durationSec?: number;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: 'match' | 'live' | 'chat' | 'system';
  targetUid: string;
  createdAt: string;
  read?: boolean;
}

export interface MatchAnalysisResult {
  homeWinPct: number;
  drawPct: number;
  awayWinPct: number;
  tacticalSummary: string;
  keyBattles: string[];
  infoOutlook: string;
}

export const SUPPORTED_GAMES = [
  'eFootball',
  'EA Sports FC 27',
  'Bus Simulator Multiplayer',
  'DLS 26',
  'PUBG Mobile',
  'Free Fire',
] as const;

export const ADMIN_EMAIL = 'pclegapro@gmail.com';
