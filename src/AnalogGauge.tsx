import React from 'react';

interface AnalogGaugeProps {
  label: string;
  value: number; // 0..1
  redlineStart?: number; // 0..1
  accentGlow?: boolean;
}

/**
 * Circular dark-faced analog dashboard dial inspired by classic Hill Climb Racing.
 * Uses a semicircular arc from -128° to +128° with a crisp white needle and redline zone.
 */
export const AnalogGauge: React.FC<AnalogGaugeProps> = ({
  label,
  value,
  redlineStart = 0.76,
  accentGlow = false,
}) => {
  const clamped = Math.max(0, Math.min(1, value));
  // Needle sweep: -116deg (bottom-left) to +116deg (bottom-right)
  const startDeg = -116;
  const endDeg = 116;
  const needleAngle = startDeg + clamped * (endDeg - startDeg);

  const cx = 64;
  const cy = 68;
  const r = 49;

  const degToRad = (d: number) => ((d - 90) * Math.PI) / 180;
  const pointOnArc = (deg: number, radius: number) => {
    const rad = degToRad(deg);
    return {
      x: cx + Math.cos(rad) * radius,
      y: cy + Math.sin(rad) * radius,
    };
  };

  // Arc path builder
  const buildArc = (d0: number, d1: number, radius: number) => {
    const p0 = pointOnArc(d0, radius);
    const p1 = pointOnArc(d1, radius);
    const largeArc = d1 - d0 > 180 ? 1 : 0;
    return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  };

  const redStartDeg = startDeg + redlineStart * (endDeg - startDeg);

  const ticks = [];
  const totalTicks = 9;
  for (let i = 0; i < totalTicks; i++) {
    const t = i / (totalTicks - 1);
    const deg = startDeg + t * (endDeg - startDeg);
    const isMajor = i % 2 === 0;
    const isRed = t >= redlineStart;
    const pOuter = pointOnArc(deg, r - 1);
    const pInner = pointOnArc(deg, r - (isMajor ? 10 : 6));
    ticks.push(
      <line
        key={i}
        x1={pInner.x}
        y1={pInner.y}
        x2={pOuter.x}
        y2={pOuter.y}
        stroke={isRed ? '#EF4444' : '#F8FAFC'}
        strokeWidth={isMajor ? 2.8 : 1.7}
        strokeLinecap="round"
      />
    );
  }

  return (
    <div
      className="relative select-none pointer-events-none"
      style={{ width: 'clamp(96px, 12vw, 134px)', height: 'clamp(80px, 10vw, 110px)' }}
      aria-label={`${label} gauge`}
    >
      <svg viewBox="0 0 128 106" className="w-full h-full overflow-visible drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]">
        {/* Outer metallic rim clipped near bottom like dashboard dial */}
        <clipPath id={`dial-clip-${label}`}>
          <rect x="0" y="0" width="128" height="106" rx="0" />
        </clipPath>

        <g clipPath={`url(#dial-clip-${label})`}>
          {/* Dark outer casing */}
          <circle cx={cx} cy={cy} r={58} fill="#181512" stroke="#11100E" strokeWidth="2" />
          {/* Brushed chrome bezel ring */}
          <circle cx={cx} cy={cy} r={55.5} fill="none" stroke="#E5E7EB" strokeWidth="3.5" />
          <circle cx={cx} cy={cy} r={53} fill="none" stroke="#374151" strokeWidth="1.5" />

          {/* Dark matte gauge face */}
          <circle
            cx={cx}
            cy={cy}
            r={52}
            fill={accentGlow ? '#1C2E3F' : '#2C241E'}
          />
          <circle cx={cx} cy={cy} r={52} fill="url(#face-shade)" opacity="0.55" />

          {/* Background scale track */}
          <path
            d={buildArc(startDeg, redStartDeg, r - 3)}
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="5"
          />

          {/* Redline danger arc */}
          <path
            d={buildArc(redStartDeg, endDeg, r - 3)}
            fill="none"
            stroke="#DC2626"
            strokeWidth="6.5"
            strokeLinecap="butt"
          />

          {/* Tick marks */}
          {ticks}

          {/* Moving needle */}
          <g
            transform={`rotate(${needleAngle.toFixed(1)} ${cx} ${cy})`}
            style={{ transition: 'transform 45ms linear' }}
          >
            {/* Needle shadow */}
            <polygon
              points={`${cx - 2.6},${cy + 6} ${cx + 2.6},${cy + 6} ${cx + 0.8},${cy - 41} ${cx - 0.8},${cy - 41}`}
              fill="rgba(0,0,0,0.45)"
              transform="translate(2,2)"
            />
            {/* Crisp white needle */}
            <polygon
              points={`${cx - 3.2},${cy + 5} ${cx + 3.2},${cy + 5} ${cx + 1.1},${cy - 42} ${cx - 1.1},${cy - 42}`}
              fill="#FFFFFF"
              stroke="#1C1410"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </g>

          {/* Center needle cap */}
          <circle cx={cx} cy={cy} r="7" fill="#1F2429" stroke="#D1D5DB" strokeWidth="1.6" />

          {/* Dial Label */}
          <text
            x={cx}
            y={cy + 27}
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="'Barlow Condensed', sans-serif"
            fontWeight="800"
            fontSize="16"
            letterSpacing="0.06em"
            stroke="#1C1410"
            strokeWidth="3"
            paintOrder="stroke"
          >
            {label}
          </text>
        </g>

        <defs>
          <radialGradient id="face-shade" cx="50%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.18" />
            <stop offset="65%" stopColor="#000000" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.55" />
          </radialGradient>
        </defs>
      </svg>
    </div>
  );
};
