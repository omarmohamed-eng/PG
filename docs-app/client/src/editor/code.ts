// Colours for code blocks. The colouring library is fetched the first time a page has code in it.
import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'

let hl: any = null
let asked = false
const views = new Set<EditorView>()
const key = new PluginKey<DecorationSet>('code')
const load = () => { if (asked) return; asked = true; import('highlight.js/lib/common').then((m) => { hl = m.default; cache.clear(); for (const v of views) v.dispatch(v.state.tr.setMeta(key, 1)) }).catch(() => { asked = false }) }
export const LANGS: [string, string][] = [['plain', 'Plain text'], ['bash', 'Bash'], ['c', 'C'], ['cpp', 'C++'], ['csharp', 'C#'], ['css', 'CSS'], ['diff', 'Diff'], ['go', 'Go'], ['graphql', 'GraphQL'], ['html', 'HTML (live)'], ['ini', 'INI / TOML'], ['java', 'Java'], ['javascript', 'JavaScript'], ['json', 'JSON'], ['kotlin', 'Kotlin'], ['less', 'Less'], ['lua', 'Lua'], ['makefile', 'Makefile'], ['markdown', 'Markdown'], ['mermaid', 'Mermaid'], ['objectivec', 'Objective-C'], ['perl', 'Perl'], ['php', 'PHP'], ['python', 'Python'], ['r', 'R'], ['ruby', 'Ruby'], ['rust', 'Rust'], ['scss', 'SCSS'], ['sql', 'SQL'], ['swift', 'Swift'], ['typescript', 'TypeScript'], ['vbnet', 'VB.NET'], ['wasm', 'WebAssembly'], ['xml', 'XML'], ['yaml', 'YAML']]

type Part = [from: number, to: number, cls: string]
const cache = new Map<string, Part[]>()
function parts(text: string, lang: string): Part[] {
  const k = lang + '\u0000' + text
  const had = cache.get(k)
  if (had) return had
  const out: Part[] = []
  const l = lang === 'html' ? 'xml' : lang
  if (hl?.getLanguage(l) && text.length < 60000) {
    const html: string = hl.highlight(text, { language: l, ignoreIllegals: true }).value
    let at = 0
    const st: [string, number][] = []
    for (const m of html.matchAll(/<span class="([^"]*)">|<\/span>|&(?:amp|lt|gt|quot|#x27|#39);|[^<&]+|[<&]/g)) {
      if (m[1] != null) st.push([m[1], at]); else if (m[0] === '</span>') { const [c, f] = st.pop()!; if (at > f) out.push([f, at, c]) } else at += m[0][0] === '&' && m[0].length > 1 ? 1 : m[0].length
    }
  }
  if (cache.size > 200) cache.clear()
  cache.set(k, out)
  return out
}
function draw(doc: Node): DecorationSet {
  const ds: Decoration[] = []
  doc.descendants((n, pos) => {
    if (n.type.name === 'pre') { if (n.attrs.lang !== 'plain' && n.attrs.lang !== 'mermaid') { load(); for (const [a, b, c] of parts(n.textContent, n.attrs.lang)) ds.push(Decoration.inline(pos + 1 + a, pos + 1 + b, { class: c })) } return false }
    return !n.isTextblock
  })
  return DecorationSet.create(doc, ds)
}
export const hljsPlugin = () => new Plugin<DecorationSet>({
  key,
  state: {
    init: (_c, s) => draw(s.doc),
    apply(tr, old, was) {
      if (tr.getMeta(key)) return draw(tr.doc)
      if (!tr.docChanged) return old
      const $f = tr.selection.$from, $w = was.selection.$from
      // Typing outside code only shifts the colours along.
      return $f.parent.type.name === 'pre' || $w.parent.type.name === 'pre' || tr.steps.length > 1 || tr.getMeta('y-sync$') ? draw(tr.doc) : old.map(tr.mapping, tr.doc)
    },
  },
  props: { decorations: (s) => key.getState(s) },
  view: (v) => { views.add(v); return { destroy: () => { views.delete(v) } } },
})
export async function hljs() { load(); return hl }
