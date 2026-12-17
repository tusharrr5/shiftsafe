import { memo, useId } from 'react';

export type SceneMood = {
  /** 0 clear, 1 fog (under 1 km), 2 dense fog (under 200 m). */
  fog: 0 | 1 | 2;
  night: boolean;
  cold: boolean;
  /** No usable visibility data: drawn flat and neutral, never as a clear sky. */
  unknown: boolean;
};

/**
 * Original, lightweight SVG illustration of the shift's conditions: a city edge and a road under
 * a winter sky. Fog bands thicken with the forecast; night shifts get a moon and street lights.
 * Purely decorative (aria-hidden): every condition it depicts is also stated in text.
 */
export const WeatherScene = memo(function WeatherScene({ mood }: { mood: SceneMood }) {
  const id = useId().replace(/:/g, '');
  const { fog, night, cold, unknown } = mood;
  const sky = night ? ['#0A1426', '#13233D', '#1D3254'] : unknown ? ['#1A2940', '#2A3B55', '#3A4C66'] : ['#14294A', '#2E4C78', fog ? '#7F8FA6' : '#C7894A'];
  const fogOpacity = fog === 2 ? 0.5 : fog === 1 ? 0.3 : 0.08;
  return (
    <svg className="scene" viewBox="0 0 400 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`sky${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky[0]} />
          <stop offset="0.62" stopColor={sky[1]} />
          <stop offset="1" stopColor={sky[2]} />
        </linearGradient>
        <radialGradient id={`glow${id}`}>
          <stop offset="0" stopColor={night ? '#E8EEF8' : '#FFC25C'} stopOpacity={night ? 0.35 : 0.55} />
          <stop offset="1" stopColor={night ? '#E8EEF8' : '#FFC25C'} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`lamp${id}`}>
          <stop offset="0" stopColor="#FFD58A" stopOpacity="0.7" />
          <stop offset="1" stopColor="#FFD58A" stopOpacity="0" />
        </radialGradient>
        <filter id={`blur${id}`} x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="7" /></filter>
      </defs>

      <rect width="400" height="220" fill={`url(#sky${id})`} />

      {night ? (
        <g>
          {[[40, 30], [96, 54], [150, 22], [212, 40], [330, 26], [372, 60], [262, 70]].map(([x, y]) => (
            <circle key={`${x}`} cx={x} cy={y} r={1.1} fill="#DCE5F2" opacity={fog ? 0.3 : 0.75} />
          ))}
          <circle cx="300" cy="64" r="44" fill={`url(#glow${id})`} />
          <circle cx="300" cy="64" r="15" fill="#E8EEF8" opacity={fog === 2 ? 0.45 : 0.9} />
          <circle cx="307" cy="59" r="13" fill={sky[1]} opacity={fog === 2 ? 0.45 : 1} />
        </g>
      ) : !unknown && (
        <g opacity={fog === 2 ? 0.45 : fog === 1 ? 0.75 : 1}>
          <circle cx="292" cy="128" r="70" fill={`url(#glow${id})`} />
          <circle cx="292" cy="128" r="24" fill="#F5A524" />
        </g>
      )}

      {/* distant skyline */}
      <path fill={night ? '#0E1A2E' : '#22385A'} opacity={fog ? 0.55 : 0.9}
        d="M0 158h18v-22h14v10h10v-30h20v42h12v-18h16v24h14v-40h8v-8h12v48h18v-20h22v28h10v-36h24v34h16v-14h18v18h12v-46h6v-6h14v52h20v-24h16v28h14v-18h22v24h12v-30h20v30h14V220H0Z" />
      {/* near skyline */}
      <path fill={night ? '#081221' : '#152843'}
        d="M0 176h30v-18h26v24h20v-34h30v30h22v-12h28v18h18v-28h26v26h24v-16h32v20h20v-30h28v28h18v-14h30v18h28V220H0Z" />

      {/* street lights */}
      {[60, 190, 320].map((x) => (
        <g key={x}>
          <rect x={x} y="160" width="2" height="34" fill="#0B1729" />
          <rect x={x - 6} y="159" width="9" height="2" rx="1" fill="#0B1729" />
          {(night || fog > 0) && <circle cx={x - 4} cy="163" r="16" fill={`url(#lamp${id})`} />}
        </g>
      ))}

      {/* road */}
      <rect y="192" width="400" height="28" fill={night ? '#060E1A' : '#0E1B2E'} />
      <path d="M0 207h400" stroke="#F5A524" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="16 14" />

      {/* fog bands */}
      <g filter={`url(#blur${id})`} fill="#E9EEF5" className="scene-fog">
        <rect x="-40" y="120" width="300" height="26" rx="13" opacity={fogOpacity} />
        <rect x="140" y="146" width="320" height="30" rx="15" opacity={fogOpacity * 0.9} />
        <rect x="-60" y="172" width="360" height="28" rx="14" opacity={fogOpacity * 0.8} />
        {fog === 2 && <rect x="60" y="96" width="340" height="24" rx="12" opacity={0.35} />}
      </g>

      {cold && (
        <g fill="#CFE3FF" opacity="0.75">
          {[[36, 92], [118, 70], [214, 104], [356, 112], [170, 46]].map(([x, y]) => (
            <path key={`${x}`} transform={`translate(${x} ${y})`} d="M0 -4 L1 -1 L4 0 L1 1 L0 4 L-1 1 L-4 0 L-1 -1Z" />
          ))}
        </g>
      )}
    </svg>
  );
});
