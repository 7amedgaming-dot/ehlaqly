import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { loadFont } from '@remotion/google-fonts/IBMPlexSansArabic';

const { fontFamily } = loadFont('normal', { weights: ['500', '700'], subsets: ['arabic'] });

export const FPS = 30;
export const DURATION = 10 * FPS;

const BLUE = '#0B5BD3';
const RED = '#FF5A4E';
const NAVY = '#0B2A5B';

// «احجز دورك عند الحلاق من غير ما تستنى», split into two balanced lines
const TITLE_LINES = ['احجز دورك عند الحلاق', 'من غير ما تستنى'];
const SUB = 'احجز من البيت، وروح في معادك.';
const CTA = 'احجز دلوقتي';

const s = (sec: number) => sec * FPS;
const ease = Easing.bezier(0.45, 0, 0.2, 1);
const out = Easing.bezier(0.2, 0.8, 0.2, 1);
/** interpolate between two times (seconds), clamped and eased */
const tween = (f: number, from: number, to: number, a: number, b: number, e = ease) =>
  interpolate(f, [s(from), s(to)], [a, b], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

// Layout inside the 1080×1920 design box (the landscape version scales this box down).
const MARK_W = 560; // logo tile width
const MARK_H = (MARK_W * 760) / 775;
const MARK_Y = 700; // logo centre once everything has moved up
const START_SHIFT = 260; // the logo starts lower, at the screen centre (960)
const NAME_W = 470;
const NAME_H = (NAME_W * 270) / 665;
const NAME_Y = 1105; // name centre (final)
const POLE_SIDE = 395; // where the pole rests after sliding aside
const ORIGIN = '49.6% 51.4%'; // the chair's centre inside the logo tile

/** Barber pole: glass tube with turning blue/red stripes, navy caps. */
const Pole = ({ frame }: { frame: number }) => {
  const period = 84; // one stripe repeat, px
  const shift = (frame * 3.2) % period;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ width: 54, height: 40, borderRadius: '27px 27px 8px 8px', background: NAVY }} />
      <div style={{ width: 150, height: 26, borderRadius: 13, background: NAVY, marginTop: -4 }} />
      <div style={{ position: 'relative', width: 116, height: 400, marginTop: -4, marginBottom: -4, border: `7px solid ${NAVY}`, borderRadius: 18, overflow: 'hidden', background: '#fff' }}>
        <div
          style={{
            position: 'absolute', left: 0, right: 0, top: -period * 2, bottom: 0, transform: `translateY(${shift}px)`,
            backgroundImage: `repeating-linear-gradient(145deg, ${RED} 0 22px, #fff 22px 30px, ${BLUE} 30px 52px, #fff 52px 60px)`,
          }}
        />
        {/* cylinder shading */}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(11,42,91,.28), rgba(255,255,255,.45) 32%, rgba(255,255,255,0) 52%, rgba(11,42,91,.32))' }} />
      </div>
      <div style={{ width: 150, height: 26, borderRadius: 13, background: NAVY, marginBottom: -4 }} />
      <div style={{ width: 54, height: 40, borderRadius: '8px 8px 27px 27px', background: NAVY }} />
    </div>
  );
};

