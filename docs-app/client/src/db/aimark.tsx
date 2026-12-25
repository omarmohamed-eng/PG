// Small marks for columns that the assistant fills: the sign in the column's head, and the button that writes one cell.
import { memo } from 'react'
import { Sparkles } from 'lucide-react'
import type { Prop } from '../../../shared/types.ts'
import { useT } from '../store.ts'
import { L } from '../i18n.ts'
import { cx, Spin } from '../ui.tsx'
import { cells, fillCell, fills } from '../aistore.ts'

export function FillMark({ db, p }: { db: string; p: Prop }) {
  const k = db + ':' + p.id
  useT('aif:' + k)
  const j = fills.get(k)
  if (j) return <span className="aimk num" data-tip={L('المساعد بيملا العمود', 'The assistant is filling this column')}><Spin size={13} />{j.of > 1 && <span className="ltr">{j.done}/{j.of}</span>}</span>
  return p.ai ? <span className="aimk"><Sparkles size={13} /></span> : null
}
export const CellFill = memo(function CellFill({ db, p, r }: { db: string; p: Prop; r: string }) {
  useT('aic:' + r)
  const on = cells.has(p.id + ':' + r), t = L('اكتبها بالذكاء الاصطناعي', 'Write it with AI')
  return <button className={cx('aicell', on && 'on')} tabIndex={-1} data-tip={t} aria-label={t} onClick={(e) => { e.stopPropagation(); fillCell(db, p.id, r) }}>{on ? <Spin size={14} /> : <Sparkles size={14} />}</button>
})
