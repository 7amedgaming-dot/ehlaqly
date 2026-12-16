import { Loading } from '@/components/ui';
import dynamic from 'next/dynamic';
import Icon from '@/components/Icon';
import { AccountRow, AccountSection } from '@/components/AccountMenu';
import HoursEditor from '@/components/barber/HoursEditor';
import LinkWays from '@/components/LinkWays';
import { can, type ShopAccess } from '@/lib/shop-roles';
import { MANAGE_ON_WEB } from '@/lib/useNative';
import { useT } from '@/lib/prefs-context';
import ShopContact, { type ShopIdentity } from '@/components/barber/ShopContact';
import { MyPay } from '@/components/barber/PaySlips';
import type { DeskInfo } from '@/components/barber/ReceiptDesk';
import type { MyShop } from './types';
import type { Tab } from './nav';
import type { Act } from './useDesk';
import { AcceptSetting, AutoCloseSetting, LoyaltySetting } from './controls';

const ReferralCard = dynamic(() => import('@/components/barber/ReferralCard'), { loading: () => <Loading inline /> });
const Subscribe = dynamic(() => import('@/components/barber/Subscribe'), { loading: () => <Loading inline /> });
const BarberProfileEditor = dynamic(() => import('@/components/barber/BarberProfileEditor'), { loading: () => <Loading inline /> });
const ChangePassword = dynamic(() => import('@/components/ChangePassword'), { loading: () => <Loading inline /> });
const LinkedAccounts = dynamic(() => import('@/components/LinkedAccounts'), { loading: () => <Loading inline /> });
const ShopEditor = dynamic(() => import('@/components/barber/ShopEditor'), { loading: () => <Loading inline /> });
const SheetImport = dynamic(() => import('@/components/barber/SheetImport'), { loading: () => <Loading inline /> });
const ServicesManager = dynamic(() => import('@/components/barber/Catalog').then((m) => m.ServicesManager), { loading: () => <Loading inline /> });
const ExportMyData = dynamic(() => import('@/components/MyDevices').then((m) => m.ExportMyData), { loading: () => <Loading inline /> });
const OffersPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.OffersPanel), { loading: () => <Loading inline /> });
const QrPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.QrPanel), { loading: () => <Loading inline /> });
const ReferralPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.ReferralPanel), { loading: () => <Loading inline /> });
const ReviewsPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.ReviewsPanel), { loading: () => <Loading inline /> });
const TeamPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.TeamPanel), { loading: () => <Loading inline /> });
const AuditLog = dynamic(() => import('@/components/barber/AuditLog'), { loading: () => <Loading inline /> });
const LogoEditor = dynamic(() => import('@/components/barber/LogoEditor'), { loading: () => <Loading inline /> });

type Props = {
  shop: MyShop; ios: boolean | null; native: boolean; marketplace: boolean; shopTabs: string[][]; section: string; setSection: (k: string) => void;
  reload: () => void; simple: boolean; imported: number; setImported: (f: (x: number) => number) => void; reloadInfo: () => unknown;
  access: ShopAccess | null; identity: ShopIdentity | null; reloadIdentity: () => void; canAutoAccept: boolean; act: Act;
  logo: string; reloadLogo: () => unknown; info: DeskInfo | null; setTab: (k: Tab) => unknown;
};

