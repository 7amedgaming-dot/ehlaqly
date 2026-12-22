'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { call, sb, sbAvailable, type SignInWays } from '@/lib/sb';
import { loadBarberStart } from '@/lib/barber-startup';
import GmailGate, { PhoneGate } from '@/components/GmailGate';
import Icon from '@/components/Icon';
import HomeLogo from '@/components/HomeLogo';
import HeaderTools from '@/components/HeaderTools';
import { Loading } from '@/components/ui';
import './barber.css';
import { useT } from '@/lib/prefs-context';
import { type MyShop } from '@/components/barber/desk/types';
import { JoinOrRegister } from '@/components/barber/desk/register';
import ShopDraftClaim, { ShopInvite } from '@/components/barber/ShopDraftClaim';

// Keep the signed-out shop entry light; the full desk loads only after the account's shops are ready.
const Desk = dynamic(() => import('@/components/barber/desk/Desk').then((module) => module.Desk), {
  loading: () => <Loading />,
});

/**
 * The barber's screen on the real database. Sign in → register the shop and pick its tier →
 *  • الفئة التالتة (محل بسيط): requests on the phone like a ride app — accept, call the customer, close it.
 *  • الفئة التانية / الأولى (بسيستم): requests (or auto-accept), chairs and queue.
 * New requests ring and show a notification while this screen is open.
 */
export default function BarberPage() {
  const t = useT();
  const [shops, setShops] = useState<MyShop[] | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const [gmail, setGmail] = useState(true);
  const [phoneOk, setPhoneOk] = useState(true);   // a barber account needs a phone number too
  // the shop or branch the desk opens: the last one picked on this device (R7.1, R20.1)
  const [pickId, setPickId] = useState<string | null>(() => { try { return localStorage.getItem(SHOP_KEY); } catch { return null; } });
  const pickShop = (id: string) => { setPickId(id); try { localStorage.setItem(SHOP_KEY, id); } catch { /* private mode */ } };
  const load = useCallback(async () => {
    if (!sbAvailable) { setSignedIn(false); return; }
    setStartFailed(false);
    try {
      const result = await loadBarberStart({
        readSession: async () => {
          const { data, error } = await sb().auth.getSession();
          if (error) throw error;
          return data.session;
        },
        readShops: () => call<MyShop[]>('my_shops'),
        readGmail: () => call<boolean>('my_has_gmail'),
        readWays: () => call<SignInWays>('my_sign_in_ways'),
      });
      setSignedIn(result.signedIn);
      if (!result.signedIn) { setShops(null); return; }
      setGmail(result.gmail);
      setPhoneOk(result.phoneOk);
      setShops(result.shops);
    } catch {
      setStartFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (startFailed && !shops?.length) return <Frame signedIn={signedIn === true}><div className="card grid gap-2" role="alert"><p>{t('مقدرناش نكمل دلوقتي. جرّب تاني.')}</p><button className="btn" type="button" onClick={() => void load()}>{t('حاول تاني')}</button></div></Frame>;
  if (signedIn === null || (signedIn && shops === null)) return <Frame signedIn={false}><div className="empty">{t('بنفتح...')}</div></Frame>;
  if (!signedIn) {
    return (
      <Frame signedIn={false}>
        <ShopInvite />
        <div className="card grid gap-3 text-center" style={{ maxWidth: 480, margin: '0 auto' }}>
          <span className="who-ico" style={{ justifySelf: 'center' }}><Icon name="scissors" size={40} /></span>
          <h1 className="h3">{t('حساب الحلاق')}</h1>
          <p className="muted">{t('اعمل حساب برقم موبايلك أو ادخل بحسابك، وبعدها سجّل محلك.')}</p>
          <Link className="btn lg" href="/login?as=barber">{t('اعمل حساب حلاق')}</Link>
          <Link className="btn ghost" href="/login?as=barber&mode=signin">{t('عندي حساب، ادخل')}</Link>
        </div>
      </Frame>
    );
  }
  if (!shops!.length && !gmail) return <Frame signedIn><ShopInvite /><GmailGate onDone={load} /></Frame>;
  if (!shops!.length && !phoneOk) return <Frame signedIn><ShopInvite /><PhoneGate onDone={load} /></Frame>;
  if (!shops!.length) return <Frame signedIn><ShopInvite /><ShopDraftClaim onDone={load} /><JoinOrRegister onDone={load} /></Frame>;
  const shop = shops!.find((s) => s.id === pickId) ?? shops![0];
  return (
    <Frame signedIn inDesk>
      {shops!.length > 1 && <ShopSwitch shops={shops!} current={shop.id} onPick={pickShop} />}
      <Desk key={shop.id} shop={shop} reload={load} />
    </Frame>
  );
}

const SHOP_KEY = 'ehlaqly:desk-shop';

/** More than one shop (a Business owner's branches, or shops the account works in): which desk to open. */
function ShopSwitch({ shops, current, onPick }: { shops: MyShop[]; current: string; onPick: (id: string) => void }) {
  const t = useT();
  const mainName = (id: string | null | undefined) => shops.find((s) => s.id === id)?.name;
  return (
    <label className="field shop-switch">
      <span className="small muted">{t('المحل أو الفرع')}</span>
      <select className="input" value={current} onChange={(e) => onPick(e.target.value)}>
        {shops.map((s) => (
          <option key={s.id} value={s.id}>
            {s.main_shop_id ? t('فرع {name} · {main}', { name: s.name, main: mainName(s.main_shop_id) ?? '' }) : s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** inDesk: the shop desk, whose «المزيد» has sign-out; before a shop exists the header keeps «خروج». */
function Frame({ children, signedIn, inDesk = false }: { children: React.ReactNode; signedIn: boolean; inDesk?: boolean }) {
  const t = useT();
  return (
    <div className="dash">
      <header className="dash-top">
        <div className="dash-inner dash-head">
          <HomeLogo sub={t('حساب المحل')} />
          <span className="row">{signedIn && <HeaderTools />}{signedIn && !inDesk && <button className="btn sm ghost" onClick={() => sb().auth.signOut().then(() => location.assign('/login'))}>{t('خروج')}</button>}</span>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="dash-inner dash-body">{children}</main>
    </div>
  );
}
