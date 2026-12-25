// Every sentence is written twice, side by side, so neither language is ever missing one.
import { SITE } from './sitecfg.ts'

export type Lang = 'ar' | 'en'
const saved = (() => { try { return localStorage.getItem('lang') } catch { return null } })()
export let lang: Lang = SITE?.lang ? SITE.lang : saved === 'en' || saved === 'ar' ? saved : (navigator.language || '').startsWith('en') ? 'en' : 'ar'
export const L = (ar: string, en: string) => (lang === 'ar' ? ar : en)
export const rtl = () => lang === 'ar'
export function setLang(l: Lang, reload = true) {
  const was = lang
  lang = l
  if (!SITE) try { localStorage.setItem('lang', l) } catch { /* private window */ }
  document.documentElement.lang = l
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'
  if (reload && was !== l) location.reload()
}
setLang(lang, false)

/** "3 pages" with the right Arabic form for the number. */
export function count(n: number, ar: [one: string, two: string, few: string, many: string], en: [string, string]): string {
  if (lang === 'en') return `${n.toLocaleString('en')} ${n === 1 ? en[0] : en[1]}`
  const r = n % 100
  if (n === 1) return ar[0]
  if (n === 2) return ar[1]
  return `${n.toLocaleString('en')} ${r >= 3 && r <= 10 ? ar[2] : ar[3]}`
}
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 50) return L('دلوقتي', 'just now')
  const m = Math.round(s / 60)
  if (m < 60) return lang === 'ar' ? (m === 1 ? 'من دقيقة' : m === 2 ? 'من دقيقتين' : m <= 10 ? `من ${m} دقايق` : `من ${m} دقيقة`) : `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return lang === 'ar' ? (h === 1 ? 'من ساعة' : h === 2 ? 'من ساعتين' : h <= 10 ? `من ${h} ساعات` : `من ${h} ساعة`) : `${h}h ago`
  const d = Math.round(h / 24)
  if (d < 7) return lang === 'ar' ? (d === 1 ? 'امبارح' : d === 2 ? 'من يومين' : `من ${d} أيام`) : d === 1 ? 'yesterday' : `${d}d ago`
  const x = new Date(t)
  return x.toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', ...(x.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) })
}
export const when = (t: number) => new Date(t).toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
export const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`)

