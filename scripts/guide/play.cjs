#!/usr/bin/env node
/**
 * Makes the pictures that must follow the logo and the app's look: the Google Play listing (docs/play), the square app
 * icons (public/icons, then android-app/make-icons.ps1) and the shop pictures of the home page (public/images/hero).
 *   node scripts/guide/play.cjs <photos-dir>
 */
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { chromium } = require('@playwright/test');

const photos = process.argv[2];
if (!photos) { console.error('usage: node scripts/guide/play.cjs <photos-dir>'); process.exit(1); }
const root = path.join(__dirname, '..', '..');
const at = (...p) => path.join(root, ...p);
const BLUE = [2, 63, 204];   // the logo's blue

const SCREENS = [
  ['home', 'أقرب حلاق ليك', 'بالسعر والمسافة والتقييم'],
  ['book-1', 'احجز في ٣ خطوات', 'لنفسك أو لحد ٥ أفراد'],
  ['ticket', 'تابع حجزك لحظة بلحظة', 'وإشعار لما دورك يقرّب'],
  ['ticket-chat', 'اتكلم مع الحلاق', 'رسايل وصور جوه الحجز'],
  ['desk-requests', 'صاحب محل؟', 'الطلبات بتيجي على موبايلك'],
  ['desk-queue', 'الدور والكراسي', 'مين بيحلق ومين عليه الدور'],
  ['desk-dash', 'يومك في شاشة واحدة', 'المبيعات والحجوزات والدور'],
  ['shop-qr', 'QR على باب المحل', 'الزبون يصوّره ويحجز'],
];

/** The logo's drawing without its round shaded disc, so it can sit on a flat square. */
async function mark() {
  const { data, info } = await sharp(at('public/brand/logo.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const c = info.width / 2;
  for (let y = 0; y < info.height; y += 1) for (let x = 0; x < info.width; x += 1) {
    const i = (y * info.width + x) * 4;
    if (x >= 592 && x <= 661 && y >= 743 && y <= 845) continue;   // the barber pole keeps its own dark stripes
    const inside = Math.hypot(x - c, y - c) < c - 30;
    const a = inside ? Math.max(0, Math.min(1, (data[i] - 8) / 245)) : 0;
    if (a > 0) for (const k of [0, 1, 2]) data[i + k] = Math.max(0, Math.min(255, Math.round((data[i + k] - (1 - a) * BLUE[k]) / a)));
    data[i + 3] = Math.round(a * 255);
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

(async () => {
  const art = await mark();
  const square = async (size, scale) => sharp({ create: { width: size, height: size, channels: 3, background: { r: BLUE[0], g: BLUE[1], b: BLUE[2] } } })
    .composite([{ input: await sharp(art).resize(Math.round(size * scale)).toBuffer(), gravity: 'centre' }]).png({ palette: true, colours: 256 });
  fs.mkdirSync(at('docs/play/screens'), { recursive: true });
  await (await square(512, 0.98)).toFile(at('docs/play/icon-512.png'));
  // maskable: the drawing stays inside the middle 80% that every launcher shows
  for (const s of [192, 512]) await (await square(s, 0.8)).toFile(at(`public/icons/maskable-${s}.png`));
  await (await square(180, 0.92)).toFile(at('public/icons/apple-touch-icon.png'));
  await (await square(1024, 0.92)).png({ palette: false }).toFile(at('ios-app/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'));

  // the home page shows the shop's pages beside the words: same shapes as before
  for (const [name, shot, h] of [['barber-dashboard', 'pc-dash', 463], ['barber-bookings', 'pc-requests', 484], ['barber-queue', 'pc-queue', 421]]) {
    const width = Math.round((1700 * 640) / h);   // the whole height of the 2720×1700 photo, without its empty right edge
    await sharp(path.join(photos, `${shot}.png`)).extract({ left: Math.max(0, 2470 - width), top: 0, width, height: 1700 }).resize(960).webp({ quality: 80 }).toFile(at(`public/images/hero/${name}.webp`));
  }

  const font = fs.readFileSync(at('src/fonts/Montserrat-Arabic-Bold.woff2')).toString('base64');
  const img = async (n) => `data:image/png;base64,${(await sharp(path.join(photos, `${n}.png`)).resize(900).png().toBuffer()).toString('base64')}`;
  const logo = `data:image/png;base64,${art.toString('base64')}`;
  const css = `@font-face{font-family:M;src:url(data:font/woff2;base64,${font})}*{margin:0;box-sizing:border-box}body{font:700 16px M;color:#fff;direction:rtl;background:#023FCC;overflow:hidden;position:relative}
    .p{border:14px solid #061F63;border-radius:74px;overflow:hidden;background:#fff}.p img{display:block;width:100%}`;
  const browser = await chromium.launch();
  const shoot = async (width, height, body, file) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<html lang="ar"><style>${css}body{width:${width}px;height:${height}px}</style><body>${body}</body></html>`);
    await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
    await sharp(await page.screenshot()).removeAlpha().png({ palette: true, colours: 256, dither: 0.6 }).toFile(at('docs/play', file));
    await page.close();
  };
  await Promise.all(SCREENS.map(async ([shot, title, sub], i) => shoot(1080, 1920, `<div style="text-align:center;padding-top:84px"><h1 style="font-size:84px;line-height:1.35">${title}</h1><p style="font-size:44px;color:#D5E0FF;margin-top:6px">${sub}</p></div>
    <div class="p" style="width:770px;margin:56px auto 0"><img src="${await img(shot)}"></div>`, `screens/${i + 1}-${shot}.png`)));
  await shoot(1024, 500, `<div style="position:absolute;right:56px;top:80px;width:500px"><img src="${logo}" style="width:150px;margin:0 -22px -4px 0;display:block"><h1 style="font-size:76px;line-height:1.2">احلقلي</h1><p style="font-size:33px;line-height:1.5;margin-top:26px;color:#D5E0FF">احجز دورك عند الحلاق<br>من غير ما تستنى</p></div>
    <div class="p" style="position:absolute;left:300px;top:70px;width:250px;border-width:7px;border-radius:32px"><img src="${await img('home')}"></div>
    <div class="p" style="position:absolute;left:56px;top:130px;width:250px;border-width:7px;border-radius:32px"><img src="${await img('ticket')}"></div>`, 'feature-graphic-1024x500.png');
  await browser.close();
})();
