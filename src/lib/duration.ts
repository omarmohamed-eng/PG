/**
 * Shared Arabic/English duration parser.
 *
 * Distinguishes four outcomes so callers never confuse "nothing entered" with "zero":
 *   - blank:   null/undefined/whitespace-only
 *   - invalid: text that could not be understood (raw value is kept for review)
 *   - zero:    a genuine zero ("0", "0h", "صفر")
 *   - ok:      a positive number of minutes
 */
export type DurationStatus = 'blank' | 'invalid' | 'zero' | 'ok';

export interface DurationResult {
  status: DurationStatus;
  minutes: number | null;
  raw: string | null;
  /** Non-fatal notes, e.g. assumed units. Shown in Data Review. */
  notes: string[];
}

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

/** Normalises Arabic letter variants so dictionary lookups are spelling-tolerant. */
export function normalizeArabic(s: string): string {
  return s
    .replace(/[ً-ٰٟـ]/g, '') // diacritics + tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

export function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS[d] ?? d).replace(/٫/g, '.').replace(/٬/g, '');
}

// Number words (keys are normalised with normalizeArabic). Egyptian + MSA spellings.
const NUMBER_WORDS: Record<string, number> = {
  'صفر': 0, 'zero': 0,
  'واحد': 1, 'واحده': 1, 'one': 1, 'an': 1, 'a': 1,
  'اتنين': 2, 'اثنين': 2, 'اثنان': 2, 'two': 2,
  'تلاته': 3, 'ثلاثه': 3, 'تلات': 3, 'ثلاث': 3, 'three': 3,
  'اربعه': 4, 'اربع': 4, 'four': 4,
  'خمسه': 5, 'خمس': 5, 'five': 5,
  'سته': 6, 'ست': 6, 'six': 6,
  'سبعه': 7, 'سبع': 7, 'seven': 7,
  'تمانيه': 8, 'ثمانيه': 8, 'تمن': 8, 'ثمان': 8, 'ثماني': 8, 'eight': 8,
  'تسعه': 9, 'تسع': 9, 'nine': 9,
  'عشره': 10, 'عشر': 10, 'ten': 10,
  'حداشر': 11, 'احدعشر': 11, 'eleven': 11,
  'اتناشر': 12, 'اثناعشر': 12, 'twelve': 12,
  'خمستاشر': 15, 'خمسطاشر': 15, 'fifteen': 15,
  'عشرين': 20, 'عشرون': 20, 'twenty': 20,
  'تلاتين': 30, 'ثلاثين': 30, 'ثلاثون': 30, 'thirty': 30,
  'اربعين': 40, 'اربعون': 40, 'forty': 40,
  'خمسين': 50, 'خمسون': 50, 'fifty': 50,
  'ستين': 60, 'ستون': 60, 'sixty': 60,
  'سبعين': 70, 'سبعون': 70, 'seventy': 70,
  'تمانين': 80, 'ثمانين': 80, 'ثمانون': 80, 'eighty': 80,
  'تسعين': 90, 'تسعون': 90, 'ninety': 90,
  'ميه': 100, 'مايه': 100, 'ميت': 100, 'مئه': 100, 'hundred': 100,
};

const FRACTION_WORDS: Record<string, number> = {
  'ربع': 0.25, 'quarter': 0.25,
  'نص': 0.5, 'نصف': 0.5, 'half': 0.5,
  'تلت': 1 / 3, 'ثلث': 1 / 3, 'third': 1 / 3,
};

// unit token -> [minutes per unit, implicit count] (implicit count for dual forms such as "ساعتين")
const UNIT_WORDS: Record<string, [number, number | null]> = {
  'h': [60, null], 'hr': [60, null], 'hrs': [60, null], 'hour': [60, null], 'hours': [60, null],
  'س': [60, null], 'ساعه': [60, null], 'ساعات': [60, null], 'ساعتين': [60, 2], 'ساعتان': [60, 2],
  'm': [1, null], 'min': [1, null], 'mins': [1, null], 'minute': [1, null], 'minutes': [1, null],
  'د': [1, null], 'دقيقه': [1, null], 'دقايق': [1, null], 'دقائق': [1, null], 'دقيقتين': [1, 2], 'دقيقتان': [1, 2], 'دقيقا': [1, null],
};

const CONNECTORS = new Set(['و', 'and', '&', '+', ',', '،']);
const MINUS = new Set(['الا', 'غير', 'less']);

function isKnownWord(w: string): boolean {
  return w in NUMBER_WORDS || w in FRACTION_WORDS || w in UNIT_WORDS || MINUS.has(w);
}

function tokenize(input: string): string[] {
  let s = normalizeArabic(normalizeDigits(input)).toLowerCase();
  s = s.replace(/(\d),(\d)/g, '$1.$2'); // decimal comma: 3,25 -> 3.25
  s = s.replace(/[()]/g, ' ');
  s = s.replace(/(\d)([^\d\s.])/g, '$1 $2').replace(/([^\d\s.])(\d)/g, '$1 $2');
  s = s.replace(/[،,&+]/g, ' , ');
  const raw = s.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const t of raw) {
    // split Arabic conjunction prefix: "ونص" -> "و" "نص"
    if (t.length > 1 && t.startsWith('و') && !isKnownWord(t) && isKnownWord(t.slice(1))) {
      out.push('و', t.slice(1));
    } else if (t.length > 1 && t.startsWith('ب') && t.slice(1) in UNIT_WORDS) {
      out.push(t.slice(1));
    } else {
      out.push(t.replace(/\.$/, ''));
    }
  }
  return out.filter((t) => t.length > 0);
}

