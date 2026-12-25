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

export const DAYS = T(['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'], ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

const CITY = { 'Asia/Riyadh': 'الرياض', 'Africa/Cairo': 'القاهرة', 'Asia/Dubai': 'دبي', 'Asia/Kuwait': 'الكويت', 'Asia/Qatar': 'الدوحة', 'Asia/Bahrain': 'المنامة', 'Asia/Muscat': 'مسقط', 'Asia/Amman': 'عمّان', 'Asia/Beirut': 'بيروت', 'Asia/Baghdad': 'بغداد', 'Africa/Casablanca': 'الدار البيضاء', 'Africa/Tunis': 'تونس', 'Europe/London': 'لندن', 'Europe/Istanbul': 'إسطنبول' };
export const city = (tz) => (lang === 'ar' && CITY[tz]) || tz.split('/').pop().replace(/_/g, ' ');
export function zones(sel) {
  const first = Object.keys(CITY); let all = []; try { all = Intl.supportedValuesOf('timeZone'); } catch { /* older browsers keep the short list */ }
  const opt = (z) => `<option value="${esc(z)}" ${z === sel ? 'selected' : ''}>${esc(first.includes(z) ? city(z) : z.replace(/_/g, ' '))}</option>`;
  return [...new Set([...first, ...all, sel])].map(opt).join('');
}

// ---- countries: phone codes and the flag-free names beside them
const DIALS = [['966', 'السعودية', 'Saudi Arabia'], ['20', 'مصر', 'Egypt'], ['971', 'الإمارات', 'UAE'], ['965', 'الكويت', 'Kuwait'], ['974', 'قطر', 'Qatar'], ['973', 'البحرين', 'Bahrain'], ['968', 'عُمان', 'Oman'], ['962', 'الأردن', 'Jordan']];
const DIAL_OF = { sa: '966', eg: '20', 'Asia/Riyadh': '966', 'Africa/Cairo': '20', 'Asia/Dubai': '971', 'Asia/Kuwait': '965', 'Asia/Qatar': '974', 'Asia/Bahrain': '973', 'Asia/Muscat': '968', 'Asia/Amman': '962' };
export const COUNTRY = { sa: T('السعودية', 'Saudi Arabia'), eg: T('مصر', 'Egypt') };
export const dialOf = (k) => DIAL_OF[k] || '';
const HINT = { 966: '05X XXX XXXX', 20: '01X XXXX XXXX' };
// A saved number is +<code><number>. It is shown split between the list and the box.
export function phoneField(label, value = '', dial = '966', cls = '') {
  const saved = DIALS.find(([d]) => String(value).startsWith(`+${d}`)), code = saved ? saved[0] : dial || '966', n = saved ? String(value).slice(saved[0].length + 1) : value;
  return `<div class="${cls}"><label class="lb" for="ph">${label}</label><div class="tel" dir="ltr"><select class="in" name="dial" aria-label="${T('كود الدولة', 'Country code')}">${DIALS.map(([d, ar, en]) => `<option value="${d}" ${d === code ? 'selected' : ''}>+${d} ${T(ar, en)}</option>`).join('')}</select><input class="in" id="ph" name="phone" type="tel" dir="ltr" autocomplete="tel" maxlength="25" value="${esc(n)}" placeholder="${HINT[code] || ''}"></div></div>`;
}
document.addEventListener('change', (e) => { if (e.target.name === 'dial') { const i = $('#ph', e.target.parentElement); if (i) i.placeholder = HINT[e.target.value] || ''; } });

export const face = (p, size) => (p.photo ? `<img class="av" src="${esc(p.photo)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px">`
  : `<span class="av" aria-hidden="true" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px">${esc((L(p, 'name') || '?').trim()[0])}</span>`);

// ---- page design, shared by the booking page and the designer
export const THEMES = {
  night: { name: ['ليلي', 'Night'], bg: '#1B2230', panel: '#0E1626', ink: '#F4F1EA', soft: '#C3CAD6', card: '#28344B', accent: '#E9C58B' },
  paper: { name: ['أبيض', 'Paper'], light: true, bg: '#F1F3F7', panel: '#FFFFFF', ink: '#1B2230', soft: '#56617A', card: '#E6EAF1', accent: '#2456C7' },
  sand: { name: ['رملي', 'Sand'], light: true, bg: '#F3EADB', panel: '#FDF8EF', ink: '#3A2A1C', soft: '#745E4B', card: '#EADCC6', accent: '#A84B25' },
  forest: { name: ['غابة', 'Forest'], bg: '#0C1D16', panel: '#11291F', ink: '#EFF6EF', soft: '#B7CDBF', card: '#1E3E30', accent: '#C9E07C' },
  ocean: { name: ['بحر', 'Ocean'], bg: '#071E2E', panel: '#0A2A3F', ink: '#EAF6FB', soft: '#AECBDA', card: '#164059', accent: '#6AD5E8' },
  plum: { name: ['برقوقي', 'Plum'], bg: '#1D0F26', panel: '#2A1636', ink: '#F9EFF9', soft: '#D2BBD8', card: '#432655', accent: '#F2A9CB' },
};
export const FONTS = { readex: ['Readex', 'Readex'], cairo: ['Cairo', 'Cairo'], plex: ['Plex', 'IBM Plex'], alexandria: ['Alexandria', 'Alexandria'] };
export const CORNERS = { soft: 1, round: 1.7, sharp: 0.25 };
export const onColor = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#1B2230' : '#FFFFFF'; };
export const coverUrl = (c, small) => (String(c).startsWith('/') ? c : `/img/${small ? 'thumb/' : ''}${c}.jpg`);
export function applyDesign(d = {}, el = document.documentElement) {
  const t = THEMES[d.theme] || THEMES.night, accent = d.accent || t.accent, s = el.style;
  for (const [k, v] of Object.entries({ bg: t.bg, panel: t.panel, ink: t.ink, soft: t.soft, dim: t.soft, card: t.card, card2: t.card, line: `color-mix(in srgb, ${t.ink} 14%, transparent)`, gold: accent, dark: onColor(accent), rr: CORNERS[d.corners] || 1, font: (FONTS[d.font] || FONTS.readex)[0], shade: `${d.shade ?? 70}%`, bad: t.light ? '#A3271A' : '#F2A093' })) s.setProperty(`--${k}`, v);
  s.colorScheme = t.light ? 'light' : 'dark'; el.dataset.layout = d.layout || 'side';
}
export const PLACE = { meet: ['video', 'Google Meet', 'Google Meet'], phone: ['phone', 'مكالمة على رقمك', 'A call to your phone'], whatsapp: ['message-circle', 'مكالمة واتساب', 'WhatsApp call'], place: ['map-pin', 'مقابلة', 'In person'], link: ['link', 'اجتماع أونلاين', 'Online meeting'] };

export class Fail extends Error { constructor(code, status, detail) { super(code); this.code = code; this.status = status; this.detail = detail; } }
export async function api(path, method = 'GET', body) {
  let r;
  try { r = await fetch(`/api${path}`, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); } catch { throw new Fail('offline', 0); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Fail(out.error || 'server', r.status, out.detail);
  return out;
}

const WORDS = {
  offline: ['لا يوجد اتصال بالإنترنت. حاول مرة أخرى.', 'You seem to be offline. Try again.'], server: ['حدث خطأ لدينا. حاول مرة أخرى.', 'Something went wrong on our side. Try again.'],
  busy: ['محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.', 'Too many attempts. Wait a little and try again.'], taken: ['تم حجز هذا الموعد للتو. اختر موعداً آخر.', 'That time was just taken. Pick another one.'],
  already: ['هذا البريد لديه مقعد في هذا الموعد.', 'This email already has a seat at that time.'], closed: ['لم يعد من الممكن تغيير هذا الموعد.', 'This meeting can no longer be changed.'], same: ['هذا هو موعدك الحالي نفسه.', 'That is your current time.'],
  missing: ['هذه الصفحة غير موجودة أو تم إغلاق الرابط.', 'This page does not exist or the link was closed.'], email: ['راجع البريد الإلكتروني، يبدو غير مكتمل.', 'Check the email address.'], phone: ['راجع الرقم واختر دولته.', 'Check the number and its country.'], name: ['اكتب الاسم.', 'Enter a name.'],
  answer: ['أجب عن الأسئلة المطلوبة.', 'Answer the required questions.'], login: ['الإيميل أو كلمة السر غلط.', 'Wrong email or password.'], password: ['كلمة السر لازم تكون 10 حروف أو أكتر.', 'The password needs 10 characters or more.'],
  demo: ['ده مقفول في النسخة التجريبية.', 'This is off in the demo.'], admin: ['دي لمدير البرنامج بس.', 'Only an admin can do this.'], slug: ['الرابط بحروف إنجليزي صغيرة وأرقام وشرطة، من حرفين لأربعين.', 'Links use 2 to 40 lowercase letters, digits and dashes.'], slug_used: ['الرابط ده مستخدم.', 'That link is already used.'],
  hosts: ['اختار مين هيحضر.', 'Choose who hosts.'], one_host: ['النوع ده لشخص واحد بس.', 'This kind has one host.'], more_hosts: ['النوع ده محتاج شخصين أو أكتر.', 'This kind needs two or more hosts.'], questions: ['راجع الأسئلة: كل سؤال له عنوان، والاختيارات اتنين على الأقل.', 'Check the questions: each needs a title, and choices need at least two options.'],
  place: ['اكتب العنوان.', 'Enter the address.'], has_bookings: ['عليه مواعيد. اقفله بدل ما تمسحه.', 'It has meetings. Turn it off instead of deleting it.'], in_route: ['مستخدم في أسئلة التوجيه. شيله من هناك الأول.', 'It is used by a routing question. Remove it there first.'], hours: ['راجع الساعات: البداية قبل النهاية ومن غير تداخل.', 'Check the hours: start before end, with no overlap.'],
  date: ['راجع التاريخ. أقصى مدة 60 يوم.', 'Check the dates. The limit is 60 days.'], email_used: ['الإيميل ده مضاف قبل كده.', 'That email was already added.'], self: ['ماينفعش تشيل صلاحيتك بنفسك.', 'You cannot remove your own access.'], photo: ['الصورة لازم تكون JPG أو PNG.', 'The picture must be a JPG or PNG.'], options: ['محتاج اختيارين على الأقل، وكل اختيار له نص ونوع اجتماع.', 'Add at least two choices, each with text and a meeting type.'],
  smtp: ['سيرفر الإيميل رفض.', 'The mail server refused.'], smtp_host: ['راجع بيانات سيرفر الإيميل.', 'Check the mail server details.'], smtp_from: ['اكتب إيميل المرسل.', 'Enter the sender address.'], smtp_port: ['المنفذ 465 أو 587.', 'Use port 465 or 587.'], meet_link: ['الرابط لازم يبدأ بـ https.', 'The link must start with https.'], code: ['كود التركيب غلط.', 'Wrong setup code.'], setup_off: ['حدد SETUP_CODE على السيرفر الأول.', 'Set SETUP_CODE on the server first.'],
  blocked: ['تعذّر إكمال الحجز. تواصل معنا مباشرة.', 'We cannot complete this booking. Please contact us directly.'], client_max: ['بلغت الحد الأقصى للمواعيد القادمة من هذا النوع.', 'You have reached the most upcoming meetings of this kind.'], link_used: ['تم استخدام هذا الرابط أو انتهت مدته. اطلب رابطاً جديداً.', 'This link was used or has expired. Ask for a new one.'],
  mins: ['راجع مدد الاجتماع. لحد 5 مدد إضافية، والجماعي مدة واحدة.', 'Check the lengths. Up to 5 extra, and one for groups.'], guests: ['راجع بريد الضيوف وعددهم.', 'Check the guest emails and how many there are.'], company_name: ['اكتب اسم الشركة.', 'Enter your company.'], repeat: ['عدد مرات التكرار غير مسموح.', 'That many repeats is not allowed.'],
  place_link: ['رابط الاجتماع لازم يبدأ بـ https.', 'The meeting link must start with https.'], one_place: ['الاجتماع الجماعي له مكان واحد.', 'A group meeting has one place.'], when: ['السؤال المشروط لازم يعتمد على اختيار في سؤال قبله.', 'A conditional question must follow a choice in an earlier question.'], thanks_link: ['زرار بعد الحجز محتاج رابط يبدأ بـ https.', 'The button after booking needs an https link.'], thanks: ['رسالة الشكر طويلة شوية.', 'The thank-you text is too long.'],
  same_host: ['الميعاد عنده فعلاً.', 'They already have this meeting.'], poll: ['اختار من 2 لـ 12 ميعاد جاي.', 'Pick 2 to 12 future times.'], no_votes: ['محدش اختار الميعاد ده.', 'Nobody picked that time.'], voted: ['هذا البريد صوّت من قبل.', 'This email already voted.'], pick: ['اختر موعداً واحداً على الأقل.', 'Pick at least one time.'], dates: ['راجع التاريخ. أقصى مدة سنة.', 'Check the dates. The limit is a year.'],
  hook: ['الرابط لازم يبدأ بـ https.', 'The address must start with https.'], subject: ['اكتب عنوان الرسالة.', 'Enter a subject.'], body: ['اكتب نص الرسالة.', 'Enter the message.'], tag: ['اكتب الوسم، لحد 40 حرف و12 وسم.', 'Enter a tag, up to 40 characters and 12 tags.'], token: ['اكتب المفتاح من صفحة حسابك في Tasks.', 'Enter the key from your Tasks profile.'], stars: ['اختر عدد النجوم.', 'Pick the stars.'], cover_used: ['الصورة مستخدمة في رابط. غيّرها هناك الأول.', 'A link uses this picture. Change it there first.'], design: ['راجع إعدادات الشكل.', 'Check the design settings.'],
  country: ['اختار البلد.', 'Choose a country.'], title: ['اكتب العنوان.', 'Enter a title.'], question: ['اكتب السؤال.', 'Enter the question.'],
};
export const say = (e) => { const w = WORDS[e.code]; if (!w && !e.code) console.error(e); return (w ? T(...w) : T('راجع البيانات وحاول مرة أخرى.', 'Check the details and try again.')) + (e.detail ? ` (${e.detail})` : ''); };
