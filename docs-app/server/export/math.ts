// Equations for Word: from the MathML that KaTeX makes to the form Word can edit.
import katex from 'katex'
import { parseFragment } from 'parse5'

type El = { nodeName: string; tagName?: string; childNodes?: El[]; value?: string; attrs?: { name: string; value: string }[] }
const x = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
const kids = (e: El) => (e.childNodes || []).filter((k) => k.tagName)
const text = (e: El): string => (e.childNodes || []).map((k) => (k.nodeName === '#text' ? k.value || '' : text(k))).join('')
const at = (e: El, n: string) => e.attrs?.find((a) => a.name === n)?.value
const run = (t: string, plain = false) => (t ? `<m:r>${plain ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${x(t)}</m:t></m:r>` : '')
const part = (n: string, e?: El) => `<m:${n}>${e ? go(e) : ''}</m:${n}>`
const BIG = /^[∑∏∐∫∬∭∮⋃⋂⨁⨂⋁⋀]$/
const row = (l: El[]): string => {
  let out = ''
  for (let i = 0; i < l.length; i++) {
    const e = l[i], t = e.tagName!, k = kids(e), base = k[0] && ['msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover'].includes(t) ? text(k[0]).trim() : ''
    // A sum or an integral takes in what follows it.
    if (BIG.test(base) || (t === 'mo' && BIG.test(text(e).trim()))) {
      const sub = t === 'msub' || t === 'munder' || t === 'msubsup' || t === 'munderover' ? k[1] : undefined, sup = t === 'msup' || t === 'mover' ? k[1] : t === 'msubsup' || t === 'munderover' ? k[2] : undefined
      const next = l[i + 1]?.tagName === 'mo' && !text(l[i + 1]).trim() ? l[++i + 1] : l[i + 1]
      if (next) i++
      out += `<m:nary><m:naryPr><m:chr m:val="${x(base || text(e).trim())}"/><m:limLoc m:val="${t.startsWith('munder') || t === 'mover' ? 'undOvr' : 'subSup'}"/>${sub ? '' : '<m:subHide m:val="1"/>'}${sup ? '' : '<m:supHide m:val="1"/>'}</m:naryPr>${part('sub', sub)}${part('sup', sup)}<m:e>${next ? go(next) : ''}</m:e></m:nary>`
      continue
    }
    out += go(e)
  }
  return out
}
function go(e: El): string {
  const k = kids(e)
  switch (e.tagName) {
    case 'mi': return run(text(e), text(e).length > 1 || at(e, 'mathvariant') === 'normal')
    case 'mn': return run(text(e))
    case 'mo': return run(text(e).replace(/[\u2061-\u2064]/g, ''))
    case 'mtext': return run(text(e), true)
    case 'mspace': return ''
    case 'mfrac': return `<m:f>${at(e, 'linethickness') === '0px' ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${part('num', k[0])}${part('den', k[1])}</m:f>`
    case 'msup': return `<m:sSup>${part('e', k[0])}${part('sup', k[1])}</m:sSup>`
    case 'msub': return `<m:sSub>${part('e', k[0])}${part('sub', k[1])}</m:sSub>`
    case 'msubsup': return `<m:sSubSup>${part('e', k[0])}${part('sub', k[1])}${part('sup', k[2])}</m:sSubSup>`
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${row(k)}</m:e></m:rad>`
    case 'mroot': return `<m:rad>${part('deg', k[1])}${part('e', k[0])}</m:rad>`
    case 'munder': return `<m:limLow>${part('e', k[0])}${part('lim', k[1])}</m:limLow>`
    case 'mover': { const t = text(k[1] || e).trim(); return /^[ˉ¯‾^ˆ~˜˙¨→⃗]$/.test(t) ? `<m:acc><m:accPr><m:chr m:val="${({ '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '˙': '\u0307', '¨': '\u0308', '→': '\u20d7', '⃗': '\u20d7' } as any)[t] || '\u0305'}"/></m:accPr>${part('e', k[0])}</m:acc>` : `<m:limUpp>${part('e', k[0])}${part('lim', k[1])}</m:limUpp>` }
    case 'munderover': return `<m:limUpp><m:e><m:limLow>${part('e', k[0])}${part('lim', k[1])}</m:limLow></m:e>${part('lim', k[2])}</m:limUpp>`
    case 'mtable': return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${Math.max(1, ...k.map((r) => kids(r).length))}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>${k.map((r) => `<m:mr>${kids(r).map((c) => `<m:e>${row(kids(c))}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`
    case 'annotation': return ''
    default: return row(k) || (k.length ? '' : run(text(e)))
  }
}
export function omml(t: string): string {
  try { return `<m:oMath>${go(parseFragment(katex.renderToString(t, { output: 'mathml', throwOnError: true, strict: 'ignore', trust: false })) as any)}</m:oMath>` } catch { return `<m:oMath>${run(t, true)}</m:oMath>` }
}
