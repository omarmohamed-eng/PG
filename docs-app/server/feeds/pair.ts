// Rows of a plain sheet have no name of their own. Each new reading is matched with the one before it,
// so the notes someone wrote inside a row stay with it when the sheet is sorted, or a cell in it changes.
export interface Old { key: string; cells: Record<string, string> }

export function pair(old: Old[], now: Record<string, string>[], title = ''): (string | null)[] {
  const out: (string | null)[] = now.map(() => null)
  if (!old.length || !now.length) return out
  // Only columns both readings know can say that two rows are the same one.
  const had = new Set(old.flatMap((o) => Object.keys(o.cells))), cols = [...new Set(now.flatMap((r) => Object.keys(r)))].filter((c) => had.has(c))
  if (!cols.length) return out
  const sig = (r: Record<string, string>) => JSON.stringify(cols.map((c) => r[c] || ''))
  const same = new Map<string, number[]>()
  old.forEach((o, i) => { const k = sig(o.cells), l = same.get(k); if (l) l.push(i); else same.set(k, [i]) })
  const left = new Set(old.keys())
  now.forEach((r, i) => { const k = same.get(sig(r))?.shift(); if (k !== undefined) { out[i] = old[k].key; left.delete(k) } })
  const rest = now.map((_, i) => i).filter((i) => out[i] == null)
  if (!rest.length || !left.size) return out
  // The others are compared only with rows they share an uncommon value with, or that sat in the same place.
  const by = new Map<string, number[]>()
  for (const k of left) for (const c of cols) { const v = old[k].cells[c]; if (v) { const w = c + '\u0000' + v, l = by.get(w); if (l) l.push(k); else by.set(w, [k]) } }
  const like: { i: number; k: number; s: number; far: number }[] = []
  for (const i of rest) {
    const near = new Set<number>()
    if (left.has(i)) near.add(i)
    for (const c of cols) { const v = now[i][c], l = v ? by.get(c + '\u0000' + v) : null; if (l && l.length <= 40) l.forEach((k) => near.add(k)) }
    for (const k of near) {
      let hit = 0, a = 0, b = 0
      for (const c of cols) { const x = now[i][c] || '', y = old[k].cells[c] || '', w = c === title ? 2 : 1; if (x) a += w; if (y) b += w; if (x && x === y) hit += w }
      const s = hit / Math.max(a, b, 1)
      if (s >= 0.5) like.push({ i, k, s, far: Math.abs(i - k) })
    }
  }
  like.sort((x, y) => y.s - x.s || x.far - y.far)
  for (const p of like) if (out[p.i] == null && left.delete(p.k)) out[p.i] = old[p.k].key
  return out
}
