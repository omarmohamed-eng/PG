// Input checks shared by the route files.
class Bad extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status; } }
const need = (ok, code, status) => { if (!ok) throw new Bad(code, status); };
const str = (v, max, code, min = 0) => { const s = String(v ?? '').trim(); need(s.length >= min && s.length <= max, code); return s; };
const int = (v, lo, hi, code) => { const n = Number(v); need(Number.isInteger(n) && n >= lo && n <= hi, code); return n; };
const mailOk = (s) => /^[^\s@<>"',;:]+@[^\s@<>"',;:]+\.[^\s@<>"',;:]{2,}$/.test(s) && s.length <= 200;
const slugOk = (s) => /^[a-z0-9][a-z0-9-]{1,39}$/.test(s);
const link = (v, code) => { const s = str(v, 500, code); need(!s || (/^https:\/\/[^\s"'<>]+$/.test(s) && URL.canParse(s)), code); return s; };
const email = (v) => { const s = str(v, 200, 'email', 5); need(mailOk(s), 'email'); return s; };
const hours = (list) => {
  need(Array.isArray(list) && list.length <= 6, 'hours'); let last = -1;
  return list.map((p) => { need(Array.isArray(p) && p.length === 2, 'hours'); const a = int(p[0], 0, 1435, 'hours'), b = int(p[1], 5, 1440, 'hours'); need(a < b && a >= last, 'hours'); last = b; return [a, b]; });
};
const week = (list) => { need(Array.isArray(list) && list.length === 7, 'hours'); return list.map(hours); };

const COVERS = ['riyadh', 'office', 'team', 'meeting', 'boardroom', 'stage', 'night', 'mountains', 'sea', 'desert', 'cairo', 'waves'];
const THEMES = ['night', 'paper', 'sand', 'forest', 'ocean', 'plum'], LAYOUTS = ['side', 'center', 'split'], CORNERS = ['soft', 'round', 'sharp'], FONTS = ['readex', 'cairo', 'plex', 'alexandria'];
const coverOk = (c) => COVERS.includes(c) || /^\/uploads\/c-[\w-]+\.(png|jpg)$/.test(c || '');
const pick = (v, list, fallback) => { need(v === undefined || v === '' || list.includes(v), 'design'); return v || fallback; };
function design(b = {}) {
  need(b && typeof b === 'object', 'design');
  const accent = str(b.accent, 7, 'design'); need(!accent || /^#[0-9a-f]{6}$/i.test(accent), 'design');
  return { theme: pick(b.theme, THEMES, 'night'), layout: pick(b.layout, LAYOUTS, 'side'), corners: pick(b.corners, CORNERS, 'soft'), font: pick(b.font, FONTS, 'readex'), accent,
    shade: int(b.shade ?? 70, 0, 95, 'design'), welcome: str(b.welcome, 120, 'design'), welcome_en: str(b.welcome_en, 120, 'design'), note: str(b.note, 300, 'design'), note_en: str(b.note_en, 300, 'design'), hide_people: !!b.hide_people, hide_lang: !!b.hide_lang };
}
module.exports = { Bad, need, str, int, mailOk, slugOk, link, email, hours, week, COVERS, coverOk, design };
