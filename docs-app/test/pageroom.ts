// A page opened through the live connection, the way the editor does it, for tests that write in one.
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror'
import { schema } from '../shared/schema.ts'
import { blockSelection, idKeeper } from '../client/src/editor/pm.ts'
import { suggest } from './suggested.ts'
import { nap, Y, type Person } from './kit.ts'

const frame = (id: string, k: number, b: Uint8Array) => { const i = Buffer.from(id); return Buffer.concat([Buffer.from([i.length]), i, Buffer.from([k]), b]) }
export type Open = Awaited<ReturnType<typeof open>>
export async function open(who: Person, id: string) {
  const doc = new Y.Doc(), said: any[] = []
  let denied = 0, synced = false
  const s = await who.live((m) => {
    if (!(m instanceof Uint8Array)) { said.push(m); if (m.t === 'joined') s.send(frame(id, 0, Y.encodeStateVector(doc))); return }
    const n = m[0], k = m[1 + n], b = m.subarray(2 + n)
    if (Buffer.from(m.subarray(1, 1 + n)).toString() !== id) return
    if (k === 1 || k === 2) { Y.applyUpdate(doc, b, 'net'); if (k === 1) synced = true }
    if (k === 0) s.send(frame(id, 1, Y.encodeStateAsUpdate(doc, b)))
    if (k === 4) denied++
  })
  doc.on('update', (u: Uint8Array, o: any) => { if (o !== 'net') s.send(frame(id, 2, u)) })
  s.send(JSON.stringify({ t: 'join', id }))
  for (let i = 0; i < 100 && !synced; i++) await nap(10)
  const node = (): Node => yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment('body'), schema)
  const write = (n: Node) => doc.transact(() => updateYFragment(doc, doc.getXmlFragment('body') as any, n, { mapping: new Map(), isOMark: new Map() } as any), 'here')
  const state = () => EditorState.create({ doc: node(), plugins: [blockSelection(), idKeeper(() => false)] })
  return {
    doc, said, node, write, close: () => s.close(), denied: () => denied,
    /** Sends what the editor would never send. */
    raw: (u: Uint8Array) => s.send(frame(id, 2, u)),
    /** Changes the page, as somebody who edits it. */
    edit: (...cs: Command[]) => { let st = state(); for (const c of cs) c(st, (tr) => { st = st.apply(tr) }); write(st.doc) },
    /** Changes it as somebody who only suggests, one step after the other. */
    suggest: (...cs: Command[]) => { let st = state(); for (const c of cs) { st = suggest(st, who.id, c); if (!st.doc.eq(node())) write(st.doc) } },
  }
}
/** Puts the caret behind the words, or around them. */
export const by = (words: string, around = false): Command => (s, d) => {
  let at = -1
  s.doc.descendants((n, p) => { if (at < 0 && n.isTextblock && n.textContent.includes(words)) { let i = 0; n.forEach((c, o) => { if (at < 0 && c.isText && c.text!.includes(words)) at = p + 1 + o + c.text!.indexOf(words); i += c.nodeSize }) } return at < 0 })
  if (at < 0) throw new Error('not on the page: ' + words)
  d?.(s.tr.setSelection(TextSelection.create(s.doc, around ? at : at + words.length, at + words.length)))
  return true
}
