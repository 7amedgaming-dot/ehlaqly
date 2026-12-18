import type { ReactNode } from 'react';

/** Drawn pictures of each install step (our own simple mockups, no third-party screenshots). Arabic only, like the page. */

const INK = 'var(--ink)', SURF = 'var(--surface)', SURF2 = 'var(--surface-2)', LINE = 'var(--line)', MUTED = 'var(--muted)', ACC = 'var(--accent)', ACC_INK = 'var(--accent-ink)';

const T = ({ x, y, s = 9, c = INK, w = 700, ltr, children, anchor = 'middle' }: { x: number; y: number; s?: number; c?: string; w?: number; ltr?: boolean; children: ReactNode; anchor?: 'start' | 'middle' | 'end' }) =>
  // anchor is visual (start = left, end = right); SVG reads start/end along the text direction, so flip it for Arabic
  <text x={x} y={y} fontSize={s} fill={c} fontWeight={w} direction={ltr ? 'ltr' : 'rtl'}
    textAnchor={anchor === 'middle' || ltr ? anchor : anchor === 'end' ? 'start' : 'end'}>{children}</text>;

/** The tap mark: a box around what to press (never over its label). */
const Tap = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => <g className="dl-tap">
  <rect x={x - w / 2 - 3} y={y - h / 2 - 3} width={w + 6} height={h + 6} rx={Math.min(h, w) / 2 + 3} fill={ACC} opacity={0.12} />
  <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={Math.min(h, w) / 2} fill="none" stroke={ACC} strokeWidth={2} />
</g>;

const Logo = ({ x, y, s }: { x: number; y: number; s: number }) =>
  <image href="/icons/icon-192.png" x={x} y={y} width={s} height={s} style={{ clipPath: `inset(0 round ${s * 0.22}px)` }} />;

function Browser({ label, children }: { label: string; children?: ReactNode }) {
  return <svg viewBox="0 0 240 150" role="img" aria-label={label} className="dl-shot wide">
    <rect x={6} y={6} width={228} height={138} rx={10} fill={SURF} stroke={LINE} strokeWidth={1.5} />
    <path d="M6 16a10 10 0 0 1 10-10h208a10 10 0 0 1 10 10v20H6z" fill={SURF2} />
    {[18, 28, 38].map(x => <circle key={x} cx={x} cy={21} r={3} fill={LINE} />)}
    <rect x={50} y={13} width={152} height={16} rx={8} fill={SURF} stroke={LINE} />
    <T x={60} y={24.5} s={8.5} w={400} ltr anchor="start">ehlaqly.com</T>
    <g fill={MUTED}>{[17, 21, 25].map(y => <circle key={y} cx={220} cy={y} r={1.4} />)}</g>
    {children ?? <PageBody />}
  </svg>;
}

const PageBody = () => <g>
  <Logo x={104} y={50} s={32} />
  <T x={120} y={98} s={11}>احلقلي</T>
  <rect x={70} y={108} width={100} height={8} rx={4} fill={SURF2} />
  <rect x={88} y={122} width={64} height={12} rx={6} fill={ACC} />
</g>;

function Phone({ label, children }: { label: string; children: ReactNode }) {
  return <svg viewBox="0 0 150 260" role="img" aria-label={label} className="dl-shot tall">
    <rect x={5} y={4} width={140} height={252} rx={20} fill={INK} />
    <rect x={11} y={12} width={128} height={236} rx={14} fill={SURF} />
    <rect x={55} y={17} width={40} height={6} rx={3} fill={INK} />
    {children}
  </svg>;
}

/** A centred dialog on a dimmed phone screen. */
const Dialog = ({ title, ok, cancel, logo }: { title: string; ok: string; cancel: string; logo?: boolean }) => <g>
  <rect x={11} y={12} width={128} height={236} rx={14} fill={INK} opacity={0.35} />
  <rect x={20} y={84} width={110} height={98} rx={12} fill={SURF} />
  {logo && <Logo x={63} y={92} s={24} />}
  <T x={75} y={logo ? 132 : 112} s={8.5}>{title}</T>
  <T x={50} y={166} s={9} c={MUTED}>{cancel}</T>
  <T x={102} y={166} s={9} c={ACC}>{ok}</T>
  <Tap x={102} y={163} w={36} h={20} />
</g>;

