'use strict';
const U = require('./util'), { bad } = U;
/** Currency, tax and tax number for each client country, and one currency for team totals. */
const CURRENCIES = ['SAR', 'EGP', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'USD'];
// What one Saudi riyal buys. Gulf currencies follow the dollar. EGP: Central Bank of Egypt, 24 December 2026.
const RATES = { SAR: 1, EGP: 14.38, AED: 0.9793, KWD: 0.082, QAR: 0.9707, BHD: 0.1003, OMR: 0.1025, USD: 0.2667 };
module.exports = (db) => {
  const co = () => db.setting('company', {}), saved = () => db.setting('markets', {});
  const rates = () => ({ ...RATES, ...saved().rates }), base = () => co().currency || 'SAR';
  /** Egypt starts with the pound. Everything else starts with the main currency and tax from Settings. */
  const market = (country) => { const c = U.mainCountry(country) || country, m = saved().countries?.[c] || {}; return { currency: m.currency || (c === 'مصر' ? 'EGP' : base()), vat: m.vat ?? (c === 'مصر' ? 0 : co().vat || 0), taxNo: m.taxNo || (c === 'مصر' ? '' : co().taxNo || '') }; };
  const all = () => ({ home: U.HOME, tz: U.TZ, currencies: CURRENCIES, rates: rates(), countries: Object.fromEntries(Object.keys(U.COUNTRIES).map((c) => [c, market(c)])) });
  const known = (c) => CURRENCIES.includes(c);
  /** SQL that turns an amount into the main currency, so pounds and riyals are never added as they are. */
  const sql = (amount, cur) => { const r = rates(), b = base(), to = r[b] || 1; return `(${amount})*CASE ${cur} ${CURRENCIES.filter((c) => c !== b).map((c) => `WHEN '${c}' THEN ${to / r[c]}`).join(' ')} ELSE 1 END`; };
  function save(m) {
    const old = saved(), out = { home: U.COUNTRIES[m.home] ? m.home : U.HOME, rates: { ...rates() }, countries: { ...old.countries } };
    for (const c of CURRENCIES) if (c !== 'SAR' && m.rates?.[c] !== undefined) { const n = Number(m.rates[c]); if (!(n > 0 && n < 1e6)) throw bad('سعر العملة لازم يكون رقم أكبر من صفر'); out.rates[c] = n; }
    for (const c in m.countries || {}) if (U.COUNTRIES[c]) { const x = m.countries[c], vat = Number(x.vat) || 0; if (!known(x.currency)) throw bad('اختار العملة'); if (vat < 0 || vat > 100) throw bad('الضريبة لازم تكون من 0 لـ 100'); out.countries[c] = { currency: x.currency, vat, taxNo: String(x.taxNo || '').trim().slice(0, 40) }; }
    db.set('markets', out); U.setHome(out.home);
  }
  if (saved().home) U.setHome(saved().home);
  return { market, all, known, sql, save, base };
};
