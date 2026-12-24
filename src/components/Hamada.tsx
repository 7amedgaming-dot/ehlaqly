import { useId } from 'react';
import type { AiRole } from '@/lib/ai';

/** «حمادة», the face of Ehlaqly AI: a barber robot whose ears are barber poles. They turn while he thinks. */
export default function Hamada({ role, mood = 'idle', bust = false, size = 48 }: { role: AiRole; mood?: 'idle' | 'thinking' | 'hello'; bust?: boolean; size?: number }) {
  const id = useId().replace(/[^\w-]/g, ''), u = (n: string) => `url(#${id}${n})`;
  const pole = (x: number) => <g>
    <rect x={x} y="84" width="15" height="42" fill="#fff" />
    <g clipPath={u(x < 100 ? 'l' : 'r')}><g className="hm-pole">
      {[0, 1, 2, 3, 4, 5].map((i) => <g key={i}>
        <path d={`M${x - 2} ${76 + i * 18}l19 -10v6l-19 10z`} fill="#e23b3b" />
        <path d={`M${x - 2} ${85 + i * 18}l19 -10v6l-19 10z`} fill="#1558d6" />
      </g>)}
    </g></g>
    <rect x={x} y="84" width="15" height="42" fill={u('gloss')} />
    <rect x={x - 2} y="79" width="19" height="8" rx="4" fill="#c9d6ea" /><rect x={x - 2} y="123" width="19" height="8" rx="4" fill="#c9d6ea" />
  </g>;
  return (
    <svg className={`hamada ${mood}`} width={size} height={size} viewBox={bust ? '0 0 200 200' : '22 26 156 156'} aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}shell`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" /><stop offset="1" stopColor="#d3e0f4" /></linearGradient>
        <linearGradient id={`${id}face`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#17325f" /><stop offset="1" stopColor="#081630" /></linearGradient>
        <linearGradient id={`${id}hair`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#32466d" /><stop offset="1" stopColor="#0c1730" /></linearGradient>
        <linearGradient id={`${id}gloss`}><stop stopColor="#0b1c3f" stopOpacity=".28" /><stop offset=".35" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#0b1c3f" stopOpacity=".28" /></linearGradient>
        <clipPath id={`${id}l`}><rect x="29" y="84" width="15" height="42" /></clipPath>
        <clipPath id={`${id}r`}><rect x="156" y="84" width="15" height="42" /></clipPath>
        <clipPath id={`${id}b`}><path d="M44 204c0-30 22-44 56-44s56 14 56 44z" /></clipPath>
      </defs>

      {/* body and what he wears */}
      <rect x="86" y="146" width="28" height="22" rx="8" fill="#9fb3d1" />
      <g clipPath={u('b')}>
        <rect x="40" y="156" width="120" height="48" fill={role === 'admin' ? '#12284f' : u('shell')} />
        {role === 'admin' && <>
          <path d="M82 158l18 30 18-30z" fill="#fff" /><path d="M96 166h8l3 5-4 5 4 26h-14l4-26-4-5z" fill="#1558d6" />
          <path d="M82 156l-12 10 24 36 6-12zM118 156l12 10-24 36-6-12z" fill="#1d3c72" />
        </>}
        {role === 'barber' && <>
          <path d="M76 156l6 18h36l6-18h9l-5 20 8 28H64l8-28-5-20z" fill="#1558d6" />
          <rect x="82" y="184" width="36" height="20" rx="4" fill="#0f47b3" />
          <path d="M88 189v-13h12v13" fill="#ffd166" /><path d="M90 176v-5M93 176v-5M96 176v-5M99 176v-5" stroke="#ffd166" strokeWidth="1.7" />
          <path d="M107 190l5-15M113 190l-5-15" stroke="#dfe9f8" strokeWidth="2.6" strokeLinecap="round" />
        </>}
        {role === 'customer' && <>
          <rect x="40" y="156" width="120" height="48" fill="#eaf2ff" />
          {[52, 72, 92, 112, 132, 150].map((x) => <path key={x} d={`M100 150L${x - 8} 206h8z`} fill="#7fb0ff" opacity=".6" />)}
          <path d="M76 161c14 8 34 8 48 0" fill="none" stroke="#1558d6" strokeWidth="7" strokeLinecap="round" />
        </>}
      </g>
      {bust && <g className="hm-hand">
        <path d="M152 188c14-4 20-14 21-26" fill="none" stroke={role === 'admin' ? '#12284f' : '#c3d3eb'} strokeWidth="13" strokeLinecap="round" />
        {/* the same open hand twice: a wider dark one behind makes the outline */}
        <g strokeLinecap="round" fill="none" stroke="#8fa8cf"><circle cx="174" cy="152" r="8" strokeWidth="11" /><path d="M167 144l-4-10M174 142v-13M181 144l5-10M165 154l-8-4" strokeWidth="10" /></g>
        <g strokeLinecap="round" stroke="#fff"><circle cx="174" cy="152" r="8" fill="#fff" strokeWidth="7" /><path d="M167 144l-4-10M174 142v-13M181 144l5-10M165 154l-8-4" strokeWidth="6.5" /></g>
      </g>}

      {/* head */}
      <g className="hm-head">
        {pole(29)}{pole(156)}
        <rect x="42" y="56" width="116" height="96" rx="42" fill={u('shell')} stroke="#b4c6e2" strokeWidth="1.5" />
        <rect x="55" y="80" width="90" height="60" rx="27" fill={u('face')} />
        <path d="M70 87c10-4 24-4 32-3" stroke="#fff" strokeOpacity=".28" strokeWidth="4" strokeLinecap="round" fill="none" />
        {/* the hair: short sides and a combed quiff */}
        <path d="M44 88c-3-22 8-38 27-42l66 2c14 6 20 20 19 40-5-10-10-16-18-18-24 5-52 5-72-1-11 3-17 9-22 19z" fill={u('hair')} />
        <path d="M61 66C54 44 72 27 102 28c26 0 49 8 50 24 0 6-4 10-10 11 1-5-1-8-5-10-14 17-46 22-76 13z" fill={u('hair')} />
        <path d="M74 55c10-13 30-19 56-15M82 61c14-4 30-10 44-15" fill="none" stroke="#7f9cd0" strokeWidth="3" strokeLinecap="round" opacity=".7" />
        {/* the face on the screen */}
        <g className="hm-eyes">
          {mood === 'hello'
            ? <path d="M74 105q8-12 16 0M110 105q8-12 16 0" fill="none" stroke="#7fe3ff" strokeWidth="6" strokeLinecap="round" />
            : <><rect x="77" y="93" width="11" height="17" rx="5.5" fill="#7fe3ff" /><rect x="112" y="93" width="11" height="17" rx="5.5" fill="#7fe3ff" /></>}
        </g>
        <path d="M100 116c-4-5-12-5-16 0-3 4-8 4-11 1 1 8 11 12 19 9 4-1 7-3 8-5 1 2 4 4 8 5 8 3 18-1 19-9-3 3-8 3-11-1-4-5-12-5-16 0z" fill="#fff" />
        <path d="M94 130q6 4 12 0" fill="none" stroke="#7fe3ff" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}
