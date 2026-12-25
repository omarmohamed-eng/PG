// Calendar days as YYYY-MM-DD text, the same on the server and in the page.
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
export const range = (from, to) => {
  const out = [];
  for (let d = from; d <= to && out.length < 1200; d = addDays(d, 1)) out.push(d);
  return out;
};
export const isDay = (s) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const maxDay = (...d) => d.filter(Boolean).sort().at(-1) ?? null;
export const minDay = (...d) => d.filter(Boolean).sort()[0] ?? null;
