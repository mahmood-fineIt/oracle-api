// Mock SAP S/4HANA (SAP Integration Suite) for HiveIQ's SAP integration.
// Mounted by server.js under the same host as the Oracle mock; or standalone: `node sap.js` (port 5070).
// Implements the four endpoints of the "HiveIQ – SAP S/4HANA Interface Specification":
// POST + JSON, Basic auth, entities / accounts / trial-balance / dimensions.
import express from 'express';
import { pathToFileURL } from 'url';

const PORT = process.env.SAP_PORT || 5070;
export const SAP_USER = process.env.MOCK_SAP_USER || 'sb-hiveiq-test';
export const SAP_PASSWORD = process.env.MOCK_SAP_PASSWORD || 'Welcome1';

// ── Master data ───────────────────────────────────────────────

const ENTITIES = [
  { entity_code: '1000', entity_name: 'SAP Test Trading KSA', currency: 'SAR', country: 'SA', fiscal_year_variant: 'K4' },
  { entity_code: '2000', entity_name: 'SAP Test Trading UAE', currency: 'AED', country: 'AE', fiscal_year_variant: 'K4' },
];

// FUNC values match the HiveIQ "Function" dimension codes, so the mapping screen can suggest them.
const ACCOUNTS = [
  { gl_account: '100100', gl_account_name: 'Cash at bank', account_type: 'BS', account_group: 'CASH', account_group_name: 'Cash' },
  { gl_account: '110100', gl_account_name: 'Trade receivables', account_type: 'BS', account_group: 'AR', account_group_name: 'Receivables' },
  { gl_account: '120100', gl_account_name: 'Inventory', account_type: 'BS', account_group: 'INV', account_group_name: 'Inventory' },
  { gl_account: '150100', gl_account_name: 'Property, plant and equipment', account_type: 'BS', account_group: 'FA', account_group_name: 'Fixed assets' },
  { gl_account: '200100', gl_account_name: 'Trade payables', account_type: 'BS', account_group: 'AP', account_group_name: 'Payables' },
  { gl_account: '210100', gl_account_name: 'VAT payable', account_type: 'BS', account_group: 'TAX', account_group_name: 'Taxes' },
  { gl_account: '300100', gl_account_name: 'Share capital', account_type: 'BS', account_group: 'EQ', account_group_name: 'Equity' },
  { gl_account: '310100', gl_account_name: 'Retained earnings', account_type: 'BS', account_group: 'EQ', account_group_name: 'Equity' },
  { gl_account: '400100', gl_account_name: 'Sales - Local', account_type: 'PL', account_group: 'REV', account_group_name: 'Revenue', dimensions: { FUNC: 'FREV' } },
  { gl_account: '400200', gl_account_name: 'Sales - Export', account_type: 'PL', account_group: 'REV', account_group_name: 'Revenue', dimensions: { FUNC: 'FREV' } },
  { gl_account: '500100', gl_account_name: 'Cost of goods sold', account_type: 'PL', account_group: 'COS', account_group_name: 'Cost of sales', dimensions: { FUNC: 'FCOS' } },
  { gl_account: '600100', gl_account_name: 'Salaries and wages', account_type: 'PL', account_group: 'OPEX', account_group_name: 'Operating expenses', dimensions: { FUNC: 'FADMIN' } },
  { gl_account: '600200', gl_account_name: 'Rent expense', account_type: 'PL', account_group: 'OPEX', account_group_name: 'Operating expenses', dimensions: { FUNC: 'FADMIN' } },
  { gl_account: '610100', gl_account_name: 'Marketing and advertising', account_type: 'PL', account_group: 'OPEX', account_group_name: 'Operating expenses', dimensions: { FUNC: 'FSDIST' } },
  { gl_account: '620100', gl_account_name: 'Depreciation', account_type: 'PL', account_group: 'OPEX', account_group_name: 'Operating expenses', dimensions: { FUNC: 'FADMIN' } },
  { gl_account: '699900', gl_account_name: 'Old suspense (blocked)', account_type: 'PL', account_group: 'OPEX', account_group_name: 'Operating expenses', blocked: true },
];

