// What changes between countries: phone numbers and the home time zone. Holidays are kept per country in the database.
const HOME = { sa: { tz: 'Asia/Riyadh', dial: '966' }, eg: { tz: 'Africa/Cairo', dial: '20' } };
const byZone = (tz) => Object.keys(HOME).find((k) => HOME[k].tz === tz) || '';
const DIAL_ZONE = { 'Asia/Dubai': '971', 'Asia/Kuwait': '965', 'Asia/Qatar': '974', 'Asia/Bahrain': '973', 'Asia/Muscat': '968', 'Asia/Amman': '962' };
const dialOf = (tz) => (HOME[byZone(tz)] || {}).dial || DIAL_ZONE[tz] || '';

// The number without the country code or the leading zero: a mobile, a landline, or a Saudi 9200 number.
const NATIONAL = { 20: /^(1[0125]\d{8}|[23]\d{7,8}|[4-9]\d{8})$/, 966: /^(5\d{8}|1[1-7]\d{7}|920\d{6}|800\d{7})$/ };
const fits = (dial, n) => (NATIONAL[dial] ? NATIONAL[dial].test(n) : /^\d{6,12}$/.test(n));

// Turns what a person typed into +<country><number>, or null when it cannot be a real number. An empty value stays empty.
// `dial` is the country they picked. A mobile that can only belong to the other country is still understood.
function phone(raw, dial) {
  const text = String(raw ?? '').replace(/[\u0660-\u0669]/g, (c) => c.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, (c) => c.charCodeAt(0) - 0x6F0).replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
  if (!text) return '';
  if (!/^\+?[\d\s().-]{6,25}$/.test(text)) return null;
  const d = text.replace(/[^\d+]/g, '').replace(/^00/, '+');
  if (d.startsWith('+')) {
    const known = Object.keys(NATIONAL).find((k) => d.startsWith(`+${k}`));
    if (!known) return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
    const n = d.slice(known.length + 1).replace(/^0/, ''); return fits(known, n) ? `+${known}${n}` : null;
  }
  const n = d.replace(/^0/, '');
  if (dial && fits(dial, n)) return `+${dial}${n}`;
  if (dial && d.startsWith(dial) && fits(dial, d.slice(dial.length).replace(/^0/, ''))) return `+${dial}${d.slice(dial.length).replace(/^0/, '')}`;
  if (/^01[0125]\d{8}$/.test(d)) return `+20${n}`;
  if (/^05\d{8}$/.test(d)) return `+966${n}`;
  return null;
}
const zoneOf = (number) => (Object.values(HOME).find((c) => String(number).startsWith(`+${c.dial}`)) || {}).tz || '';
module.exports = { HOME, zoneOf, byZone, dialOf, phone };
