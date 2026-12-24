#!/usr/bin/env node
/**
 * Prints the PDF guides from content.cjs and the photos of shots.cjs:
 *   node scripts/guide/build.cjs <photos-dir> <user|admin> <out-dir>
 */
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { chromium } = require('@playwright/test');
const content = require('./content.cjs');

const [photos, which, out] = process.argv.slice(2);
const doc = content[which];
if (!photos || !doc || !out) { console.error('usage: node scripts/guide/build.cjs <photos-dir> <user|admin> <out-dir>'); process.exit(1); }

const root = path.join(__dirname, '..', '..');
const ar = (n) => Number(n).toLocaleString('ar-EG');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/(ehlaqly\.com(?:\/[a-z]+)?|MEDIA ZONE|Google Play|InstaPay|Ctrl\+K)/g, '<bdi dir="ltr">$1</bdi>');
const wide = (n) => /^(pc|admin)-/.test(n);

async function photo(name) {
  const file = path.join(photos, `${name}.png`);
  const jpg = await sharp(file).resize({ width: wide(name) ? 1500 : 640 }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return `<div class="${wide(name) ? 'pc' : 'phone'}"><img src="data:image/jpeg;base64,${jpg.toString('base64')}" alt=""></div>`;
}

const table = (rows) => `<table><tr>${rows[0].map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;

async function page(p, part, no) {
  const shots = await Promise.all(p.shots.map(async (n) => [n, await photo(n)]));
  const phones = shots.filter(([n]) => !wide(n)).map(([, h]) => h);
  const pcs = shots.filter(([n]) => wide(n)).map(([, h]) => h);
  const steps = p.steps ? `<ol>${p.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '';
  const points = p.points ? `<div class="points">${p.points.map(([a, b]) => `<div><b>${esc(a)}</b><span>${esc(b)}</span></div>`).join('')}</div>` : '';
  const boxes = (p.tip ? `<p class="box tip"><b>نصيحة</b>${esc(p.tip)}</p>` : '') + (p.warn ? `<p class="box warn"><b>خد بالك</b>${esc(p.warn)}</p>` : '');
  // one phone stands beside the text; more make a row above it
  const side = phones.length === 1;
  const text = `${steps}${p.table ? table(p.table) : ''}`;
  return `<section class="page"><header><span>${esc(part)}</span><span>${esc(doc.title)}</span></header>
    <h2>${esc(p.title)}</h2><p class="lead">${esc(p.lead)}</p>
    ${p.plan || p.isNew ? `<p class="tags">${p.isNew ? `<span class="new">جديد: ${esc(p.isNew)}</span>` : ''}${p.plan ? `<span>${esc(p.plan)}</span>` : ''}</p>` : ''}
    ${pcs.length ? `<div class="pcs n${pcs.length}">${pcs.join('')}</div>` : ''}
    ${side ? `<div class="split"><div class="text">${text}${points}</div><div class="phones">${phones.join('')}</div></div>`
    : `${phones.length ? `<div class="phones row n${phones.length}">${phones.join('')}</div>` : ''}${text}${points}`}
    <div class="boxes">${boxes}</div><footer>${ar(no)}</footer></section>`;
}

(async () => {
  const font = fs.readFileSync(path.join(root, 'src/fonts/Montserrat-Arabic-Bold.woff2')).toString('base64');
  const logo = (await sharp(path.join(root, 'public/brand/logo.png')).resize(500).png().toBuffer()).toString('base64');
  const logoImg = `<img class="logo" src="data:image/png;base64,${logo}" alt="">`;
  const today = new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'long' }).format(new Date());

  let no = 2; const toc = []; const pages = [];
  for (const part of doc.parts) {
    toc.push(`<li class="part"><b>${esc(part.name)}</b><span>${esc(part.note)}</span></li>`);
    for (const p of part.pages) { no += 1; toc.push(`<li><a href="#p${no}"><span>${esc(p.title)}</span><i></i><span>${ar(no)}</span></a></li>`); pages.push(`<a id="p${no}"></a>${await page(p, part.name, no)}`); }
  }
  const cover = `<section class="page cover">${logoImg}<h1>${esc(doc.title)}</h1><p>${esc(doc.sub)}</p>
    <div class="phones ${wide(doc.cover[0]) ? 'wide' : ''}">${(await Promise.all(doc.cover.map(photo))).join('')}</div><footer>${esc(today)} · <bdi dir="ltr">ehlaqly.com</bdi></footer></section>`;
  const contents = `<section class="page"><header><span>المحتويات</span><span>${esc(doc.title)}</span></header><h2>المحتويات</h2>
    <ul class="toc">${toc.join('')}</ul><div class="boxes"><p class="box tip"><b>عن الصور</b>الصور من التطبيق نفسه، والأسماء والأرقام اللي فيها بيانات تجربة مش ناس حقيقيين. الشكل عندك ممكن يختلف حسب باقتك وآخر تحديث.</p></div><footer>${ar(2)}</footer></section>`;
  const end = which === 'user' ? `<section class="page cover end">${logoImg}<h1>محتاج مساعدة؟</h1><p>كلّمنا، وقولنا رقم الحجز أو كود المحل عشان نوصلك أسرع.</p>
    <div class="contact"><a href="https://wa.me/201141036287"><b>واتساب</b><bdi dir="ltr">+20 114 103 6287</bdi></a><a href="mailto:ehlaqly.eg@gmail.com"><b>الإيميل</b><bdi dir="ltr">ehlaqly.eg@gmail.com</bdi></a>
    <a href="https://ehlaqly.com"><b>الموقع</b><bdi dir="ltr">ehlaqly.com</bdi></a><a href="https://play.google.com/store/apps/details?id=com.ehlaqly.app"><b>التطبيق</b><bdi>احلقلي على Google Play</bdi></a></div>
    <p class="safe">فريق احلقلي عمره ما هيطلب منك كلمة السر أو كود التأكيد.</p></section>` : '';

  const css = `@font-face{font-family:M;src:url(data:font/woff2;base64,${font})}
  @page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}
  body{font:700 10.4pt/1.6 M;color:#1D1B18;-webkit-print-color-adjust:exact}a{color:inherit;text-decoration:none}
  .page{width:210mm;height:297mm;padding:13mm 15mm 16mm;position:relative;background:#F5F1EA;break-after:page;overflow:hidden;display:flex;flex-direction:column;gap:4.5mm}
  .page:last-child{break-after:auto}
  header{display:flex;justify-content:space-between;color:#6E675D;font-size:8.5pt;border-bottom:.3mm solid #D9D1C3;padding-bottom:2.5mm}
  h2{font-size:23pt;line-height:1.35;color:#0B2A5B}.lead{color:#4C463E;font-size:11.5pt;margin-top:-2.5mm;max-width:165mm}
  .tags{display:flex;flex-wrap:wrap;gap:2mm;font-size:8.8pt}.tags span{border:.3mm solid #B9C7E0;color:#0B2A5B;border-radius:9mm;padding:.6mm 3.5mm}.tags .new{background:#C8261B;border-color:#C8261B;color:#fff}
  .split{display:flex;gap:8mm;align-items:flex-start}.text{flex:1;display:grid;gap:5mm}.phones{display:flex;gap:4mm;flex:none}
  .page{--k:1}.phone{width:calc(52mm*var(--k));border:1.3mm solid #0B2A5B;border-radius:7mm;overflow:hidden;background:#fff}.phone img,.pc img{display:block;width:100%}
  .row{justify-content:center;gap:9mm}.row.n3{gap:5mm}.row.n3 .phone{width:min(56mm,calc(44mm*var(--k)))}.pc{border:1.1mm solid #0B2A5B;border-radius:3mm;overflow:hidden;background:#fff}
  .pcs{display:flex;justify-content:center}.pcs.n1 .pc{width:min(180mm,calc(122mm*var(--k)))}.pcs.n2{flex-direction:column;align-items:center;gap:4mm}.pcs.n2 .pc{width:calc(98mm*var(--k))}
  ol,.points,.box,table,.toc{zoom:calc(1 + (var(--k) - 1)*.6)}
  ol{list-style:none;counter-reset:s;display:grid;gap:3mm}ol li{counter-increment:s;position:relative;padding-right:10mm}
  ol li:before{content:counter(s,arabic-indic);position:absolute;right:0;top:.2mm;width:6.8mm;height:6.8mm;border-radius:50%;background:#0B5BD3;color:#fff;text-align:center;line-height:6.8mm;font-size:9.5pt}
  .points{display:grid;grid-template-columns:1fr 1fr;gap:3mm 7mm}.text .points,.one{grid-template-columns:1fr}
  .points div{border-top:.35mm solid #C9BFAE;padding-top:1.8mm}.points b{display:block;color:#0B2A5B;font-size:11pt}.points span{color:#4C463E;font-size:9.8pt}
  .box{border-radius:3mm;padding:3mm 4.5mm;font-size:10pt}.box b{display:block}.tip{background:#E1EAF9;color:#0B2A5B}.warn{background:#F9DFDB;color:#7E150D}.boxes{display:grid;gap:3mm}
  table{width:100%;border-collapse:collapse;font-size:9.8pt;background:#fff;border-radius:3mm;overflow:hidden}th{background:#0B2A5B;color:#fff}th,td{text-align:right;padding:2.4mm 3mm;border-bottom:.25mm solid #E2DCD1}
  .page>footer{position:absolute;bottom:7mm;right:0;left:0;text-align:center;color:#6E675D;font-size:9pt}
  .toc{list-style:none;columns:2;column-gap:12mm;font-size:10.4pt}.toc li{break-inside:avoid;padding:1mm 0}.toc .part{padding-top:4mm;break-after:avoid}.toc .part:first-child{padding-top:0}.toc .part b{display:block;color:#0B5BD3;font-size:14pt}.toc .part span{color:#6E675D;font-size:9pt}
  .toc a{display:flex;gap:2mm;align-items:baseline}.toc i{flex:1;border-bottom:.3mm dotted #A89E8E}
  .cover{background:#0B2A5B;color:#fff;align-items:center;text-align:center;padding-top:22mm}.cover .logo{width:36mm}.cover h1{font-size:36pt;line-height:1.3}.cover>p{font-size:13.5pt;color:#D5E0F3;max-width:140mm}
  .cover .phones{margin-top:9mm;align-items:flex-start}.cover .phone{width:55mm;border-color:#fff}.cover .phone:nth-child(2){margin-top:12mm}.cover .phones.wide .pc{width:170mm;border-color:#fff}.cover>footer{color:#fff!important;background:#0B2A5B;bottom:0!important;padding:4mm 0 7mm}
  .end{justify-content:center;padding-top:13mm}.contact{display:grid;grid-template-columns:1fr 1fr;gap:5mm;width:150mm;margin-top:6mm}.contact a{border:.4mm solid #6E8CC0;border-radius:4mm;padding:5mm}.contact b{display:block;color:#B9CCEE;font-size:10pt}.contact bdi{font-size:12pt}.end .safe{font-size:10.5pt;margin-top:6mm}`;

  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>${css}</style></head><body>${cover}${contents}${pages.join('')}${end}</body></html>`;
  const browser = await chromium.launch();
  const tab = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  await tab.setContent(html); await tab.evaluate(() => document.fonts.ready);
  // the largest photos and words that still fit, page by page
  await tab.evaluate(() => {
    for (const p of document.querySelectorAll('.page:not(.cover)')) {
      const last = p.querySelector('.boxes');
      for (let k = 1.5; k >= 0.8; k -= 0.02) { p.style.setProperty('--k', k); if (last.getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom - 52) break; }
    }
  });
  // a page that holds more than it can show is a mistake, not something to cut quietly
  const over = await tab.evaluate(() => [...document.querySelectorAll('.page:not(.cover)')].flatMap((p) => {
    const limit = p.getBoundingClientRect().bottom - 48;
    const low = Math.max(...[...p.children].filter((c) => c.tagName !== 'FOOTER').map((c) => c.getBoundingClientRect().bottom));
    return low > limit ? [`${p.querySelector('h2').textContent}: ${Math.round(low - limit)}px too long`] : [];
  }));
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, doc.file);
  await tab.pdf({ path: file, preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
  await browser.close();
  console.log(file, `${Math.round(fs.statSync(file).size / 1024)} KB`);
  if (over.length) { console.error(over.join('\n')); process.exit(1); }
})();
