// A page body wherever it is shown: the page itself, a page opened at the side, a synced block, an old version, a template.
import { useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { Awareness } from 'y-protocols/awareness'
import { prosemirrorToYXmlFragment } from 'y-prosemirror'
import { schema, type J } from '../../../shared/schema.ts'
import { closeDoc, openDoc, type Doc } from '../live.ts'
import { S, useT } from '../store.ts'
import { Ed } from './ed.ts'
import { newBlk } from './pm.ts'
import { Portals } from './blocks.tsx'
import { Bar, dupBlocks, LinkTip, Suggest } from './menus.tsx'
import { Handle } from './handle.tsx'
import { Phone } from './phone.tsx'

const PAL = ['#d9572b', '#3f8f6d', '#4a7fd6', '#9a5fc7', '#c9862a', '#c2517f', '#2f94a3', '#7a8a3a']
const colorOf = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PAL[h % PAL.length] }
export interface BodyP { id: string; edit: boolean; /** What is written becomes a suggestion. */ offer?: boolean; /** This person can write in no other way. */ only?: boolean; comment?: boolean; nested?: Ed | null; dir?: 'rtl' | 'ltr' | 'auto'; json?: J; tint?: { ins: string[]; del: string[] }; onEd?: (ed: Ed | null) => void }

export function Body({ id, edit, offer, only, comment, nested, dir, json, tint, onEd }: BodyP) {
  const host = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null)
  const [d, setD] = useState<Doc | null>(null)
  const [ed, setEd] = useState<Ed | null>(null)
  const [gen, setGen] = useState(0)
  useT('doc:' + id)
  useEffect(() => { if (json) return; const x = openDoc(id); setD(x); return () => { setD(null); closeDoc(x) } }, [id, gen, !json])
  // When the server refused a change, what is on screen is no longer the page: it is opened again.
  useEffect(() => { if (d?.denied) { const t = setTimeout(() => setGen((n) => n + 1), 30); return () => clearTimeout(t) } }, [d?.denied])
  const ready = json ? true : !!d?.synced && !d.denied
  useEffect(() => {
    if (!ready || !host.current) return
    if (d && S.me?.id) d.aw.setLocalStateField('user', { id: S.me.id, name: S.me.name, color: S.me.color || colorOf(S.me.id) })
    const e = new Ed(host.current, { id, d, json, edit: edit && !json, offer: offer && !json, only, comment: comment && !json, nested, dir, tint })
    e.dup = (ids) => dupBlocks(e, ids)
    setEd(e); onEd?.(e)
    return () => { onEd?.(null); setEd(null); e.destroy() }
  }, [ready, d, json, id])
  useEffect(() => { ed?.set({ edit: edit && !json, offer: offer && !json, only, comment: comment && !json, dir }) }, [ed, edit, offer, only, comment, dir])
  return <div ref={wrap} className="body-w">
    {!ready && <div className="skel" aria-hidden><i /><i /><i /><i /></div>}
    <div ref={host} />
    {ed && <><Portals ed={ed} />{!json && <><Bar ed={ed} />{S.me?.id && <Handle ed={ed} wrap={wrap} />}{edit && <><Suggest ed={ed} /><Phone ed={ed} /></>}<LinkTip ed={ed} /></>}</>}
  </div>
}
/** A small body of its own that is not a page: what a button puts in, for example. Files still belong to the page it is for. */
export function LocalBody({ page, blocks, set }: { page: string; blocks: J[]; set: (b: J[]) => void }) {
  const host = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null), [ed, setEd] = useState<Ed | null>(null), put = useRef(set)
  put.current = set
  useEffect(() => {
    const doc = new Y.Doc(), first = blocks.length ? blocks.map((b) => schema.nodeFromJSON(b)) : [newBlk()]
    prosemirrorToYXmlFragment(schema.nodes.doc.create(null, first), doc.getXmlFragment('body'))
    const e = new Ed(host.current!, { id: page, d: { id: page, doc, aw: new Awareness(doc), synced: true, denied: false } as unknown as Doc, edit: true, local: true })
    e.dup = (ids) => dupBlocks(e, ids)
    const off = e.on('doc', () => { const l = (e.json().content || []) as J[]; put.current(e.state.doc.textContent || l.length > 1 || l[0]?.type !== 'blk' || l[0]?.attrs?.t !== 'p' ? l : []) })
    setEd(e)
    return () => { off(); e.destroy(); doc.destroy() }
  }, [])
  return <div ref={wrap} className="body-w local"><div ref={host} />{ed && <><Portals ed={ed} /><Bar ed={ed} /><Suggest ed={ed} /><LinkTip ed={ed} /></>}</div>
}
