/**
 * Excel / CSV import for services, products, drinks and workers (R9.16), without a spreadsheet library:
 *  - CSV: comma, semicolon or tab; quoted cells; a UTF-8 BOM (Excel's «CSV UTF-8») is dropped.
 *  - .xlsx: the zip is read here and unpacked with the browser's DecompressionStream; the first sheet's
 *    cells (shared strings, inline strings, numbers) become rows. Old .xls is not supported.
 * The rows are only a preview: each one is saved through the same RPC as the screens, so every rule
 * (prices, plan limits, owner only) is still checked in the database.
 */

export type ImportKind = 'service' | 'product' | 'drink' | 'worker';
export type ImportRow = {
  line: number;                // the row in the file (1 = headers)
  name: string;
  price?: number;
  minutes?: number;
  cost?: number | null;
  category?: string;
  stock?: number;
  error?: string;              // why this row will be skipped
};

const MAX_ROWS = 200;
const MAX_BYTES = 2 * 1024 * 1024;

// ------------------------------------------------------------------ CSV
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const counts = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// ------------------------------------------------------------------ XLSX
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files of a zip, by name (only the ones `want` accepts are unpacked). */
async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, string>> {
  const b = new Uint8Array(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('الملف مش Excel (.xlsx) سليم.');
  const total = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  const out = new Map<string, string>();
  const dec = new TextDecoder('utf-8');
  for (let n = 0; n < total; n++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('الملف مش Excel (.xlsx) سليم.');
    const method = u16(b, p + 10), size = u32(b, p + 20), nameLen = u16(b, p + 28), extra = u16(b, p + 30), comment = u16(b, p + 32);
    const local = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (!want(name)) continue;
    const start = local + 30 + u16(b, local + 26) + u16(b, local + 28);
    const raw = b.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error('الملف ده مضغوط بطريقة مش مدعومة. احفظه تاني من Excel.');
    out.set(name, dec.decode(method === 0 ? raw : await inflateRaw(raw)));
  }
  return out;
}

const xmlText = (s: string) => s.replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');
const colIndex = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The first sheet of an .xlsx as rows of text. */
export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheetName = [...files.keys()].filter((n) => n.startsWith('xl/worksheets/'))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheetName) throw new Error('مفيش شيت في الملف.');
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlText(t[1])).join(''));
  const rows: string[][] = [];
  for (const r of (files.get(sheetName) ?? '').matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: string[] = [];
    for (const c of (r[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], body = c[2] ?? '';
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const value = type === 's' ? shared[Number(v)] ?? ''
        : type === 'inlineStr' ? xmlText(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '')
        : xmlText(v ?? '');
      const i = ref ? colIndex(ref) : row.length;
      while (row.length < i) row.push('');
      row[i] = value;
    }
    if (row.some((x) => x.trim() !== '')) rows.push(row);
  }
  return rows;
}

/** A picked file → rows of text (CSV or .xlsx). */
export async function readSheet(file: File): Promise<string[][]> {
  if (file.size > MAX_BYTES) throw new Error('الملف كبير. خليه أقل من 2 ميجا.');
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) return readXlsx(await file.arrayBuffer());
  if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') return parseCsv(await file.text());
  throw new Error('اختار ملف Excel (.xlsx) أو CSV.');
}