// —— Computer (Chrome / Edge) ——
export const PcOpen = () => <Browser label="المتصفح فاتح ehlaqly.com" />;
export const PcInstallIcon = () => <Browser label="علامة التثبيت في آخر شريط العنوان">
  <PageBody />
  <g stroke={INK} strokeWidth={1.3} fill="none"><rect x={186} y={16} width={11} height={8} rx={1.5} /><path d="M191.5 18v4.5m-2-2 2 2 2-2" /></g>
  <Tap x={191.5} y={20} w={18} h={14} />
</Browser>;
export const PcConfirm = () => <Browser label="رسالة تثبيت التطبيق">
  <PageBody />
  <rect x={92} y={34} width={136} height={90} rx={9} fill={SURF} stroke={LINE} strokeWidth={1.5} />
  <T x={218} y={52} s={11} anchor="end">تثبيت التطبيق؟</T>
  <Logo x={196} y={60} s={22} />
  <T x={190} y={72} s={10} anchor="end">احلقلي</T>
  <T x={190} y={84} s={8} c={MUTED} w={400} ltr anchor="end">ehlaqly.com</T>
  <rect x={102} y={96} width={48} height={18} rx={9} fill={ACC} />
  <T x={126} y={108.5} s={9.5} c={ACC_INK}>تثبيت</T>
  <T x={180} y={108.5} s={9.5} c={MUTED}>إلغاء</T>
  <Tap x={126} y={105} w={54} h={24} />
</Browser>;
export const PcDone = () => <svg viewBox="0 0 240 150" role="img" aria-label="احلقلي على سطح المكتب" className="dl-shot wide">
  <rect x={6} y={6} width={228} height={138} rx={10} fill={ACC} opacity={0.16} />
  <rect x={6} y={128} width={228} height={16} fill={SURF2} />
  <rect x={70} y={22} width={150} height={96} rx={8} fill={SURF} stroke={LINE} />
  <rect x={70} y={22} width={150} height={14} rx={8} fill={SURF2} />
  <Logo x={204} y={25} s={8} />
  <T x={198} y={32} s={7} anchor="end">احلقلي</T>
  <g transform="translate(75 0)"><PageBodySmall /></g>
  <Logo x={22} y={30} s={26} />
  <T x={35} y={68} s={8}>احلقلي</T>
  <Tap x={35} y={50} w={40} h={48} />
</svg>;
const PageBodySmall = () => <g><Logo x={58} y={46} s={24} /><T x={70} y={84} s={9}>احلقلي</T><rect x={40} y={92} width={60} height={9} rx={4.5} fill={ACC} /></g>;

// —— Android (APK) ——
export const ApkDownload = () => <Phone label="زرار نزّل الأبليكيشن">
  <Logo x={55} y={60} s={40} />
  <T x={75} y={122} s={10}>أبليكيشن احلقلي</T>
  <rect x={25} y={140} width={100} height={26} rx={13} fill={ACC} />
  <T x={75} y={157} s={8.5} c={ACC_INK}>نزّل الأبليكيشن</T>
  <Tap x={75} y={153} w={108} h={34} />
</Phone>;
export const ApkOpen = () => <Phone label="إشعار اكتمال التنزيل">
  <rect x={17} y={32} width={116} height={40} rx={9} fill={SURF2} />
  <T x={123} y={48} s={8} anchor="end" ltr>ehlaqly.apk</T>
  <T x={123} y={62} s={7.5} c={MUTED} w={400} anchor="end">اكتمل التنزيل · دوس للفتح</T>
  <g fill={LINE}>{[90, 110, 130, 150].map(y => <rect key={y} x={22} y={y} width={106} height={10} rx={5} />)}</g>
  <Tap x={75} y={52} w={122} h={46} />
</Phone>;
export const ApkAllow = () => <Phone label="السماح بالتثبيت من المصدر ده">
  <T x={128} y={44} s={8.5} anchor="end">تثبيت تطبيقات غير معروفة</T>
  <rect x={17} y={60} width={116} height={34} rx={8} fill={SURF2} />
  <T x={124} y={81} s={7.5} anchor="end">السماح من المصدر ده</T>
  <rect x={24} y={70} width={24} height={14} rx={7} fill={ACC} />
  <circle cx={41} cy={77} r={5} fill={ACC_INK} />
  <Tap x={36} y={77} w={32} h={22} />
