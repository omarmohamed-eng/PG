const CUR: Record<string, [string, boolean?]> = {
  sar: ['ر.س', true], egp: ['ج.م', true], aed: ['د.إ', true], kwd: ['د.ك', true], qar: ['ر.ق', true], bhd: ['د.ب', true], omr: ['ر.ع', true], jod: ['د.أ', true],
  usd: ['$'], dollar: ['$'], eur: ['€'], euro: ['€'], gbp: ['£'], pound: ['£'], yen: ['¥'], jpy: ['¥'], cny: ['¥'], yuan: ['CN¥'], inr: ['₹'], rupee: ['₹'], try: ['₺'], lira: ['₺'],
  krw: ['₩'], won: ['₩'], rub: ['₽'], ruble: ['₽'], brl: ['R$'], real: ['R$'], cad: ['CA$'], canadian_dollar: ['CA$'], aud: ['A$'], australian_dollar: ['A$'], chf: ['CHF ', false], franc: ['CHF ', false],
  sek: ['kr', true], krona: ['kr', true], singapore_dollar: ['S$'], hong_kong_dollar: ['HK$'], riyal: ['ر.س', true], dirham: ['د.إ', true],
}
const CODE: Record<string, string> = { riyal: 'sar', dirham: 'aed' }
export const NUM_FORMATS: [string, string, string][] = [
  ['number', 'رقم', 'Number'], ['commas', 'رقم بفواصل', 'Number with commas'], ['percent', 'نسبة مئوية', 'Percent'],
  ['sar', 'ريال سعودي', 'Saudi riyal'], ['egp', 'جنيه مصري', 'Egyptian pound'], ['aed', 'درهم إماراتي', 'UAE dirham'], ['kwd', 'دينار كويتي', 'Kuwaiti dinar'],
  ['qar', 'ريال قطري', 'Qatari riyal'], ['bhd', 'دينار بحريني', 'Bahraini dinar'], ['omr', 'ريال عماني', 'Omani rial'],
  ['usd', 'دولار أمريكي', 'US dollar'], ['eur', 'يورو', 'Euro'], ['gbp', 'جنيه إسترليني', 'Pound sterling'], ['try', 'ليرة تركية', 'Turkish lira'], ['inr', 'روبية هندية', 'Indian rupee'],
]
const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export function fmtNumber(n: number | null | undefined, fmt = 'number', dec?: number, lang?: string): string {
  if (n == null || !Number.isFinite(n)) return ''
  if (fmt === 'number_with_commas') fmt = 'commas'
  const neg = n < 0
  let a = Math.abs(n)
  if (fmt === 'percent') a *= 100
  const cur = CUR[fmt]
  let s = dec != null ? a.toFixed(Math.max(0, Math.min(10, dec))) : cur && a % 1 ? a.toFixed(2) : String(+a.toFixed(fmt === 'percent' ? 2 : 8))
  if (s.includes('e')) s = a.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 8 })
  if (fmt !== 'number') {
    const [i, f] = s.split('.')
    s = group(i) + (f ? '.' + f : '')
  }
  if (fmt === 'percent') s += '%'
  // English text gets the code people know (SAR 1,200) rather than Arabic letters inside it.
  else if (cur) s = cur[1] ? (lang === 'en' && /[\u0600-\u06ff]/.test(cur[0]) ? `${(CODE[fmt] || fmt).toUpperCase()} ${s}` : `${s} ${cur[0]}`) : cur[0] + s
  return (neg ? '-' : '') + s
}
/** For the screen: keeps the minus sign on the left of the number inside Arabic text. */
export const showNumber = (n: number | null | undefined, fmt?: string, dec?: number, lang?: string) => (n != null && n < 0 ? '\u200e' : '') + fmtNumber(n, fmt, dec, lang)
export function parseNumber(s: string): number | null {
  const t = s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/[,،٬\s]/g, '')
  const m = /-?\d*\.?\d+(e[+-]?\d+)?/i.exec(t)
  if (!m) return null
  const n = Number(m[0])
  return Number.isFinite(n) ? (/%/.test(t) ? n / 100 : n) : null
}
