import React, { useState } from 'react';
import { isSafeMediaUrl } from '../lib/mediaUtils';

export const BrandLogo: React.FC<{ size?: number }> = ({ size = 40 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    aria-label="E_ LIVE TV Logo"
    className="shrink-0"
  >
    <rect x="2" y="2" width="60" height="60" rx="14" fill="#06163a" stroke="#2563eb" strokeWidth="2.5" />
    <path d="M32 10l4 7 8-3-4 10H24l-4-10 8 3 4-7z" fill="#facc15" />
    <circle cx="32" cy="9" r="2" fill="#fde047" />
    <rect x="11" y="23" width="42" height="30" rx="8" fill="#020817" stroke="#facc15" strokeWidth="3.5" />
    <rect x="15" y="27" width="34" height="22" rx="5" stroke="#38bdf8" strokeWidth="1.2" opacity="0.6" />
    <path d="M27.5 31.5L40 38l-12.5 6.5V31.5z" fill="#ffffff" />
  </svg>
);

export const TeamCrest: React.FC<{
  name: string;
  shortName?: string;
  logo?: string;
  color?: string;
  size?: number;
}> = ({ name, shortName, logo, color = '#2563eb', size = 44 }) => {
  const [imgError, setImgError] = useState(false);
  const code = (shortName || name.slice(0, 3)).toUpperCase().slice(0, 3);

  if (logo && isSafeMediaUrl(logo) && !imgError) {
    return (
      <img
        src={logo}
        alt={`${name} logo`}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="rounded-full object-cover shrink-0 bg-[#06163a] border-2 border-yellow-400/70 shadow-lg"
        style={{ width: size, height: size }}
      />
    );
  }

  // Distinct striped shield for Barcelona-like club crest matching reference layout
  if (code === 'BAR') {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" className="shrink-0 drop-shadow-lg" aria-label={`${name} crest`}>
        <path
          d="M12 10L22 6L32 10L42 6L52 10V32C52 46 43 54 32 59C21 54 12 46 12 32V10Z"
          fill="#facc15"
          stroke="#111827"
          strokeWidth="2.5"
        />
        <rect x="15" y="13" width="16" height="14" fill="#f8fafc" />
        <rect x="21" y="13" width="4" height="14" fill="#dc2626" />
        <rect x="15" y="18" width="16" height="4" fill="#dc2626" />
        <rect x="33" y="13" width="16" height="14" fill="#facc15" />
        <rect x="36" y="13" width="2.5" height="14" fill="#dc2626" />
        <rect x="41" y="13" width="2.5" height="14" fill="#dc2626" />
        <rect x="46" y="13" width="2.5" height="14" fill="#dc2626" />
        <rect x="15" y="27" width="34" height="7" fill="#facc15" />
        <text x="32" y="33" textAnchor="middle" fill="#0f172a" fontSize="6.5" fontWeight="900" fontFamily="Plus Jakarta Sans, sans-serif">FCB</text>
        <path d="M15 34H49V36C49 45 41 51 32 55C23 51 15 45 15 36V34Z" fill="#1d4ed8" />
        <path d="M22 34H27V52L22 49V34ZM31 34H36V53L31 54V34ZM40 34H45V48L40 51V34Z" fill="#be123c" />
        <circle cx="32" cy="44" r="5" fill="#facc15" stroke="#78350f" strokeWidth="1.2" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className="shrink-0 drop-shadow-md"
      aria-label={`${name} crest`}
    >
      <circle cx="32" cy="32" r="26" fill="#071940" stroke={color} strokeWidth="4" />
      <circle cx="32" cy="32" r="20" fill={color} fillOpacity="0.2" stroke="#facc15" strokeWidth="1.5" />
      <text
        x="32"
        y="37"
        textAnchor="middle"
        fill="#f8fafc"
        fontSize="14"
        fontWeight="800"
        fontFamily="Barlow Condensed, sans-serif"
        letterSpacing="0.5"
      >
        {code}
      </text>
    </svg>
  );
};

export const AvatarImage: React.FC<{
  src?: string;
  name: string;
  size?: number;
  className?: string;
}> = ({ src, name, size = 40, className = '' }) => {
  const [failed, setFailed] = useState(false);
  const initials = (name || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'U';

  if (src && isSafeMediaUrl(src) && !failed) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`rounded-full object-cover shrink-0 bg-slate-800 ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div
      className={`rounded-full shrink-0 flex items-center justify-center font-bold text-slate-950 select-none ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(11, Math.round(size * 0.36)),
        background: 'linear-gradient(135deg, #facc15 0%, #38bdf8 100%)',
      }}
      aria-label={name}
    >
      {initials}
    </div>
  );
};

export const TrophyGraphic: React.FC<{ className?: string }> = ({ className = 'w-16 h-16' }) => (
  <svg viewBox="0 0 80 80" fill="none" className={className} aria-hidden="true">
    <path
      d="M24 14h32v18c0 10.5-7 19-16 19s-16-8.5-16-19V14z"
      fill="url(#goldGrad)"
      stroke="#fef08a"
      strokeWidth="2"
    />
    <path
      d="M24 20h-7c-1 8 3 14 9 16M56 20h7c1 8-3 14-9 16"
      stroke="#facc15"
      strokeWidth="4"
      strokeLinecap="round"
    />
    <rect x="35" y="50" width="10" height="11" fill="#eab308" />
    <rect x="26" y="61" width="28" height="7" rx="3" fill="#ca8a04" />
    <defs>
      <linearGradient id="goldGrad" x1="24" y1="14" x2="56" y2="51" gradientUnits="userSpaceOnUse">
        <stop stopColor="#fef08a" />
        <stop offset="0.55" stopColor="#facc15" />
        <stop offset="1" stopColor="#b45309" />
      </linearGradient>
    </defs>
  </svg>
);
