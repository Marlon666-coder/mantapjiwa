import { crestLayers, CREST_H, CREST_W, crestTextColor } from '../../data/crest';
import type { CrestDef } from '../../data/types';

export function Crest({ crest, size = 40 }: { crest: CrestDef; size?: number }) {
  const layers = crestLayers(crest);
  return (
    <svg width={size} height={(size * CREST_H) / CREST_W} viewBox={`0 0 ${CREST_W} ${CREST_H}`} aria-hidden>
      <defs>
        <clipPath id={`cc-${crest.initials}-${crest.shape}`}>
          <path d={crestLayers(crest)[0].d} transform="translate(50 60) scale(0.9) translate(-50 -60)" />
        </clipPath>
      </defs>
      {layers.map((l, i) => {
        const transform = l.scale && l.scale !== 1 ? `translate(50 60) scale(${l.scale}) translate(-50 -60)` : undefined;
        return (
          <path
            key={i}
            d={l.d}
            fill={l.fill ?? 'none'}
            stroke={l.stroke}
            strokeWidth={l.strokeWidth ?? 2}
            strokeLinejoin="round"
            strokeLinecap="round"
            transform={transform}
            clipPath={l.clip ? `url(#cc-${crest.initials}-${crest.shape})` : undefined}
          />
        );
      })}
      <text x="50" y="91" textAnchor="middle" dominantBaseline="middle" fontFamily="var(--head)" fontWeight="800" fontSize="15" fill={crestTextColor(crest)}>
        {crest.initials}
      </text>
    </svg>
  );
}
