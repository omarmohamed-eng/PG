// Helpers shared by the booking page and the team app.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="/icons.svg#${n}"/></svg>`;
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

let saved = null;
try { saved = localStorage.getItem('lang'); } catch { /* storage may be blocked inside an iframe */ }
const asked = new URLSearchParams(location.search).get('lang');
export const lang = ['ar', 'en'].includes(asked) ? asked : saved === 'en' ? 'en' : 'ar';
document.documentElement.lang = lang;
document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
export const T = (ar, en) => (lang === 'en' ? en : ar);
// Picks the English field when there is one.
export const L = (o, k) => (lang === 'en' && o[`${k}_en`]) || o[k] || '';
export function setLang(l) {
  try { localStorage.setItem('lang', l); } catch { /* the address carries it instead */ }
  const u = new URL(location.href); u.searchParams.set('lang', l); location.replace(u);
}

const loc = lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn';
const made = new Map();
export function fmt(ts, opts) {
  const k = JSON.stringify(opts); if (!made.has(k)) made.set(k, new Intl.DateTimeFormat(loc, opts));
  return made.get(k).format(ts);
}
export const hm = (ts, timeZone) => fmt(ts, { timeZone, hour: 'numeric', minute: '2-digit', hour12: true });
export const dayName = (ts, timeZone, year) => fmt(ts, { timeZone, weekday: 'long', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });
export const isoIn = (ts, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ts);
export const mins = (n) => (n % 60 === 0 && n >= 60 ? (n === 60 ? T('ساعة', '1 hour') : n === 120 ? T('ساعتين', '2 hours') : T(`${n / 60} ساعات`, `${n / 60} hours`)) : T(`${n} دقيقة`, `${n} min`));

