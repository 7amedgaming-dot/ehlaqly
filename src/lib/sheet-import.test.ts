import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { LEADS_TEMPLATE, parseCsv, readXlsx, template, toLeads, toRows } from './sheet-import';

/** A tiny .xlsx: a zip with sharedStrings + sheet1 (deflated, like Excel writes it). */
function xlsx(files: Record<string, string>): ArrayBuffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text, 'utf8')), n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    parts.push(local, n, data); central.push(c, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const all = Buffer.concat([...parts, cd, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer;
}

describe('sales leads file (V4 7.2)', () => {
  it('finds the columns in any order and keeps the phone as written', () => {
    expect(toLeads([['المنطقة', 'رقم الموبايل', 'اسم المحل', 'الحلاق'], ['الهرم', '1012345678', 'صالون أ', 'محمد'], ['', '٠١٠١٢٣٤٥٦٧٨', 'صالون ب']])).toEqual([
      { line: 2, name: 'صالون أ', owner: 'محمد', phone: '1012345678', area: 'الهرم' },
      { line: 3, name: 'صالون ب', owner: '', phone: '٠١٠١٢٣٤٥٦٧٨', area: '' }]);
  });
  it('refuses a file with no shop or phone column; the starter file has them', () => {
    expect(() => toLeads([['صالون أ', '01012345678']])).toThrow(/أول سطر/);
    expect(() => toLeads([])).toThrow(/أول سطر/);
    expect(toLeads(parseCsv(LEADS_TEMPLATE))).toEqual([]);
  });
});

describe('sheet import (R9.16)', () => {
  it('reads CSV with a BOM, quotes and semicolons', () => {
    expect(parseCsv('\uFEFFالاسم,السعر\r\n"قص, وتسريح",80\r\n\r\n')).toEqual([['الاسم', 'السعر'], ['قص, وتسريح', '80']]);
    expect(parseCsv('name;price\nشاي;10')).toEqual([['name', 'price'], ['شاي', '10']]);
  });

  it('reads the first sheet of an .xlsx (shared strings, numbers, gaps)', async () => {
    const buf = xlsx({
      'xl/sharedStrings.xml': '<sst><si><t>الاسم</t></si><si><t>السعر</t></si><si><r><t>قص </t></r><r><t>شعر</t></r></si><si><t>R&amp;B</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
        + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>80</v></c></row>'
        + '<row r="3"><c r="A3" t="inlineStr"><is><t>ذقن</t></is></c><c r="C3"><v>9</v></c></row>'
        + '<row r="4"><c r="A4" t="s"><v>3</v></c></row></sheetData></worksheet>',
    });
    expect(await readXlsx(buf)).toEqual([['الاسم', 'السعر'], ['قص شعر', '80'], ['ذقن', '', '9'], ['R&B']]);
  });

  it('maps Arabic or English headers, checks each row and flags repeats', () => {
    const rows = toRows([['السعر', 'الاسم', 'المدة'], ['٨٠', 'قص شعر', '30'], ['abc', 'ذقن', ''], ['40', 'قص شعر', ''], ['', 'x', ''], ['50', 'حمام كريم', '999']], 'service');
    expect(rows[0]).toEqual({ line: 2, name: 'قص شعر', price: 80, minutes: 30 });
    expect(rows[1].error).toMatch(/السعر/);
    expect(rows[2].error).toMatch(/متكرر/);
    expect(rows[3].error).toMatch(/الاسم/);
    expect(rows[4].error).toMatch(/المدة/);
    expect(toRows([['name', 'price', 'cost', 'stock'], ['Gel', '60 EGP', '40', '10']], 'product')[0])
      .toEqual({ line: 2, name: 'Gel', price: 60, cost: 40, category: '', stock: 10 });
  });

  it('without a header row it assumes the usual column order', () => {
    expect(toRows([['أحمد'], ['محمود']], 'worker')).toEqual([{ line: 1, name: 'أحمد' }, { line: 2, name: 'محمود' }]);
    expect(toRows([['قص', '80']], 'service')[0]).toMatchObject({ name: 'قص', price: 80, minutes: 30 });
  });

  it('the starter files parse back with no errors', () => {
    for (const k of ['service', 'product', 'drink', 'worker'] as const) {
      const rows = toRows(parseCsv(template(k)), k);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((r) => r.error)).toEqual([]);
    }
  });
});