// DEPT and SVCLINE codes match the HiveIQ Department / Service Line members; PRCTR is
// a hierarchy HiveIQ does not have, so it shows up as unmapped until someone maps it.
const DIMENSIONS = [
  {
    dimension_code: 'PRCTR', dimension_name: 'Profit Center', levels: ['POSTING'],
    values: [
      { value_code: '01', value_name: 'Central Region', parent_code: null },
      { value_code: '02', value_name: 'Western Region', parent_code: null },
      { value_code: '3005', value_name: 'Hail', parent_code: '01' },
      { value_code: '3006', value_name: 'Riyadh', parent_code: '01' },
      { value_code: '4001', value_name: 'Jeddah', parent_code: '02' },
      { value_code: '4099', value_name: 'Closed depot', parent_code: '02', blocked: true },
    ],
  },
  {
    dimension_code: 'DEPT', dimension_name: 'Department', levels: ['POSTING'],
    values: [
      { value_code: '1010', value_name: 'Executive & Admin', parent_code: null },
      { value_code: '2010', value_name: 'Client Delivery - Consulting', parent_code: null },
      { value_code: '3010', value_name: 'Sales & Marketing', parent_code: null },
      { value_code: '4010', value_name: 'Finance & Accounting', parent_code: null },
    ],
  },
  {
    dimension_code: 'SVCLINE', dimension_name: 'Service Line', levels: ['POSTING'],
    values: [
      { value_code: '00', value_name: 'Corporate / Shared', parent_code: null },
      { value_code: '10', value_name: 'Enterprise Consulting', parent_code: null },
      { value_code: '20', value_name: 'Managed Services', parent_code: null },
    ],
  },
  {
    dimension_code: 'FUNC', dimension_name: 'Functional Area', levels: ['ACCOUNT'],
    values: [
      { value_code: 'FREV', value_name: 'Revenue', parent_code: null },
      { value_code: 'FCOS', value_name: 'Cost of sales', parent_code: null },
      { value_code: 'FADMIN', value_name: 'Administration expenses', parent_code: null },
      { value_code: 'FSDIST', value_name: 'Selling & Distribution Expenses', parent_code: null },
    ],
  },
];

// ── Postings: balanced monthly journals for Jan 2025 – Dec 2026 ───

