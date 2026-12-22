import React from 'react';

export const FuelCanIcon: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
    {/* Spout & cap */}
    <path d="M25 8 L31 3 L35 6 L30 12 Z" fill="#E11D1D" stroke="#1E0E0B" strokeWidth="2.4" strokeLinejoin="round" />
    <rect x="29" y="1" width="7" height="4.5" rx="1.5" fill="#2A2A2A" stroke="#1E0E0B" strokeWidth="1.8" />
    {/* Body */}
    <rect x="6" y="7" width="26" height="30" rx="5" fill="#E52222" stroke="#1E0E0B" strokeWidth="2.6" />
    {/* Highlight */}
    <rect x="9.5" y="18" width="3.5" height="14" rx="1.5" fill="rgba(255,255,255,0.42)" />
    {/* Handle slot */}
    <rect x="10.5" y="11" width="11" height="4.8" rx="2" fill="#9EE6FF" stroke="#1E0E0B" strokeWidth="2" />
    {/* X emboss */}
    <rect x="11" y="19" width="16" height="13" rx="2" fill="none" stroke="#8C0D0D" strokeWidth="2.2" />
    <path d="M14 22 L24 29 M24 22 L14 29" stroke="#8C0D0D" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const CoinIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
    <circle cx="18" cy="18" r="15.5" fill="#E69E00" stroke="#361E04" strokeWidth="2.5" />
    <circle cx="18" cy="18" r="12" fill="url(#hud-coin-grad)" stroke="#B57300" strokeWidth="1.6" />
    <ellipse cx="14" cy="11.5" rx="6" ry="2.6" transform="rotate(-22 14 11.5)" fill="rgba(255,255,255,0.5)" />
    <path d="M18 11 L20.4 15.6 L25 18 L20.4 20.4 L18 25 L15.6 20.4 L11 18 L15.6 15.6 Z" fill="#B57300" opacity="0.65" />
    <defs>
      <linearGradient id="hud-coin-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FFF275" />
        <stop offset="55%" stopColor="#FFD01C" />
        <stop offset="100%" stopColor="#DF9500" />
      </linearGradient>
    </defs>
  </svg>
);

export const GemIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
    <polygon
      points="10,6 26,6 33,15 18,32 3,15"
      fill="#26B2EE"
      stroke="#0B2E42"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
    <polygon points="11,8 25,8 23,15 13,15" fill="#A6ECFF" />
    <polygon points="5,15 13,15 18,30" fill="#167FC2" />
    <path d="M4,15 L32,15 M13,15 L18,31 M23,15 L18,31" stroke="rgba(255,255,255,0.65)" strokeWidth="1.3" />
    <circle cx="11" cy="11" r="1.8" fill="#FFFFFF" />
  </svg>
);

export const NitroBottleIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
    <g transform="rotate(28 18 18)">
      {/* Neck & Valve */}
      <rect x="14.5" y="3" width="7" height="5" rx="1.5" fill="#CBD5E1" stroke="#18212C" strokeWidth="1.8" />
      <circle cx="21" cy="5.5" r="3" fill="#F8FAFC" stroke="#18212C" strokeWidth="1.5" />
      <path d="M21 5.5 L22.5 3.8" stroke="#DC2626" strokeWidth="1.4" strokeLinecap="round" />
      {/* Tank */}
      <rect x="10.5" y="8" width="15" height="23" rx="6" fill="#0EA5E9" stroke="#0B2033" strokeWidth="2.2" />
      <rect x="13" y="11" width="3.2" height="16" rx="1.6" fill="rgba(255,255,255,0.52)" />
      {/* Lower sheen */}
      <rect x="10.5" y="21" width="15" height="4" fill="#0284C7" opacity="0.5" />
    </g>
  </svg>
);
