// Every keyboard shortcut in one window. It opens from the person's menu, or by typing ? outside of a text.
import { X } from 'lucide-react'
import { L } from './i18n.ts'
import { Ib, keys, modal } from './ui.tsx'
import { aiOn } from './aistore.ts'

type K = [string, string[]] | false
const K1 = ({ t }: { t: string }) => <kbd dir="ltr">{t.includes('+') && t.length > 1 ? keys(t) : t}</kbd>
const Part = ({ t, l }: { t: string; l: K[] }) => <section><h4>{t}</h4>{l.map((x) => x && <div key={x[0]}><span>{x[0]}</span><span className="kys-k">{x[1].map((k, i) => <K1 key={i} t={k} />)}</span></div>)}</section>
let open = false
export function keysWin() {
  if (open) return
  open = true
  modal((close) => <><header className="wh"><b className="sp">{L('اختصارات الكيبورد', 'Keyboard shortcuts')}</b><Ib tip={L('إغلاق', 'Close')} onClick={close}><X size={18} /></Ib></header><div className="wb kys">
    <Part t={L('في أي مكان', 'Anywhere')} l={[
      [L('ابحث أو روح لأي صفحة', 'Search or go to any page'), ['Mod+K']], [L('صفحة جديدة', 'New page'), ['Alt+N']], aiOn() && [L('المساعد الذكي', 'Assistant'), ['Mod+J']],
      [L('اخفي القايمة أو افتحها', 'Hide or show the sidebar'), ['Mod+\\']], [L('الوضع الغامق', 'Dark mode'), ['Mod+Shift+L']], [L('اعرض الصفحة كشرايح', 'Present the page'), ['Mod+Alt+P']], [L('اقترح تعديلات بدل ما تعدّل', 'Suggest edits instead of making them'), ['Mod+Alt+Shift+X']], [L('ارجع خطوة', 'Undo'), ['Mod+Z']], [L('رجّع اللي شلته', 'Redo'), ['Mod+Shift+Z']], [L('القايمة دي', 'This list'), ['?']]]} />
    <Part t={L('وإنت بتكتب', 'While writing')} l={[
      [L('عريض', 'Bold'), ['Mod+B']], [L('مايل', 'Italic'), ['Mod+I']], [L('خط تحت الكلام', 'Underline'), ['Mod+U']], [L('مشطوب', 'Strikethrough'), ['Mod+Shift+S']], [L('كود', 'Code'), ['Mod+E']], [L('آخر لون استخدمته', 'Last colour used'), ['Mod+Shift+H']],
      [L('انسخ السطر تحته', 'Duplicate the line'), ['Mod+D']], [L('انقل السطر لفوق أو لتحت', 'Move the line up or down'), ['Mod+Shift+↑', '↓']], [L('جوه اللي فوقه أو بره', 'Nest or un-nest'), ['Tab', 'Shift+Tab']], [L('علّم المهمة أو افتح القايمة المطوية', 'Tick a to-do or open a toggle'), ['Mod+Enter']], [L('سطر جديد في نفس الفقرة', 'New line in the same paragraph'), ['Shift+Enter']], [L('حدد السطر، وبعدها الصفحة كلها', 'Select the line, then the whole page'), ['Mod+A']]]} />
    <Part t={L('في أول السطر، وبعدها مسافة', 'At the start of a line, then a space')} l={[
      [L('عنوان كبير ووسط وصغير', 'Large, medium and small heading'), ['#', '##', '###']], [L('قايمة نقط', 'Bulleted list'), ['-']], [L('قايمة أرقام', 'Numbered list'), ['1.']], [L('مهمة', 'To-do'), ['[]']], [L('قايمة مطوية', 'Toggle'), ['>']], [L('اقتباس', 'Quote'), ['"']]]} />
    <Part t={L('في أي سطر', 'On any line')} l={[
      [L('كل البلوكات والأوامر', 'All blocks and commands'), ['/']], [L('منشن لشخص أو صفحة أو ميعاد', 'Mention a person, page or date'), ['@']], [L('لينك لصفحة', 'Link to a page'), ['[[']], [L('إيموجي', 'Emoji'), [':']], [L('كود طويل', 'Code block'), ['```']], [L('خط فاصل', 'Divider'), ['---']]]} />
  </div></>, { cls: 'mid', onClose: () => { open = false } })
}