const PERIODS = ['2025', '2026'].flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`));

/** Deterministic pseudo-random so balances are the same on every start. */
function rng(seed) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}
const r2 = (n) => Math.round(n * 100) / 100;

/** Monthly movements per entity: Map(period → [{ acct, dims, amt }]), each journal sums to zero. */
function buildMovements(entityCode, scale) {
  const rand = rng(Number(entityCode));
  const out = new Map();
  for (const p of PERIODS) {
    const lines = [];
    const post = (acct, dims, amt) => lines.push({ acct, dims, amt: r2(amt) });
    if (p === PERIODS[0]) { post('100100', {}, 5000000 * scale); post('300100', {}, -5000000 * scale); post('150100', {}, 1200000 * scale); post('100100', {}, -1200000 * scale); }
    const sites = entityCode === '1000' ? ['3005', '3006', '4001'] : ['3006'];
    for (const pc of sites) {
      for (const [svc, share] of [['10', 0.6], ['20', 0.4]]) {
        const sales = r2((180000 + rand() * 90000) * share * scale);
        post('400100', { PRCTR: pc, DEPT: '3010', SVCLINE: svc }, -sales);
        post('110100', {}, r2(sales * 1.15));
        post('210100', {}, -r2(sales * 0.15));
        const cogs = r2(sales * (0.55 + rand() * 0.1));
        post('500100', { PRCTR: pc, DEPT: '2010', SVCLINE: svc }, cogs);
        post('120100', {}, -cogs);
      }
      if (entityCode === '2000') { const exp = r2((40000 + rand() * 20000) * scale); post('400200', { PRCTR: pc, DEPT: '3010', SVCLINE: '10' }, -exp); post('110100', {}, exp); }
    }
    const pay = r2(220000 * scale);
    post('600100', { DEPT: '1010', SVCLINE: '00' }, r2(pay * 0.4)); post('600100', { DEPT: '4010', SVCLINE: '00' }, r2(pay * 0.25));
    post('600100', { DEPT: '2010', SVCLINE: '10' }, r2(pay * 0.35)); post('100100', {}, -pay);
    post('600200', { PRCTR: sites[0], DEPT: '1010', SVCLINE: '00' }, r2(60000 * scale)); post('200100', {}, -r2(60000 * scale));
    const mkt = r2((25000 + rand() * 15000) * scale); post('610100', { DEPT: '3010', SVCLINE: '10' }, mkt); post('200100', {}, -mkt);
    post('620100', { DEPT: '1010', SVCLINE: '00' }, r2(20000 * scale)); post('150100', {}, -r2(20000 * scale));
    const restock = r2(300000 * scale); post('120100', {}, restock); post('200100', {}, -restock);
    const collect = r2(350000 * scale); post('100100', {}, collect); post('110100', {}, -collect);
    const settle = r2(320000 * scale); post('200100', {}, settle); post('100100', {}, -settle);
    // Rounding: push any residual cent into cash so the month nets to exactly zero.
    const residual = r2(lines.reduce((s, l) => s + l.amt, 0));
    if (residual) post('100100', {}, -residual);
    out.set(p, lines);
  }
  return out;
}

const MOVES = new Map(ENTITIES.map((e, i) => [e.entity_code, buildMovements(e.entity_code, i === 0 ? 1 : 0.35)]));
const keyOf = (acct, dims) => `${acct}|${Object.keys(dims).sort().map((k) => `${k}=${dims[k]}`).join(',')}`;

/** Trial balance rows for one entity and period: YTD for P&L, cumulative for balance sheet. */
function trialBalance(entityCode, fiscalYear, period) {
  const moves = MOVES.get(entityCode);
  const target = `${fiscalYear}-${period}`;
  if (!moves || !PERIODS.includes(target)) return [];
  const pl = new Set(ACCOUNTS.filter((a) => a.account_type === 'PL').map((a) => a.gl_account));
  const rows = new Map();
  for (const p of PERIODS) {
    if (p > target) break;
    for (const l of moves.get(p)) {
      const k = keyOf(l.acct, l.dims);
      const row = rows.get(k) || { acct: l.acct, dims: l.dims, opening: 0, debit: 0, credit: 0 };
      // P&L is year to date: earlier years' results sit in retained earnings instead.
      if (pl.has(l.acct) && p.slice(0, 4) < fiscalYear) {
        const re = rows.get('310100|') || { acct: '310100', dims: {}, opening: 0, debit: 0, credit: 0 };
        re.opening = r2(re.opening + l.amt);
        rows.set('310100|', re);
        continue;
      }
      if (p < target) row.opening = r2(row.opening + l.amt);
      else if (l.amt > 0) row.debit = r2(row.debit + l.amt);
      else row.credit = r2(row.credit + l.amt);
      rows.set(k, row);
    }
  }
  const names = new Map(ACCOUNTS.map((a) => [a.gl_account, a.gl_account_name]));
  const currency = ENTITIES.find((e) => e.entity_code === entityCode).currency;
  return [...rows.values()]
    .map((r) => ({
      gl_account: r.acct, gl_account_name: names.get(r.acct), dimensions: r.dims,
      opening_balance: r.opening, debit: r.debit, credit: r.credit, closing_balance: r2(r.opening + r.debit + r.credit), currency,
      _pl: pl.has(r.acct),
    }))
    .filter((r) => r.opening_balance || r.debit || r.credit)
    .sort((a, b) => a.gl_account.localeCompare(b.gl_account) || JSON.stringify(a.dimensions).localeCompare(JSON.stringify(b.dimensions)))
    .map(({ _pl, ...r }) => r);
}

// ── Server ────────────────────────────────────────────────────

// sapRouter serves /http/hiveiq/* — mounted by server.js (live: same host as the Oracle mock),
// or run on its own with `node sap.js`.
export const sapRouter = express.Router();
sapRouter.use('/http/hiveiq', express.json());

sapRouter.use('/http/hiveiq', (req, res, next) => {
  const [scheme, encoded] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const [u, ...rest] = Buffer.from(encoded, 'base64').toString().split(':');
    if (u === SAP_USER && rest.join(':') === SAP_PASSWORD) return next();
  }
  res.status(401).set('WWW-Authenticate', 'Basic realm="SAP Integration Suite"').end();
});

const fail = (res, status, message) => res.status(status).json({ status: 'Failed', message });
const known = (code) => ENTITIES.some((e) => e.entity_code === code);

sapRouter.post('/http/hiveiq/entities', (_req, res) => res.json(ENTITIES));

sapRouter.post('/http/hiveiq/accounts', (req, res) => {
  const code = String(req.body?.entity_code || '');
  if (!code) return fail(res, 400, 'entity_code is required');
  res.json(known(code) ? ACCOUNTS.map((a) => ({ blocked: false, dimensions: {}, ...a })) : []);
});

sapRouter.post('/http/hiveiq/dimensions', (req, res) => {
  const code = String(req.body?.entity_code || '');
  res.json(!code || known(code) ? DIMENSIONS.map((d) => ({ ...d, values: d.values.map((v) => ({ blocked: false, ...v })) })) : []);
});

sapRouter.post('/http/hiveiq/trial-balance', (req, res) => {
  const { entity_code: code, fiscal_year: fy, period, page, page_size: size } = req.body || {};
  if (!code || !/^\d{4}$/.test(String(fy || '')) || !/^(0[1-9]|1[0-6])$/.test(String(period || ''))) {
    return fail(res, 400, 'entity_code, fiscal_year (YYYY) and period (01–16) are required');
  }
  const rows = known(String(code)) ? trialBalance(String(code), String(fy), String(period)) : [];
  if (page && size) return res.json(rows.slice((Number(page) - 1) * Number(size), Number(page) * Number(size)));
  res.json(rows);
});

// Standalone only when run directly (`node sap.js`), not when server.js imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = express();
  app.use((req, _res, next) => { console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl}`); next(); });
  app.get('/health', (_req, res) => res.json({ ok: true, user: SAP_USER }));
  app.use(sapRouter);
  app.listen(PORT, () => {
    console.log(`Mock SAP S/4HANA (Integration Suite) on http://localhost:${PORT}`);
    console.log(`Base URL: http://localhost:${PORT}   Basic auth: ${SAP_USER} / ${SAP_PASSWORD}`);
    console.log(`Data: entities 1000 (SAR) and 2000 (AED), periods ${PERIODS[0]} to ${PERIODS[PERIODS.length - 1]}`);
  });
}