/** The desk's «المحل» tab: the plan, offers, services, team, profile, reviews, QR and the shop's own data. */
export function ShopTab({ shop, ios, native, marketplace, shopTabs, section, setSection, reload, simple, imported, setImported, reloadInfo, access, identity, reloadIdentity, canAutoAccept, act, logo, reloadLogo, info, setTab }: Pick<Props, 'shop' | 'ios' | 'native' | 'marketplace' | 'shopTabs' | 'section' | 'setSection' | 'reload' | 'simple' | 'imported' | 'setImported' | 'reloadInfo' | 'access' | 'identity' | 'reloadIdentity' | 'canAutoAccept' | 'act' | 'logo' | 'reloadLogo' | 'info' | 'setTab'>) {
  const t = useT();
  return (
    <div className="grid gap-3">
      <div className="tool-tabs shop-tabs" role="tablist">
        {shopTabs.map(([k, l, i]) => (
          <button key={k} role="tab" aria-selected={section === k} className={`tool-tab${section === k ? ' on' : ''}`} onClick={() => setSection(k)}><Icon name={i} size={20} />{t(l)}</button>
        ))}
      </div>
      {section === 'plan' && shop.owner && (
        <>
          <section id="plan" className="grid gap-3">{ios === null ? null : ios ? <p className="note"><Icon name="wallet" size={18} /><b>{shop.plan_name}</b></p> : native
            ? <p className="note"><Icon name="wallet" size={18} /><span><b>{shop.plan_name}</b><br />{MANAGE_ON_WEB}</span></p>
            : <Subscribe shopId={shop.id} onChange={reload} />}</section>
          {marketplace && ios === false && !simple && <ReferralPanel shopId={shop.id} />}
          {/* #368: the whole invite section sits last on the subscription page */}
          {marketplace && ios === false && <ReferralCard shopId={shop.id} slug={shop.slug} name={shop.name} />}
        </>
      )}
      {marketplace && section === 'offers' && shop.owner && !simple && (<><OffersPanel shopId={shop.id} /><LoyaltySetting shopId={shop.id} /></>)}
      {section === 'services' && shop.owner && simple && <ServicesManager key={`s${imported}`} shopId={shop.id} owner onChange={() => void reloadInfo()} />}
      {section === 'services' && shop.owner && simple && <SheetImport shopId={shop.id} kinds={['service']} onDone={() => { setImported((x) => x + 1); void reloadInfo(); }} />}
      {section === 'team' && shop.owner && <div id="setup-team"><TeamPanel key={`t${imported}`} shopId={shop.id} shopName={t(shop.name)} /></div>}
      {section === 'team' && shop.owner && <SheetImport shopId={shop.id} kinds={['worker']} onDone={() => setImported((x) => x + 1)} />}
      {section === 'me' && <div id="setup-profile" className="grid gap-3"><BarberProfileEditor shopId={shop.id} owner={shop.owner} /><ChangePassword /><LinkedAccounts /><LinkWays /><ExportMyData />{!shop.owner && <MyPay shopId={shop.id} />}</div>}
      {section === 'audit' && can(access, 'audit') && <AuditLog shopId={shop.id} />}
      {marketplace && section === 'reviews' && <ReviewsPanel shopId={shop.id} owner={shop.owner} />}
      {marketplace && section === 'qr' && <QrPanel slug={shop.slug} name={shop.name} />}
      {section === 'info' && (
        <>
          {shop.owner && <div className="grid gap-1"><b className="desk-h"><Icon name="user" size={20} />{t('صاحب المحل')}</b><BarberProfileEditor shopId={shop.id} owner /></div>}
          {shop.owner && identity && <ShopContact shop={shop.id} identity={identity} publicListing={marketplace} onSaved={() => { reloadIdentity(); reload(); }} />}
          {canAutoAccept && <AcceptSetting shop={shop} act={act} reload={reload} />}
          {shop.owner && <AutoCloseSetting shop={shop} act={act} />}
          {marketplace && simple && shop.owner && <LoyaltySetting shopId={shop.id} />}
          {!shop.owner && <HoursEditor shopId={shop.id} owner={false} />}
          {shop.owner && <LogoEditor shopId={shop.id} logo={logo} onChange={() => void reloadLogo()} />}
          <ShopEditor shopId={shop.id} info={info} owner={shop.owner} onSaved={() => { void reloadInfo(); reloadIdentity(); reload(); }}
            onAddService={() => setTab('services')} />
        </>
      )}
      <AccountSection>
        {marketplace && <AccountRow href={`/s/${shop.slug}?preview=1`} icon="external" label={t('شوف صفحة محلك زي الزبون')} />}
        <AccountRow icon="gear" label={t('إعدادات الحساب والمساعدة')} onClick={() => void setTab('more')} />
      </AccountSection>
    </div>
  );
}
