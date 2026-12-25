// Finds a person by a name typed in the other alphabet: "مروة" finds Marwa, "Nour" finds نور.
const V = "[aeiou'’ -]*";
const SOUND = {
  ب: 'b+|p+',
  ت: 't+h?',
  ث: 'th|s+|t+',
  ج: 'g+|j+|dj',
  ح: 'h+',
  خ: 'kh|k+',
  د: 'd+',
  ذ: 'z+|dh|th|d+',
  ر: 'r+',
  ز: 'z+|s+',
  س: 's+|c',
  ش: 'sh|ch|s+',
  ص: 's+',
  ض: 'd+h?',
  ط: 't+',
  ظ: 'z+|dh|d+',
  غ: 'gh|g+',
  ف: 'f+|ph|v+',
  ق: 'q+|k+|c|g+',
  ك: 'k+|c',
  ل: 'l+',
  م: 'm+',
  ن: 'n+',
  ه: 'h+',
  و: 'w|v|[ou]+',
  ي: 'y|j|[iea]+',
};
const plain = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[._]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const arabic = (s) => /[\u0621-\u064A]/.test(s);
/** An Arabic name as the ways it is written in Latin letters. */
function latin(word) {
  return [...word]
    .map((c, i, all) =>
      c === ' ' || c === '-'
        ? V
        : c === 'ء'
          ? ''
          : c === 'ا' || c === 'ع'
            ? i === 0
              ? '[aeiou]+'
              : V
            : c === 'ة' || (c === 'ه' && i === all.length - 1 && i > 1)
              ? `${V}[ht]?`
              : `(?:${SOUND[c] || '.'})${V}`,
    )
    .join('');
}
/** 0 when q is not this person, 1 when a part of the name starts with it, 2 when it is a whole part of the name. */
export function nameHit(name, q) {
  const n = plain(name),
    k = plain(q);
  if (!n || !k) return 0;
  const parts = [n, ...n.split(/[ -]/)];
  if (arabic(n) === arabic(k)) {
    const a = n.replace(/ة/g, 'ه'),
      b = k.replace(/ة/g, 'ه');
    return a === b || a.split(/[ -]/).includes(b) ? 2 : ` ${a}`.includes(` ${b}`) || a.includes(`-${b}`) ? 1 : 0;
  }
  if (arabic(k)) {
    const p = latin(k);
    return new RegExp(`(?:^|[ -])${p}(?:$|[ -])`).test(n) ? 2 : k.length > 1 && new RegExp(`(?:^|[ -])${p}`).test(n) ? 1 : 0;
  }
  return parts.some((w) => arabic(w) && new RegExp(`^${latin(w)}$`).test(k)) ? 2 : 0;
}
/** The one person that q means best, or nothing. */
export const whoIs = (people, q) => people.find((u) => nameHit(u.name, q) === 2) || people.find((u) => nameHit(u.name, q) === 1);
/** What people call someone: the first name, and both words of names like عبد الرحمن or Abu Bakr. */
export function firstName(name) {
  const [a = '', b] = String(name ?? '')
    .trim()
    .split(/\s+/);
  return b && /^(عبد|أبو|ابو|أم|ام|abd|abdel|abdul|abu|abo|umm?)$/i.test(a) ? `${a} ${b}` : a;
}