const round = (n: number) => Math.round(n);

export type BareUnit = 'auto' | 'minutes' | 'hours';

/** `bare` decides what a number without a unit means ('auto': up to 24 = hours, else minutes). */
export function parseDuration(value: string | null | undefined, bare: BareUnit = 'auto'): DurationResult {
  const raw = value === undefined ? null : value;
  if (raw === null || raw.trim() === '') return { status: 'blank', minutes: null, raw, notes: [] };
  const notes: string[] = [];
  const cleaned = normalizeDigits(raw).trim();

  // "around 30 mins", "~45 min", "حوالي 20 دقيقة": the approximation word says nothing about the number
  const approx = /^\s*(?:around|about|approx(?:imately)?\.?|almost|nearly|roughly|~|≈|تقريبا|تقريباً|حوالي|حوالى)\s*(?=\S)/i.exec(raw);
  if (approx) { const r = parseDuration(raw.slice(approx[0].length), bare); return { ...r, raw, notes: r.status === 'ok' || r.status === 'zero' ? [...r.notes, 'approximate value as written'] : r.notes }; }
  // h:mm, also written "2:23 Hours"
  const hm = /^(\d{1,3}):(\d{2})(?:\s*(?:h|hr|hrs|hours?|ساعه|ساعة|ساعات))?$/i.exec(cleaned);
  if (hm) {
    const minutes = Number(hm[1]) * 60 + Number(hm[2]);
    return finish(minutes, raw, notes);
  }

  const tokens = tokenize(raw);
  let total = 0;
  let pending: number | null = null;
  let lastUnit: number | null = null;
  let sawUnit = false;
  let minus = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as string;
    const next = tokens[i + 1];
    if (CONNECTORS.has(t)) continue;
    if (MINUS.has(t)) { minus = true; continue; }
    if (/^\d+(\.\d+)?$/.test(t) || /^\.\d+$/.test(t)) {
      pending = (pending ?? 0) + Number(t);
      continue;
    }
    if (t in NUMBER_WORDS) {
      pending = (pending ?? 0) + (NUMBER_WORDS[t] as number);
      continue;
    }
    if (t in FRACTION_WORDS) {
      const f = FRACTION_WORDS[t] as number;
      const nextIsUnit = next !== undefined && next in UNIT_WORDS;
      if (pending === null && lastUnit !== null && !nextIsUnit) {
        // "ساعة ونص" / "ساعة الا ربع": fraction of the previous unit
        total += (minus ? -f : f) * lastUnit;
        minus = false;
      } else {
        pending = (pending ?? 0) + f;
      }
      continue;
    }
    if (t in UNIT_WORDS) {
      const [perUnit, implicit] = UNIT_WORDS[t] as [number, number | null];
      const count = implicit ?? pending ?? 1;
      if (implicit !== null && pending !== null) total += pending * perUnit; // "2 ساعتين" is odd; keep both
      total += count * perUnit;
      pending = null;
      lastUnit = perUnit;
      sawUnit = true;
      continue;
    }
    return { status: 'invalid', minutes: null, raw, notes: [`unrecognised token "${t}"`] };
  }

  if (pending !== null) {
    if (!sawUnit) {
      if (bare === 'minutes' || (bare === 'auto' && pending > 24)) { total += pending; notes.push('unit not given: assumed minutes'); }
      else { total += pending * 60; notes.push('unit not given: assumed hours'); }
    } else if (lastUnit === 60) {
      total += pending; notes.push('trailing number after hours: assumed minutes');
    } else {
      return { status: 'invalid', minutes: null, raw, notes: ['trailing number without unit'] };
    }
  } else if (!sawUnit) {
    return { status: 'invalid', minutes: null, raw, notes: ['no number or unit found'] };
  }
  if (total < 0) return { status: 'invalid', minutes: null, raw, notes: ['negative duration'] };
  return finish(total, raw, notes);
}

function finish(minutes: number, raw: string, notes: string[]): DurationResult {
  const m = round(minutes);
  if (m > 24 * 60) notes.push('longer than 24 hours');
  return { status: m === 0 ? 'zero' : 'ok', minutes: m, raw, notes };
}

export function formatMinutes(min: number | null | undefined, lang: 'en' | 'ar' = 'en'): string {
  if (min === null || min === undefined) return '—';
  const sign = min < 0 ? '-' : '';
  const a = Math.abs(Math.round(min));
  const h = Math.floor(a / 60);
  const m = a % 60;
  if (lang === 'ar') return `${sign}${h}س ${String(m).padStart(2, '0')}د`;
  return `${sign}${h}h ${String(m).padStart(2, '0')}m`;
}