const ERR: Record<string, [string, string]> = {
  sign_in: ['محتاج تسجل دخول الأول.', 'Please sign in first.'], wrong_login: ['الإيميل أو الباسورد مش صح.', 'Wrong email or password.'], slow_down: ['محاولات كتير ورا بعض. استنى شوية وجرب تاني.', 'Too many tries. Wait a little and try again.'],
  no_access: ['ماعندكش صلاحية للصفحة دي.', 'You do not have access to this.'], need_content: ['صلاحيتك هنا للقراءة بس.', 'You can only read here.'], need_edit: ['محتاج صلاحية تعديل عشان تعمل كده.', 'You need edit access for this.'], need_full: ['محتاج صلاحية كاملة على الصفحة عشان تعمل كده.', 'You need full access for this.'], need_comment: ['محتاج صلاحية تعليق على الأقل.', 'You need at least comment access.'], need_admin: ['الخطوة دي لمديري مساحة العمل بس.', 'Only workspace admins can do this.'], need_owner: ['الخطوة دي لمالك مساحة العمل بس.', 'Only the workspace owner can do this.'], need_member: ['الخطوة دي لأعضاء مساحة العمل بس.', 'Only workspace members can do this.'],
  locked: ['الصفحة مقفولة. افتح القفل الأول من قائمة الصفحة.', 'This page is locked. Unlock it from the page menu first.'], not_found: ['مش لاقيين الحاجة دي. ممكن تكون اتمسحت.', 'We could not find this. It may have been deleted.'], fixed_column: ['العمود ده مش مسموح لك تعدله.', 'You cannot change this column.'], last_view: ['لازم يفضل عرض واحد على الأقل.', 'At least one view has to stay.'], same_name: ['فيه عمود بنفس الاسم.', 'Another column has this name.'],
  inside_itself: ['ماينفعش تنقل الصفحة جوه نفسها.', 'A page cannot go inside itself.'], bad_invite: ['الدعوة دي خلصت أو مش صحيحة. اطلب دعوة جديدة.', 'This invitation has expired or is not valid. Ask for a new one.'], short_password: ['الباسورد لازم 8 حروف على الأقل.', 'The password needs at least 8 characters.'], wrong_password: ['الباسورد الحالي مش صح.', 'The current password is not right.'], bad_email: ['الإيميل مش مكتوب صح.', 'That email does not look right.'], wrong_domain: ['الإيميل ده مش من الدومينات المسموحة.', 'This email is not from an allowed domain.'],
  file_too_big: ['الملف أكبر من المسموح.', 'The file is too big.'], too_big: ['البيانات أكبر من المسموح.', 'That is too much data at once.'], too_many: ['العدد أكبر من المسموح في مرة واحدة.', 'That is too many at once.'], slug_taken: ['العنوان ده مستخدم لصفحة تانية.', 'Another page uses this address.'], not_allowed: ['مدير مساحة العمل قافل الاختيار ده.', 'A workspace admin has turned this off.'], no_guests: ['إضافة ضيوف مقفولة في مساحة العمل.', 'Guests are turned off in this workspace.'], last_owner: ['لازم يفضل مالك واحد على الأقل.', 'At least one owner has to stay.'],
  mail_not_set_up: ['الإيميل مش متظبط لسه في إعدادات مساحة العمل.', 'Email is not set up in workspace settings yet.'], maker_lost_access: ['صاحب الأتمتة مابقاش عنده صلاحية على الجدول.', 'The person who made this automation no longer has access.'], no_email: ['مفيش إيميل صحيح يتبعت له.', 'There is no valid email to send to.'], every_alone: ['الموعد المتكرر لازم يبقى لوحده من غير شروط تانية.', 'A repeating time cannot be combined with other triggers.'], every_no_set: ['الموعد المتكرر مالوش صفحة معينة، استخدم "عدّل صفحات في جدول".', 'A repeating time has no page of its own. Use "Edit pages in" instead.'],
  offline: ['مفيش اتصال بالسيرفر دلوقتي.', 'Cannot reach the server right now.'], server: ['حصلت مشكلة في السيرفر. جرب تاني.', 'Something went wrong on the server. Try again.'], bad_url: ['اللينك مش صحيح.', 'That link is not valid.'], blocked_address: ['العنوان ده مش مسموح نتصل بيه.', 'We cannot connect to that address.'], no_such_address: ['العنوان ده مش موجود.', 'That address does not exist.'],
  tasks_off: ['DigiTell Tasks مش متوصل بالبرنامج لسه.', 'DigiTell Tasks is not connected yet.'], tasks_no_key: ['حط مفتاح DigiTell Tasks بتاعك من الإعدادات، الربط.', 'Add your DigiTell Tasks key under Settings, Connections.'], tasks_bad_key: ['مفتاح DigiTell Tasks مش صحيح.', 'The DigiTell Tasks key is not valid.'], tasks_down: ['DigiTell Tasks مش بيرد دلوقتي.', 'DigiTell Tasks is not answering right now.'], tasks_failed: ['DigiTell Tasks رفض الطلب.', 'DigiTell Tasks refused the request.'],
  ai_off: ['المساعد الذكي محتاج مفتاح من إعدادات مساحة العمل.', 'The AI assistant needs a key in workspace settings.'], ai_failed: ['المساعد الذكي مردش. جرب تاني.', 'The AI assistant did not answer. Try again.'], bad_file: ['الملف ده مش مفهوم. اتأكد إنه الملف اللي Notion نزّله.', 'We could not read this file. Check that it is the one Notion exported.'], notion_key: ['مفتاح Notion مش صحيح.', 'The Notion key is not valid.'], notion_empty: ['المفتاح ده مش شايف أي صفحة. وصّله بالصفحات من Notion الأول.', 'This key cannot see any page. Connect it to pages in Notion first.'],
  bad_zip: ['الملف المضغوط ناقص أو تالف. نزّله تاني وجرب.', 'This zip file is incomplete or damaged. Download it again and retry.'], zip_locked: ['الملف المضغوط عليه باسورد. فكّه الأول وارفع اللي جواه.', 'This zip file has a password. Unpack it first and upload what is inside.'], nothing_inside: ['مالقيناش جوه الملف صفحات أو جداول نقدر نقراها.', 'We found no pages or tables we can read in this file.'], unreadable: ['ماقدرناش نقرا الملف ده. ممكن يكون تالف أو عليه باسورد.', 'We could not read this file. It may be damaged or have a password.'], bad_xlsx: ['ماقدرناش نقرا ملف Excel ده. ممكن يكون تالف أو عليه باسورد.', 'We could not read this Excel file. It may be damaged or have a password.'],
  notion_rights: ['المفتاح ده مش مسموح له يقرا المحتوى. اعمل مفتاح جديد وسيب صلاحية القراءة شغالة.', 'This key is not allowed to read content. Make a new one with reading turned on.'], notion_missing: ['الصفحة دي مش متاحة للمفتاح ده في Notion.', 'This key cannot open that page in Notion.'], notion_down: ['Notion مش بيرد دلوقتي. جرب كمان شوية.', 'Notion is not answering right now. Try again in a while.'],
  stopped: ['وقّفت الاستيراد، وماتضافتش أي حاجة.', 'You stopped the import. Nothing was added.'], need_table: ['الملف ده مافيهوش جدول. محتاجين ملف Excel أو CSV.', 'There is no table in this file. An Excel or CSV file is needed.'], busy: ['فيه خطوة لسه شغالة. استنى لحظة وجرب تاني.', 'Another step is still running. Wait a moment and try again.'],
  no_export: ['التنزيل مقفول هنا من إعدادات مساحة العمل أو فريق العمل.', 'Exporting is turned off here in the workspace or team settings.'], export_busy: ['فيه ملف تاني لسه بيتجهز. استنى لحظة وجرب تاني.', 'Another file is still being prepared. Wait a moment and try again.'], export_long: ['الصفحات كتير على ملف واحد. نزّلها HTML، أو من غير الصفحات اللي جواها.', 'That is too many pages for one document. Export as HTML, or without the pages inside.'],
  wrong_pass: ['الباسورد مش صح.', 'That password is not right.'], bad_host: ['اكتب الدومين لوحده، زي help.example.com.', 'Enter just the domain, like help.example.com.'], host_taken: ['الدومين ده مستخدم لموقع تاني.', 'Another site uses this domain.'], site_locked: ['الموقع ده محتاج باسورد.', 'This site needs a password.'],
  places_down: ['خدمة الخرايط مش بترد دلوقتي. جرب تاني، أو حط لينك خرايط جوجل.', 'The map service is not answering. Try again, or paste a Google Maps link.'],
  no_form: ['الفورم ده مش متاح. ممكن يكون اتقفل أو اللينك اتغير.', 'This form is not available. It may be closed, or the link may have changed.'], form_closed: ['الفورم اتقفل ومش بيستقبل ردود.', 'This form is closed.'], answer_needed: ['السؤال ده لازم يتجاوب.', 'This question needs an answer.'], bad_phone: ['رقم الموبايل مش مكتوب صح.', 'That phone number does not look right.'], bad_number: ['اكتب رقم هنا.', 'Enter a number here.'], too_long: ['الإجابة أطول من المسموح.', 'This answer is too long.'],
  oauth_no_client: ['مانعرفش البرنامج اللي بيطلب الربط ده.', 'The program asking for this is not known here.'], oauth_bad_redirect: ['عنوان الرجوع مش مطابق للي البرنامج مسجله، فوقفنا الربط لأمانك.', 'The return address does not match the one the program registered, so we stopped for your safety.'], api_off: ['مدير مساحة العمل قافل ربط البرامج.', 'An admin of this workspace turned connections off.'],
  wrong_code: ['كود التجهيز مش صح.', 'The setup code is not right.'], already_set_up: ['البرنامج متجهز بالفعل.', 'The app is already set up.'],
}
/** Formula errors, said plainly. */
const FERR: Record<string, [string, string]> = {
  circle: ['المعادلة بترجع لنفسها.', 'This formula refers to itself.'], incomplete: ['المعادلة ناقصة.', 'The formula is not finished.'], unclosed_text: ['نص ناقصه علامة " في الآخر.', 'A text is missing its closing ".'], not_number: ['محتاج رقم هنا.', 'A number is needed here.'], not_date: ['محتاج تاريخ هنا.', 'A date is needed here.'], not_page: ['محتاج صفحة هنا.', 'A page is needed here.'], prop_name: ['اكتب اسم العمود بين علامتين ".', 'Put the column name in quotes.'], bad_pattern: ['نمط البحث مش صحيح.', 'The search pattern is not valid.'], too_long: ['المعادلة أطول من اللازم.', 'The formula runs too long.'], failed: ['المعادلة فيها مشكلة.', 'Something is wrong in the formula.'],
}
export function errText(code: string): string {
  const e = ERR[code] || FERR[code]
  if (e) return L(e[0], e[1])
  const [k, v] = [code.split(':')[0], code.slice(code.indexOf(':') + 1)]
  if (k === 'no_prop') return L(`مفيش عمود اسمه "${v}".`, `There is no column named "${v}".`)
  if (k === 'unknown') return L(`"${v}" مش معروفة هنا.`, `"${v}" is not known here.`)
  if (k === 'no_function') return L(`مفيش دالة اسمها ${v}.`, `There is no function named ${v}.`)
  if (k === 'few_args') return L(`الدالة ${v} ناقصها قيم.`, `${v} needs more values.`)
  if (k === 'expected') return L(`متوقع ${v} هنا.`, `Expected ${v} here.`)
  if (k === 'unexpected' || k === 'bad_char') return L(`"${v}" في مكان غلط.`, `"${v}" does not belong here.`)
  if (code.startsWith('webhook_')) return L(`العنوان رد بخطأ ${code.slice(8)}.`, `The address answered with error ${code.slice(8)}.`)
  return L('حصلت مشكلة. جرب تاني.', 'Something went wrong. Try again.')
}
