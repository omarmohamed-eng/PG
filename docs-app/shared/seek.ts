// Words as people look for them: Arabic with or without its article, and with a slip of the finger. Everything here takes words that went through fold().

/** Words that only look as if they had the article, or are nothing without it. Cut short, they would be other words that stand on nearly every page. */
const WHOLE = new Set('الله والله بالله اللي اللذي الذي التي الذين الان والان للان اليه اليها اليهم الينا اليك والده والدي والدك والدها والدته والدتي والدتها والدين والديه عالمي عالميه عالميا عالمين بالغه بالغين بالكم بالكو'.split(' '))
/** A word without the Arabic article and the letters written onto it, so that "الرسايل", "وبالرسايل", "للرسايل" and "رسايل" are one word. */
export const stem = (w: string): string => (WHOLE.has(w) ? w : w.replace(/^(?:[وف]?[بكع]?ال|[وف]?لل)(?=[\u0621-\u064a]{2,}$)/, ''))
export const wordsOf = (s: string): string[] => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** A text for the index: as it is, followed by the words that also stand without their article. */
export function withStems(t: string): string {
  const more = new Set<string>()
  for (const w of wordsOf(t)) { const s = stem(w); if (s !== w) more.add(s) }
  return more.size ? t + '\n' + [...more].join(' ') : t
}
/** Whether a word of a page answers a word that is looked for, which may not be typed to its end. */
export function fits(has: string, w: string): boolean {
  if (has.startsWith(w)) return true
  const h = stem(has), s = stem(w)
  return h.startsWith(w) || (s.length > 2 ? h.startsWith(s) || has.startsWith(s) : h === s)
}
/** How many letters are missing, extra, wrong or swapped between two words. With "open" the first may still be on its way, so only as much of the second counts as fits best. Stops at "max". */
export function slips(a: string, b: string, open = false, max = 9): number {
  if (!open && Math.abs(a.length - b.length) > max) return max + 1
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const now = [i]
    for (let j = 1; j <= b.length; j++) {
      now[j] = Math.min(one[j] + 1, now[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) now[j] = Math.min(now[j], two[j - 2] + 1)
    }
    if (Math.min(...now) > max) return max + 1
    two = one; one = now
  }
  return open ? Math.min(...one) : one[b.length]
}
