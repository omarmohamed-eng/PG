// Pages a team keeps as templates of its own: keeping one, letting it go, and the note on top of it.
import { useState } from 'react'
import { LayoutTemplate, X } from 'lucide-react'
import type { PageMeta } from '../../shared/types.ts'
import { call } from './api.ts'
import { L } from './i18n.ts'
import { go } from './route.ts'
import { putPage, S, toast, tryIt, UNTITLED } from './store.ts'
import { Grow, Ib, modal, PIcon, Spin } from './ui.tsx'

export function keepWin(id: string) { modal((close) => <Keep id={id} close={close} />, { cls: 'small' }) }
export async function dropKept(id: string) {
  const text = S.pages.get(id)?.opt.template?.text, p = await tryIt(call('tpl.keep', { id, on: false }))
  if (p) { putPage(p); toast(L('مابقتش قالب، والصفحة نفسها زي ما هي.', 'No longer a template. The page itself has not changed.'), { act: { label: L('تراجع', 'Undo'), f: async () => { const b = await tryIt(call('tpl.keep', { id, text })); if (b) putPage(b) } } }) }
}
function Keep({ id, close }: { id: string; close: () => void }) {
  const p = S.pages.get(id), [text, setText] = useState(p?.opt.template?.text || ''), [busy, setBusy] = useState(false)
  if (!p) return null
  const save = async () => { setBusy(true); const r = await tryIt(call('tpl.keep', { id, text: text.trim() })); setBusy(false); if (r) { putPage(r); close(); toast(L('اتحفظت في قوالب الفريق.', 'Saved to team templates.'), { act: { label: L('افتح القوالب', 'Open templates'), f: () => go('/templates?c=ours') } }) } }
  return <><header className="wh"><b className="sp">{L('احفظها كقالب للفريق', 'Save as a team template')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header>
    <div className="wb"><p className="mut">{L('أي حد يقدر يفتح الصفحة دي هيلاقيها في القوالب وياخد نسخة منها. الصفحة نفسها بتفضل مكانها.', 'Anyone who can open this page finds it in Templates and can copy it. The page itself stays where it is.')}</p>
      <div className="tp-mine"><PIcon icon={p.icon} kind={p.kind} s={22} /><b className="ell" dir="auto">{p.title || UNTITLED()}</b></div>
      <label className="fld"><span>{L('بيتستخدم في إيه؟', 'What is it for?')}</span><Grow className="inp" value={text} onChange={(e: any) => setText(e.target.value)} maxLength={300} autoFocus placeholder={L('مثال: خطة إطلاق أي منتج جديد', 'For example: the plan for launching any new product')} /></label></div>
    <footer className="wf"><button className="btn" onClick={close}>{L('إلغاء', 'Cancel')}</button><button className="btn main" disabled={busy} onClick={save}>{busy ? <Spin /> : L('احفظ القالب', 'Save template')}</button></footer></>
}
export const KeptBar = ({ p }: { p: PageMeta }) => <div className="banner calm"><LayoutTemplate size={16} /><span className="sp">{L('ده قالب للفريق. أي تعديل هنا هيظهر في النسخ الجديدة بس.', 'This is a team template. Changes here show only in new copies.')}</span><button className="btn sm" onClick={() => go('/templates?t=' + p.id)}>{L('استخدم القالب', 'Use template')}</button></div>