// ------------------------------------------------------------------ columns → rows
const HEADERS: Record<string, string[]> = {
  name: ['الاسم', 'اسم', 'الخدمة', 'اسم الخدمة', 'المنتج', 'اسم المنتج', 'المشروب', 'الحلاق', 'اسم الحلاق', 'العامل', 'name', 'service', 'product', 'item', 'worker', 'barber'],
  price: ['السعر', 'سعر', 'سعر البيع', 'price'],
  minutes: ['المدة', 'الوقت', 'الدقايق', 'الدقائق', 'مدة', 'minutes', 'duration', 'mins'],
  cost: ['التكلفة', 'تكلفة', 'سعر الشراء', 'cost'],
  category: ['القسم', 'النوع', 'الفئة', 'category'],
  stock: ['الكمية', 'المخزون', 'العدد', 'stock', 'qty', 'quantity'],
};
const norm = (s: string) => s.trim().toLowerCase().replace(/[ً-ْ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const ARABIC_DIGITS = /[٠-٩]/g;
const num = (s: string | undefined) => {
  const t = String(s ?? '').replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[,\s]|ج\.?م|جنيه|egp|دقيقه|دقيقة|min/gi, '');
  return t === '' ? undefined : Number(t);
};

function findColumns(header: string[], known: Record<string, string[]>) {
  const at: Partial<Record<string, number>> = {};
  header.forEach((h, i) => {
    for (const [k, names] of Object.entries(known)) if (at[k] === undefined && names.map(norm).includes(norm(h))) at[k] = i;
  });
  return at;
}

/** Columns found in the header row (or, with no known header, the usual order: name, price, minutes / cost). */
function columns(header: string[], kind: ImportKind) {
  const at: Partial<Record<keyof typeof HEADERS, number>> = findColumns(header, HEADERS);
  if (at.name !== undefined) return { at, skip: 1 };
  return { at: kind === 'service' ? { name: 0, price: 1, minutes: 2 } : kind === 'worker' ? { name: 0 } : { name: 0, price: 1, cost: 2, category: 3, stock: 4 }, skip: 0 };
}

const int = (v: number | undefined, lo: number, hi: number) => v !== undefined && Number.isInteger(v) && v >= lo && v <= hi;

/** Rows to show in the preview, each with its own error (if any). Duplicate names inside the file are flagged. */
export function toRows(table: string[][], kind: ImportKind): ImportRow[] {
  if (!table.length) return [];
  const { at, skip } = columns(table[0], kind);
  const seen = new Set<string>();
  const cell = (r: string[], k: keyof typeof HEADERS) => (at[k] === undefined ? undefined : String(r[at[k]!] ?? '').trim());
  return table.slice(skip, skip + MAX_ROWS).map((r, i) => {
    const row: ImportRow = { line: i + skip + 1, name: (cell(r, 'name') ?? '').slice(0, 60) };
    const bad = (e: string) => ({ ...row, error: e });
    if (row.name.length < 2) return bad('الاسم ناقص');
    const key = norm(row.name);
    if (seen.has(key)) return bad('الاسم متكرر في الملف');
    seen.add(key);
    if (kind === 'worker') return row;
    const price = num(cell(r, 'price'));
    if (!int(price, 0, 100_000)) return bad('السعر لازم يكون رقم صحيح');
    row.price = price;
    if (kind === 'service') {
      const m = num(cell(r, 'minutes'));
      if (m !== undefined && !int(m, 5, 240)) return bad('المدة من 5 لـ 240 دقيقة');
      row.minutes = m ?? 30;
      return row;
    }
    if (row.name.length > 40) return bad('الاسم أطول من 40 حرف');
    const cost = num(cell(r, 'cost'));
    if (cost !== undefined && !int(cost, 0, 100_000)) return bad('التكلفة لازم تكون رقم صحيح');
    row.cost = cost ?? null;
    row.category = (cell(r, 'category') ?? '').slice(0, 30);
    const stock = num(cell(r, 'stock'));
    if (stock !== undefined && !int(stock, 0, 100_000)) return bad('الكمية لازم تكون رقم صحيح');
    row.stock = stock ?? 0;
    return row;
  });
}

// ------------------------------------------------------------------ sales leads (admin)
export type LeadRow = { line: number; name: string; owner: string; phone: string; area: string };
const LEAD_HEADERS: Record<string, string[]> = {
  name: ['اسم المحل', 'المحل', 'اسم الصالون', 'الصالون', 'الاسم', 'shop', 'shop name', 'name'],
  phone: ['الموبايل', 'موبايل', 'رقم الموبايل', 'رقم التليفون', 'التليفون', 'تليفون', 'الرقم', 'phone', 'mobile'],
  owner: ['صاحب المحل', 'اسم صاحب المحل', 'المالك', 'الحلاق', 'اسم الحلاق', 'owner', 'barber'],
  area: ['المنطقة', 'منطقة', 'العنوان', 'المدينة', 'area', 'address', 'city'],
};
export const LEADS_TEMPLATE = '\uFEFFاسم المحل,الموبايل,صاحب المحل,المنطقة\n';

/** Rows of a leads file. The database decides which are good (admin_leads_import), so nothing is judged here. */
export function toLeads(table: string[][]): LeadRow[] {
  const at = findColumns(table[0] ?? [], LEAD_HEADERS);
  if (at.name === undefined || at.phone === undefined) throw new Error('أول سطر في الملف لازم يكون فيه «اسم المحل» و«الموبايل».');
  const cell = (r: string[], k: string) => (at[k] === undefined ? '' : String(r[at[k]!] ?? '').trim());
  return table.slice(1).map((r, i) => ({ line: i + 2, name: cell(r, 'name'), owner: cell(r, 'owner'), phone: cell(r, 'phone'), area: cell(r, 'area') }));
}

/** A starter file for each kind (CSV, opens in Excel; the BOM keeps Arabic readable). */
export function template(kind: ImportKind): string {
  const body = kind === 'service' ? 'الاسم,السعر,المدة\nقص شعر,80,30\nذقن,40,15'
    : kind === 'worker' ? 'الاسم\nأحمد\nمحمود'
    : kind === 'product' ? 'الاسم,السعر,التكلفة,القسم,الكمية\nجل شعر,60,40,شعر,10'
    : 'الاسم,السعر,التكلفة,القسم,الكمية\nشاي,10,3,سخن,0';
  return '﻿' + body + '\n';
}