</Phone>;
export const ApkInstall = () => <Phone label="رسالة تثبيت الأبليكيشن">
  <Dialog logo title="عايز تثبّت الأبليكيشن ده؟" ok="تثبيت" cancel="إلغاء" />
</Phone>;
export const ApkNotify = () => <Phone label="السماح بالإشعارات">
  <Dialog logo title="تسمح لاحلقلي بالإشعارات؟" ok="السماح" cancel="لأ" />
</Phone>;

// —— iPhone (Safari) ——
const SafariBar = ({ share }: { share?: boolean }) => <g>
  <rect x={11} y={206} width={128} height={42} fill={SURF2} />
  <rect x={22} y={210} width={106} height={14} rx={7} fill={SURF} stroke={LINE} />
  <T x={75} y={220} s={7.5} w={400} ltr>ehlaqly.com</T>
  <g stroke={MUTED} strokeWidth={1.3} fill="none">
    <path d="M28 236l-4-4 4-4" /><path d="M44 228l4 4-4 4" />
    <g stroke={share ? ACC : MUTED}><rect x={70} y={231} width={10} height={9} rx={1.5} /><path d="M75 237v-11m-3 3 3-3 3 3" /></g>
    <path d="M100 229h8m-8 4h8m-8 4h8" /><rect x={118} y={228} width={9} height={9} rx={2} />
  </g>
</g>;
export const IosOpen = () => <Phone label="الموقع فاتح في Safari">
  <Logo x={55} y={60} s={40} />
  <T x={75} y={122} s={10}>احلقلي</T>
  <rect x={35} y={134} width={80} height={8} rx={4} fill={SURF2} />
  <SafariBar />
  <Tap x={75} y={217} w={112} h={20} />
</Phone>;
export const IosShare = () => <Phone label="زرار المشاركة تحت في Safari">
  <Logo x={55} y={60} s={40} />
  <T x={75} y={122} s={10}>احلقلي</T>
  <SafariBar share />
  <Tap x={75} y={234} w={20} h={20} />
</Phone>;
export const IosSheet = () => <Phone label="إضافة إلى الشاشة الرئيسية في قايمة المشاركة">
  <rect x={11} y={12} width={128} height={236} rx={14} fill={INK} opacity={0.35} />
  <path d="M11 110h128v124a14 14 0 0 1-14 14H25a14 14 0 0 1-14-14z" fill={SURF} />
  {[['نسخ', 126], ['إضافة إلى الشاشة الرئيسية', 152], ['إضافة إشارة مرجعية', 178], ['طباعة', 204]].map(([t, y]) => <g key={t}>
    <rect x={18} y={(y as number) - 12} width={114} height={20} rx={6} fill={SURF2} />
    <T x={124} y={(y as number) + 1} s={7.5} anchor="end">{t}</T>
  </g>)}
  <Tap x={75} y={152} w={120} h={26} />
</Phone>;
export const IosAdd = () => <Phone label="زرار إضافة فوق">
  <rect x={11} y={26} width={128} height={20} fill={SURF2} />
  <T x={128} y={39} s={7.5} c={ACC} w={400} anchor="end">إلغاء</T>
  <T x={22} y={39} s={8} c={ACC} anchor="start">إضافة</T>
  <Tap x={32} y={36} w={30} h={18} />
  <rect x={17} y={58} width={116} height={50} rx={8} fill={SURF2} />
  <Logo x={101} y={66} s={26} />
  <T x={94} y={80} s={9} anchor="end">احلقلي</T>
  <T x={94} y={94} s={7} c={MUTED} w={400} anchor="end" ltr>ehlaqly.com</T>
</Phone>;
export const IosDone = () => <Phone label="أيقونة احلقلي على الشاشة الرئيسية">
  <rect x={11} y={12} width={128} height={236} rx={14} fill={ACC} opacity={0.16} />
  {[0, 1, 2, 3].flatMap(r => [0, 1, 2, 3].map(c => r === 1 && c === 2
    ? <Logo key={`${r}${c}`} x={22 + c * 29} y={40 + r * 36} s={22} />
    : <rect key={`${r}${c}`} x={22 + c * 29} y={40 + r * 36} width={22} height={22} rx={5} fill={SURF} opacity={0.75} />))}
  <T x={33 + 2 * 29} y={40 + 36 + 31} s={6.5}>احلقلي</T>
  <Tap x={33 + 2 * 29} y={94} w={30} h={38} />
</Phone>;