const Scene = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();

  // the whole stack drifts up from the centre once the logo is complete
  const lift = tween(f, 4.1, 5.0, START_SHIFT, 0);
  const markY = MARK_Y + lift;
  const nameY = NAME_Y + lift;

  // 1) the pole appears in the middle and turns
  const poleIn = spring({ frame: f, fps, config: { damping: 200 }, durationInFrames: s(0.6) });
  // 2) it slides aside (to the right), uncovering the chair behind it
  const slide = tween(f, 1.7, 2.6, 0, POLE_SIDE);
  // 4) it drops to the name row, shrinks, then sweeps right→left and the name appears behind it
  const toName = tween(f, 4.1, 4.9, 0, 1);
  const sweep = tween(f, 5.0, 5.9, 0, 1, Easing.inOut(Easing.cubic));
  const poleScale = interpolate(poleIn, [0, 1], [0.85, 1]) * interpolate(toName, [0, 1], [1, 0.46]);
  const poleX = slide + interpolate(sweep, [0, 1], [0, -(NAME_W / 2 + POLE_SIDE + 40)]);
  const poleY = interpolate(toName, [0, 1], [960, nameY]);
  const poleOpacity = poleIn * tween(f, 5.85, 6.25, 1, 0);
  const poleLeave = tween(f, 5.85, 6.25, 0, -40);

  // the chair shows up behind the pole as it slides
  const chairOpacity = tween(f, 1.8, 2.7, 0, 1);
  const chairScale = tween(f, 1.8, 2.9, 0.9, 1, out);
  // 3) the logo tile opens out from the chair; the blue chair hands over to the logo's white one
  const reveal = tween(f, 2.9, 3.8, 0, 106, out);
  const chairHandover = tween(f, 2.95, 3.35, 1, 0);
  const markPop = 1 + 0.04 * Math.sin(Math.PI * Math.min(1, Math.max(0, (f - s(2.9)) / s(0.9))));
  const shadow = tween(f, 3.4, 4.0, 0, 1);

  // the name is shown only to the right of the pole while it sweeps
  const nameLeft = 540 - NAME_W / 2;
  const poleScreenX = 540 + poleX;
  const nameCut = Math.min(100, Math.max(0, ((poleScreenX - nameLeft) / NAME_W) * 100));
  const nameVisible = f >= s(5.0);

  // 5) title, word by word from the right
  const lines = TITLE_LINES.map((l) => l.split(' '));
  // 6) sub line, 7) button
  const subIn = tween(f, 7.0, 7.6, 0, 1, out);
  const ctaIn = spring({ frame: f - s(7.7), fps, config: { damping: 12, stiffness: 140 } });
  const press = f > s(9.0) ? 1 - 0.05 * Math.sin(Math.PI * Math.min(1, (f - s(9.0)) / s(0.35))) : 1;

  return (
    <>
      {/* logo */}
      <div style={{ position: 'absolute', left: 540 - MARK_W / 2, top: markY - MARK_H / 2, width: MARK_W, height: MARK_H, transform: `scale(${markPop})` }}>
        <div style={{ position: 'absolute', inset: 0, filter: `drop-shadow(0 ${24 * shadow}px ${40 * shadow}px rgba(11,91,211,${0.22 * shadow}))` }}>
          <div style={{ position: 'absolute', inset: 0, clipPath: `circle(${reveal}% at ${ORIGIN})` }}>
            <Img src={staticFile('mark.png')} style={{ width: '100%', height: '100%' }} />
          </div>
        </div>
        <Img
          src={staticFile('chair-blue.png')}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: chairOpacity * chairHandover, transform: `scale(${chairScale})`, transformOrigin: ORIGIN }}
        />
      </div>

      {/* the name, exactly as in the logo image */}
      {nameVisible && (
        <div style={{ position: 'absolute', left: nameLeft, top: nameY - NAME_H / 2, width: NAME_W, height: NAME_H, clipPath: `inset(0 0 0 ${nameCut}%)` }}>
          <Img src={staticFile('name.png')} style={{ width: '100%', height: '100%' }} />
        </div>
      )}

      {/* title */}
      <div dir="rtl" style={{ position: 'absolute', left: 70, right: 70, top: 1290, textAlign: 'center', fontFamily, fontWeight: 700, fontSize: 64, lineHeight: 1.45, color: NAVY }}>
        {lines.map((line, li) => (
          <div key={li}>
            {line.map((w, wi) => {
              const i = wi + (li ? lines[0].length : 0);
              const t = tween(f, 6.0 + i * 0.12, 6.45 + i * 0.12, 0, 1, out);
              return (
                <span key={wi} style={{ display: 'inline-block', opacity: t, transform: `translateY(${(1 - t) * 18}px)`, marginInline: 9 }}>
                  {w}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      {/* sub line */}
      <div dir="rtl" style={{ position: 'absolute', left: 70, right: 70, top: 1500, textAlign: 'center', fontFamily, fontWeight: 500, fontSize: 44, color: '#4A5B78', opacity: subIn, transform: `translateY(${(1 - subIn) * 16}px)` }}>
        {SUB}
      </div>

      {/* button */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 1640, display: 'flex', justifyContent: 'center' }}>
        <div
          dir="rtl"
          style={{
            fontFamily, fontWeight: 700, fontSize: 54, color: '#fff', background: BLUE, borderRadius: 999, padding: '26px 96px 30px',
            boxShadow: '0 18px 36px rgba(11,91,211,.32)', opacity: Math.min(1, ctaIn * 1.4), transform: `scale(${interpolate(ctaIn, [0, 1], [0.7, 1]) * press})`,
          }}
        >
          {CTA}
        </div>
      </div>

      {/* the pole, always in front */}
      <div style={{ position: 'absolute', left: 540, top: poleY, transform: `translate(-50%, -50%) translateX(${poleX + poleLeave}px) scale(${poleScale})`, opacity: poleOpacity }}>
        <Pole frame={f} />
      </div>
    </>
  );
};

export const Promo = ({ landscape }: { landscape: boolean }) => {
  // landscape: the same 1080×1920 design, scaled so the band holding content (≈ y 420…1760) fits 1080 high
  const k = 0.66;
  const box = landscape
    ? { left: (1920 - 1080) / 2, top: 540 - 1090, transform: `scale(${k})`, transformOrigin: '540px 1090px' }
    : { left: 0, top: 0 };
  return (
    <AbsoluteFill style={{ background: '#fff', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', width: 1080, height: 1920, ...box }}>
        <Scene />
      </div>
    </AbsoluteFill>
  );
};
