// The map view: every page with a place is a pin. Pins that would touch are drawn as one, with their number.
import 'leaflet/dist/leaflet.css'
import * as Leaf from 'leaflet'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { computePosition, flip, offset, shift } from '@floating-ui/react'
import { LocateFixed, MapPinOff, MapPinPlus, Minus, Plus } from 'lucide-react'
import type { PlaceVal, Prop, Row } from '../../../shared/types.ts'
import { call } from '../api.ts'
import { local, setLocal, tryIt, UNTITLED } from '../store.ts'
import { L, lang } from '../i18n.ts'
import { ctx, FG, Ib, menu, PIcon, touch, type Item } from '../ui.tsx'
import { type Vw } from './core.tsx'
import { editCell } from './cells.tsx'
import { CardProps, CardCover, RowTitle, rowItems, toneOf } from './groups.tsx'
import { newProp } from './propmenu.tsx'
import { viewPop } from './settings.tsx'

type Pin = { r: Row; p: PlaceVal }
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const iconOf = (x: Vw, r: Row) => {
  const c = toneOf(x, r), i = r.icon
  return Leaf.divIcon({ className: 'pin', iconSize: [34, 42], iconAnchor: [17, 41], html: `<span style="--c:${c && c !== 'default' ? FG[c] : 'var(--acc)'}">${i?.t === 'emoji' ? `<i>${esc(i.v)}</i>` : i?.t === 'img' ? `<img src="${esc(i.v)}" alt="">` : '<b></b>'}</span>` })
}
/** Pins closer than a pin's width at this zoom stand together. */
function bunch(map: Leaf.Map, l: Pin[]): Pin[][] {
  const out: { at: Leaf.Point; l: Pin[] }[] = [], z = map.getZoom()
  for (const q of l) { const at = map.project([q.p.lat, q.p.lon], z), n = z >= 18 ? undefined : out.find((o) => Math.abs(o.at.x - at.x) < 34 && Math.abs(o.at.y - at.y) < 34); if (n) n.l.push(q); else out.push({ at, l: [q] }) }
  return out.map((o) => o.l)
}
export function MapV({ x }: { x: Vw }) {
  const p = x.props.find((q) => q.id === x.cfg.place && q.type === 'place')
  if (!p) return <div className="empty"><MapPinPlus size={30} /><h3>{L('العرض ده محتاج عمود مكان', 'This view needs a place property')}</h3>{x.mayDb && <div className="row"><button className="btn main" onClick={(e) => newProp(e.currentTarget, x, { only: ['place'], done: (q) => x.set({ place: q.id }) })}>{L('ضيف عمود', 'Add a property')}</button><button className="btn" onClick={(e) => viewPop(e.currentTarget, x, 'layout')}>{L('اختار عمود موجود', 'Choose an existing one')}</button></div>}</div>
  return <TheMap key={p.id} x={x} p={p} />
}
function TheMap({ x, p }: { x: Vw; p: Prop }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<Leaf.Map | null>(null), pins = useRef<Leaf.LayerGroup | null>(null), now = useRef(x), [z, setZ] = useState(0), [off, setOff] = useState(false), [hot, setHot] = useState<{ r: Row; el: Element } | null>(null)
  now.current = x
  const l = useMemo(() => x.rows.flatMap((r): Pin[] => { const v = r.props[p.id] as PlaceVal | null; return v?.lat != null ? [{ r, p: v }] : [] }), [x.rows, p.id]), none = useMemo(() => x.rows.filter((r) => (r.props[p.id] as PlaceVal)?.lat == null), [x.rows, p.id])
  const fit = (m = map.current!, l1 = l) => { if (!l1.length) m.setView([24.7136, 46.6753], 6); else if (l1.length === 1) m.setView([l1[0].p.lat, l1[0].p.lon], 13); else m.fitBounds(Leaf.latLngBounds(l1.map((q) => [q.p.lat, q.p.lon])), { padding: [46, 46], maxZoom: 15, animate: true }) }
  useEffect(() => {
    const m = Leaf.map(box.current!, { zoomControl: false, attributionControl: true, worldCopyJump: true, scrollWheelZoom: !x.inline, tapHold: true } as Leaf.MapOptions), saved = local<{ c: [number, number]; z: number } | null>('map:' + x.v.id, null)
    map.current = m
    m.attributionControl.setPrefix(false)
    const t = Leaf.tileLayer(TILES, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>', referrerPolicy: 'strict-origin-when-cross-origin' } as Leaf.TileLayerOptions).addTo(m)
    let bad = 0
    t.on('tileerror', () => { if (++bad === 6) setOff(true) }); t.on('tileload', () => { bad = 0; setOff(false) })
    pins.current = Leaf.layerGroup().addTo(m)
    if (saved) m.setView(saved.c, saved.z); else fit(m)
    // A map inside a page scrolls with it until it is clicked.
    if (x.inline) { m.on('focus', () => m.scrollWheelZoom.enable()); m.on('blur', () => m.scrollWheelZoom.disable()) }
    m.on('zoomend', () => setZ(m.getZoom())); m.on('movestart zoomstart', () => setHot(null))
    m.on('moveend', () => { const c = m.getCenter(); setLocal('map:' + x.v.id, { c: [c.lat, c.lng], z: m.getZoom() }) })
    m.on('contextmenu', (e) => { const y = now.current; if (y.mayAdd) ctx(e.originalEvent, [{ text: L('صفحة جديدة هنا', 'New page here'), icon: <MapPinPlus />, f: () => put(e.latlng) }]) })
    const o = new ResizeObserver(() => m.invalidateSize())
    o.observe(box.current!)
    setZ(m.getZoom())
    return () => { o.disconnect(); m.remove(); map.current = null }
  }, [])
  const put = async (at: Leaf.LatLng) => {
    const lat = +at.lat.toFixed(6), lon = +at.wrap().lng.toFixed(6)
    const [q] = (await tryIt(call<PlaceVal[]>('place.find', { lat, lon, lang }))) || []
    now.current.add({ props: { [p.id]: q || { name: `${lat}, ${lon}`, lat, lon } }, open: true })
  }
  useEffect(() => {
    const m = map.current, g = pins.current
    if (!m || !g) return
    g.clearLayers(); setHot(null)
    for (const b of bunch(m, l)) {
      if (b.length > 1) {
        const lat = b.reduce((a, q) => a + q.p.lat, 0) / b.length, lon = b.reduce((a, q) => a + q.p.lon, 0) / b.length, s = b.length > 99 ? 50 : b.length > 9 ? 43 : 37
        Leaf.marker([lat, lon], { icon: Leaf.divIcon({ className: 'pins', iconSize: [s, s], html: `<span>${b.length}</span>` }), keyboard: true, title: '' }).addTo(g).on('click', (e) => {
          const same = b.every((q) => Math.abs(q.p.lat - b[0].p.lat) < 1e-5 && Math.abs(q.p.lon - b[0].p.lon) < 1e-5)
          // Pages at one address cannot be pulled apart by zooming, so they come as a list.
          if (same || m.getZoom() >= 17) { const el = (e.target as Leaf.Marker).getElement()!; menu(el, b.map((q): Item => ({ id: q.r.id, text: q.r.title || UNTITLED(), icon: <PIcon icon={q.r.icon} s={17} />, f: () => now.current.open(q.r.id, null) })), { w: 270, search: b.length > 8 }) } else m.fitBounds(Leaf.latLngBounds(b.map((q) => [q.p.lat, q.p.lon])), { padding: [70, 70], maxZoom: 18 })
        })
        continue
      }
      const { r, p: v } = b[0], k = Leaf.marker([v.lat, v.lon], { icon: iconOf(x, r), keyboard: true, alt: r.title || UNTITLED(), draggable: x.may && !touch, autoPan: true }).addTo(g)
      if (!touch) { k.on('mouseover', () => setHot({ r, el: k.getElement()! })); k.on('mouseout', () => setHot(null)) }
      k.on('click', (e) => now.current.open(r.id, e.originalEvent as any))
      k.on('contextmenu', (e) => { Leaf.DomEvent.stop(e); ctx(e.originalEvent, rowItems(now.current, [r.id], e.originalEvent)) })
      k.on('dragend', async () => { const at = k.getLatLng(), lat = +at.lat.toFixed(6), lon = +at.lng.toFixed(6), [q] = (await tryIt(call<PlaceVal[]>('place.find', { lat, lon, lang }))) || []; const { setVal } = await import('./core.tsx'); setVal(x.db, r.id, p, q || { name: `${lat}, ${lon}`, lat, lon }) })
    }
  }, [l, z, x.cfg, x.props])
  return <div className="mapv"><div className="mapb" ref={box} />{hot && <Card x={x} {...hot} dir={getComputedStyle(box.current!).direction} />}{off && <p className="mapo"><bdi>{L('خلفية الخريطة مش بتوصل دلوقتي، بس الأماكن ظاهرة.', 'The map background is not loading right now, but your places still show.')}</bdi></p>}
    <div className="mapz"><Ib tip={L('قرّب', 'Zoom in')} onClick={() => map.current!.zoomIn()}><Plus size={17} /></Ib><Ib tip={L('بعّد', 'Zoom out')} onClick={() => map.current!.zoomOut()}><Minus size={17} /></Ib><Ib tip={L('كل الأماكن', 'Show all places')} onClick={() => fit()}><LocateFixed size={17} /></Ib></div>
    {!!none.length && <button className="btn sm mapn" onClick={(e) => { const a = e.currentTarget; menu(a, () => none.slice(0, 300).map((r): Item => ({ id: r.id, text: r.title || UNTITLED(), icon: r.icon ? <PIcon icon={r.icon} s={17} /> : <MapPinOff />, f: () => x.open(r.id, null), right: x.may ? <Ib className="s" tip={L('حدد المكان', 'Set a place')} onClick={(q: any) => { q.stopPropagation(); editCell({ db: x.db, p, r, el: a, may: true, mayDb: x.mayDb, over: false }) }}><MapPinPlus size={15} /></Ib> : undefined })), { w: 280, search: none.length > 8 }) }}><MapPinOff size={15} />{L('من غير مكان', 'No place')} <span className="num">{none.length}</span></button>}</div>
}
function Card({ x, r, el, dir }: { x: Vw; r: Row; el: Element; dir: string }) {
  const me = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const e = me.current!; computePosition(el, e, { strategy: 'fixed', placement: 'top', middleware: [offset(9), flip(), shift({ padding: 8 })] }).then((p) => { e.style.left = p.x + 'px'; e.style.top = p.y + 'px'; e.style.opacity = '1' }) }, [el, r])
  return createPortal(<div className="mapc" dir={dir} ref={me}><CardCover x={x} r={r} /><RowTitle r={r} icon /><CardProps props={x.shown.filter((k) => k.type !== 'title' && k.type !== 'place').slice(0, 5)} r={r} db={x.db} may={false} /></div>, document.body)
}
