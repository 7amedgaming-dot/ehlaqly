/**
 * احلقلي logo mark: a location pin with a barber chair inside, the chair's stem is a barber pole,
 * and a red dot for "your turn". Every part has a class so the opening screen can animate it.
 */
export default function LogoMark({ size = 200, className, stemId = 'lm-stem' }: { size?: number; className?: string; stemId?: string }) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} role="img" aria-label="احلقلي">
      <defs>
        <clipPath id={stemId}><rect x="94" y="121" width="12" height="19" /></clipPath>
      </defs>
      <circle className="lm-tile" cx="100" cy="100" r="100" fill="#023FCC" />
      {/* pin outline, drawn around the chair */}
      <path className="lm-pin" d="M100 172 L56 126 A60 60 0 1 1 144 126 Z" fill="none" stroke="#fff" strokeWidth="11" strokeLinejoin="round" pathLength={100} />
      {/* the gap in the pin where the red dot sits */}
      <circle className="lm-gap" cx="148" cy="50" r="16" fill="#023FCC" />
      <circle className="lm-dot" cx="148" cy="50" r="10" fill="#FC2420" />
      {/* signal arc above the chair */}
      <path className="lm-arc" d="M74 66 A38 38 0 0 1 126 66" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      {/* chair */}
      <path className="lm-back" d="M84 82 Q84 74 92 74 H108 Q116 74 116 82 L112 104 H88 Z" fill="#fff" />
      <g className="lm-seat" fill="#fff">
        <rect x="71" y="98" width="11" height="22" rx="5" />
        <rect x="118" y="98" width="11" height="22" rx="5" />
        <rect x="78" y="106" width="44" height="14" rx="6" />
      </g>
      {/* the stem is a little barber pole */}
      <g className="lm-stem" clipPath={`url(#${stemId})`}>
        <rect x="94" y="121" width="12" height="19" fill="#fff" />
        <g transform="rotate(-35 100 130)">
          <rect x="80" y="119" width="40" height="4" fill="#FC2420" />
          <rect x="80" y="127" width="40" height="4" fill="#023FCC" />
          <rect x="80" y="135" width="40" height="4" fill="#FC2420" />
        </g>
      </g>
      <rect className="lm-base" x="82" y="140" width="36" height="7" rx="3.5" fill="#fff" />
    </svg>
  );
}