export const DAYS = T(['أحد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة', 'سبت'], ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

const CITY = { 'Asia/Riyadh': 'الرياض', 'Africa/Cairo': 'القاهرة', 'Asia/Dubai': 'دبي', 'Asia/Kuwait': 'الكويت', 'Asia/Qatar': 'الدوحة', 'Asia/Bahrain': 'المنامة', 'Asia/Muscat': 'مسقط', 'Asia/Amman': 'عمّان', 'Asia/Beirut': 'بيروت', 'Asia/Baghdad': 'بغداد', 'Africa/Casablanca': 'الدار البيضاء', 'Africa/Tunis': 'تونس', 'Europe/London': 'لندن', 'Europe/Istanbul': 'إسطنبول' };
export const city = (tz) => (lang === 'ar' && CITY[tz]) || tz.split('/').pop().replace(/_/g, ' ');
export function zones(sel) {
  const first = Object.keys(CITY); let all = []; try { all = Intl.supportedValuesOf('timeZone'); } catch { /* older browsers keep the short list */ }
  const opt = (z) => `<option value="${esc(z)}" ${z === sel ? 'selected' : ''}>${esc(first.includes(z) ? city(z) : z.replace(/_/g, ' '))}</option>`;
  return [...new Set([...first, ...all, sel])].map(opt).join('');
}

export const face = (p, size) => (p.photo ? `<img class="av" src="${esc(p.photo)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px">`
  : `<span class="av" aria-hidden="true" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px">${esc((L(p, 'name') || '?').trim()[0])}</span>`);

export class Fail extends Error { constructor(code, status, detail) { super(code); this.code = code; this.status = status; this.detail = detail; } }
export async function api(path, method = 'GET', body) {
  let r;
  try { r = await fetch(`/api${path}`, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); } catch { throw new Fail('offline', 0); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Fail(out.error || 'server', r.status, out.detail);
  return out;
}

const WORDS = {
  offline: ['النت مقطوع. جرّب تاني.', 'You seem to be offline. Try again.'], server: ['حصلت مشكلة عندنا. جرّب تاني.', 'Something went wrong on our side. Try again.'],
  busy: ['محاولات كتير. استنى شوية وجرّب تاني.', 'Too many attempts. Wait a little and try again.'], taken: ['الميعاد ده اتحجز حالاً. اختار ميعاد تاني.', 'That time was just taken. Pick another one.'],
  already: ['الإيميل ده محجوز له مكان في الميعاد ده.', 'This email already has a seat at that time.'], closed: ['الميعاد ده مبقاش ينفع يتغيّر.', 'This meeting can no longer be changed.'], same: ['ده نفس ميعادك الحالي.', 'That is your current time.'],
  missing: ['الصفحة دي مش موجودة أو الرابط اتقفل.', 'This page does not exist or the link was closed.'], email: ['راجع الإيميل، شكله ناقص.', 'Check the email address.'], phone: ['اكتب رقم جوال صحيح.', 'Enter a valid phone number.'], name: ['اكتب الاسم.', 'Enter a name.'],
  answer: ['جاوب على الأسئلة المطلوبة.', 'Answer the required questions.'], login: ['الإيميل أو كلمة السر غلط.', 'Wrong email or password.'], password: ['كلمة السر لازم تكون 10 حروف أو أكتر.', 'The password needs 10 characters or more.'],
  demo: ['ده مقفول في النسخة التجريبية.', 'This is off in the demo.'], admin: ['دي لمدير البرنامج بس.', 'Only an admin can do this.'], slug: ['الرابط بحروف إنجليزي صغيرة وأرقام وشرطة، من حرفين لأربعين.', 'Links use 2 to 40 lowercase letters, digits and dashes.'], slug_used: ['الرابط ده مستخدم.', 'That link is already used.'],
  hosts: ['اختار مين هيحضر.', 'Choose who hosts.'], one_host: ['النوع ده لشخص واحد بس.', 'This kind has one host.'], more_hosts: ['النوع ده محتاج شخصين أو أكتر.', 'This kind needs two or more hosts.'], questions: ['راجع الأسئلة: كل سؤال له عنوان، والاختيارات اتنين على الأقل.', 'Check the questions: each needs a title, and choices need at least two options.'],
  place: ['اكتب العنوان.', 'Enter the address.'], has_bookings: ['عليه مواعيد. اقفله بدل ما تمسحه.', 'It has meetings. Turn it off instead of deleting it.'], in_route: ['مستخدم في أسئلة التوجيه. شيله من هناك الأول.', 'It is used by a routing question. Remove it there first.'], hours: ['راجع الساعات: البداية قبل النهاية ومن غير تداخل.', 'Check the hours: start before end, with no overlap.'],
  date: ['راجع التاريخ. أقصى مدة 60 يوم.', 'Check the dates. The limit is 60 days.'], email_used: ['الإيميل ده مضاف قبل كده.', 'That email was already added.'], self: ['ماينفعش تشيل صلاحيتك بنفسك.', 'You cannot remove your own access.'], photo: ['الصورة لازم تكون JPG أو PNG.', 'The picture must be a JPG or PNG.'], options: ['محتاج اختيارين على الأقل، وكل اختيار له نص ونوع اجتماع.', 'Add at least two choices, each with text and a meeting type.'],
  smtp: ['سيرفر الإيميل رفض.', 'The mail server refused.'], smtp_host: ['راجع بيانات سيرفر الإيميل.', 'Check the mail server details.'], smtp_from: ['اكتب إيميل المرسل.', 'Enter the sender address.'], smtp_port: ['المنفذ 465 أو 587.', 'Use port 465 or 587.'], meet_link: ['الرابط لازم يبدأ بـ https.', 'The link must start with https.'], code: ['كود التركيب غلط.', 'Wrong setup code.'], setup_off: ['حدد SETUP_CODE على السيرفر الأول.', 'Set SETUP_CODE on the server first.'],
  title: ['اكتب العنوان.', 'Enter a title.'], question: ['اكتب السؤال.', 'Enter the question.'],
};
export const say = (e) => { const w = WORDS[e.code]; if (!w && !e.code) console.error(e); return (w ? T(...w) : T('راجع البيانات وجرّب تاني.', 'Check the details and try again.')) + (e.detail ? ` (${e.detail})` : ''); };
