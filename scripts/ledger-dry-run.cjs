/**
 * Admin OS 4.0 A4-04: read-only dry run of the platform ledger backfill (docs/ADMIN_LEDGER_DESIGN.md).
 * Builds, in memory, the journal entries the backfill would post from paid invoices, plan refunds and
 * platform expenses, checks that every entry balances, finds rows the backfill must not post or must
 * hold for review, and compares the totals with the admin_books formula.
 * Prints counts and sums only: no names, phones, account numbers or references.
 * Never writes: the session is READ ONLY. Usage: node scripts/ledger-dry-run.cjs [--staging]
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

function loadEnv() {
  const file = path.join(__dirname, '..', '.env.local');
  const env = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return env;
}

// money in piasters (integer), never float math on pounds
const piasters = (egp) => Math.round(Number(egp) * 100);
const TREASURY = { vodafone_cash: 'vodafone_cash', instapay: 'instapay', bank: 'bank', cash: 'cash', paymob: 'paymob_clearing' };

/** Pure: rows → proposed journal entries + findings. Exported for the unit test. */
function plan({ invoices, refunds, expenses }) {
  const entries = [];
  const findings = { free_or_coupon_paid: 0, paid_without_settled_at: 0, refund_over_invoice: 0, refund_of_unpaid: 0,
    expense_without_treasury: 0, voided_expenses_skipped: 0, unknown_provider: 0, duplicate_source: 0 };
  const seen = new Set();
  const post = (source, day, kind, lines) => {
    if (seen.has(source)) { findings.duplicate_source++; return; }
    seen.add(source);
    entries.push({ source, day, kind, lines });
  };
  const paidById = new Map();
  for (const i of invoices) {
    if (i.status !== 'paid') continue;
    paidById.set(i.id, i);
    if (!i.settled_at) findings.paid_without_settled_at++;
    const amount = piasters(i.egp);
    if (amount <= 0 || i.provider === 'coupon') { findings.free_or_coupon_paid++; continue; }   // free: no revenue
    const treasury = TREASURY[i.provider];
    if (!treasury) { findings.unknown_provider++; continue; }
    post(`invoice:${i.id}`, i.day, 'revenue', [
      { account: `treasury:${treasury}`, amount },
      { account: `revenue:${i.kind === 'quota_addon' ? 'quota_addon' : i.kind === 'branches' ? 'branches' : 'subscriptions'}`, amount: -amount },
    ]);
  }
  const refundedBy = new Map();
  for (const r of refunds) {
    const inv = paidById.get(r.invoice_id);
    if (!inv) { findings.refund_of_unpaid++; continue; }
    const amount = piasters(r.egp);
    const total = (refundedBy.get(r.invoice_id) ?? 0) + amount;
    refundedBy.set(r.invoice_id, total);
    if (total > piasters(inv.egp)) findings.refund_over_invoice++;
    post(`refund:${r.id}`, r.day, 'refund', [
      { account: 'contra_revenue:refunds', amount },
      { account: `treasury:${TREASURY[r.method] ?? 'unassigned'}`, amount: -amount },
    ]);
  }
  for (const e of expenses) {
    if (e.voided_at) { findings.voided_expenses_skipped++; continue; }
    findings.expense_without_treasury++;   // old expenses never recorded which treasury paid them
    const amount = piasters(e.amount);
    post(`expense:${e.id}`, e.day, 'expense', [
      { account: `expense:${e.category}`, amount },
      { account: 'treasury:unassigned', amount: -amount },
    ]);
  }
  const unbalanced = entries.filter((x) => x.lines.reduce((s, l) => s + l.amount, 0) !== 0).length;
  const balances = {};
  for (const x of entries) for (const l of x.lines) balances[l.account] = (balances[l.account] ?? 0) + l.amount;
  return { entries, findings, unbalanced, balances };
}

async function main() {
  const env = loadEnv();
  const staging = process.argv.includes('--staging');
  const url = staging ? env.STAGING_DATABASE_URL : env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL;
  if (!url) throw new Error(`${staging ? 'STAGING_DATABASE_URL' : 'POSTGRES_URL_NON_POOLING'} is missing in .env.local`);
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  try {
    await c.query('begin transaction read only');
    const q = async (sql) => (await c.query(sql)).rows;
    const invoices = await q(`select id, status, provider, kind, egp, settled_at,
        (coalesce(settled_at, created_at) at time zone 'Africa/Cairo')::date::text as day from invoices`);
    const refunds = await q(`select id, invoice_id, egp, method, (created_at at time zone 'Africa/Cairo')::date::text as day from plan_refunds`);
    const expenses = await q(`select id, category, amount, voided_at, day::text as day from platform_expenses`);
    // the admin_books formula over all time, to reconcile against
    const [books] = await q(`select
        (select coalesce(sum(egp), 0) from invoices where status = 'paid') as revenue,
        (select coalesce(sum(egp), 0) from plan_refunds) as refunds,
        (select coalesce(sum(amount), 0) from platform_expenses where voided_at is null) as expenses`);
    await c.query('rollback');

    const p = plan({ invoices, refunds, expenses });
    const sum = (prefix) => Object.entries(p.balances).filter(([k]) => k.startsWith(prefix)).reduce((s, [, v]) => s + v, 0);
    const ledger = { revenue: -sum('revenue:'), refunds: sum('contra_revenue:'), expenses: sum('expense:') };
    const match = {
      revenue: ledger.revenue === piasters(books.revenue),
      refunds: ledger.refunds === piasters(books.refunds),
      expenses: ledger.expenses === piasters(books.expenses),
    };
    const byKind = p.entries.reduce((m, x) => ({ ...m, [x.kind]: (m[x.kind] ?? 0) + 1 }), {});
    console.log(JSON.stringify({
      target: staging ? 'staging' : 'production', read_only: true,
      source_rows: { invoices: invoices.length, paid: invoices.filter((i) => i.status === 'paid').length, refunds: refunds.length, expenses: expenses.length },
      proposed_entries: byKind, unbalanced_entries: p.unbalanced, findings: p.findings,
      balances_egp: Object.fromEntries(Object.entries(p.balances).map(([k, v]) => [k, v / 100])),
      reconcile_egp: { ledger: { revenue: ledger.revenue / 100, refunds: ledger.refunds / 100, expenses: ledger.expenses / 100 },
        admin_books_all_time: { revenue: Number(books.revenue), refunds: Number(books.refunds), expenses: Number(books.expenses) }, match },
    }, null, 2));
  } finally { await c.end(); }
}

if (require.main === module) main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
module.exports = { plan, piasters };
