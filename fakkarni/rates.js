// أسعار الدهب (xaus.com) والعملات (exchangerate-api.com). بنحتفظ بآخر سعر شغال لو المصدر وقع.
const GOLD = 'https://xaus.com/api/v1/spot?compact=1';
const HISTORY = 'https://xaus.com/api/v1/history?days=90&compact=1';
const FX = 'https://open.er-api.com/v6/latest/USD';
const HOUR = 3600e3;
const num = (v) => Number.isFinite(v) && v > 0;

export const parseGold = (j) => { if (!num(j?.spot_usd_oz)) throw new Error('gold: no price'); return { usdOz: j.spot_usd_oz, at: j.price_as_of || j.updated_at || new Date().toISOString() }; };
export const parseHistory = (j) => {
  const p = (j?.points || []).filter((x) => typeof x.d === 'string' && num(x.c)).map((x) => [x.d.slice(0, 10), x.c]);
  if (p.length < 2) throw new Error('gold history: empty'); return p;
};
export const parseFx = (j) => {
  if (j?.result !== 'success' || !num(j?.rates?.EGP)) throw new Error('fx: bad response');
  return { rates: Object.fromEntries(Object.entries(j.rates).filter(([, v]) => num(v))), at: new Date(j.time_last_update_unix * 1000 || Date.now()).toISOString() };
};

export function startRates(kv, on = true, fetcher = fetch) {
  const jobs = [['gold', GOLD, parseGold, HOUR / 2], ['hist', HISTORY, parseHistory, 12 * HOUR], ['fx', FX, parseFx, 12 * HOUR]];
  const timers = [];
  const run = async ([key, url, parse, every]) => {
    let wait = every;
    try {
      const r = await fetcher(url, { signal: AbortSignal.timeout(20e3) });
      if (!r.ok) throw new Error(`${key}: HTTP ${r.status}`);
      kv.set(`rate:${key}`, parse(await r.json()));
    } catch (e) { console.error('rates', key, e.message); wait = Math.min(every, HOUR / 2); }
    return wait;
  };
  const loop = (job) => run(job).then((wait) => { if (on) { const t = setTimeout(() => loop(job), wait); t.unref(); timers.push(t); } });
  if (on) jobs.forEach(loop);
  return {
    refresh: () => Promise.all(jobs.map(run)),
    current: () => ({ gold: kv.get('rate:gold'), hist: kv.get('rate:hist'), fx: kv.get('rate:fx') }),
    stop: () => { on = false; timers.forEach(clearTimeout); },
  };
}
