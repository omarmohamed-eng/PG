// The first page each new person finds under Private: a short tour they can tick off, and try things in.
import { users, saveUser } from './store.ts'
import { needRole } from './access.ts'
import { def, oneOf, str } from './rpc.ts'
import { makePage, metaOutOf } from './pages.ts'
import { companyDoor } from './company.ts'
import { B, N, T, table, type J } from '../shared/schema.ts'

const todo = (s: string, more?: string) => B('todo', s, more ? [B('p', [T(more, ['fg', { c: 'gray' }])])] : null)
function tour(ar: boolean, boss: boolean): J[] {
  const L = (a: string, e: string) => (ar ? a : e)
  return [
    B('p', L('الصفحة دي بتاعتك إنت بس، محدش غيرك شايفها. جرّب فيها براحتك، وعلّم على كل خطوة خلصتها.', 'This page is only yours, nobody else sees it. Try things here freely, and tick each step when it is done.')),
    B('h2', L('جرّب الكتابة', 'Try writing')),
    todo(L('دوس في أي حتة فاضية واكتب.', 'Click anywhere empty and type.')),
    todo(L('اكتب `/` في سطر فاضي، واختار عنوان أو صورة أو جدول.', 'Type `/` on an empty line and pick a heading, a picture or a table.'), L('كل حاجة تقدر تضيفها للصفحة موجودة في القايمة دي.', 'Everything you can put on a page is in this list.')),
    todo(L('حط الماوس على أي سطر، وامسك النقط اللي جنبه واسحبه لمكان تاني.', 'Point at any line, hold the dots next to it and drag it somewhere else.')),
    todo(L('ظلل كلمة، وخليها **عريضة** أو ملونة، أو اكتب عليها تعليق.', 'Select a word and make it **bold** or coloured, or comment on it.')),
    todo(L('اكتب `@` ومنشن حد من الفريق أو صفحة أو ميعاد.', 'Type `@` to mention a person, a page or a date.'), L('لو كتبت ميعاد، تقدر تخليه يفكرك.', 'A date can remind you when it comes.')),
    B('h2', L('رتّب شغلك', 'Organise your work')),
    todo(L('اختار قالب جاهز من [القوالب](/templates)، زي خطة حملة أو محضر اجتماع.', 'Pick a ready-made one from [Templates](/templates), such as a campaign plan or meeting notes.')),
    todo(L('هات اللي عندك من [Notion أو Excel أو Word](/import).', 'Bring in what you have from [Notion, Excel or Word](/import).')),
    todo(L('دوس **مشاركة** فوق، وشوف إزاي تختار مين يشوف الصفحة ومين يعدلها.', 'Press **Share** at the top to see how you choose who can view a page and who can edit it.')),
    todo(L('خليه على مزاجك: من [الرئيسية](/) دوس **خصّص** ورتّبها، واختار لونك وحجم الكلام من [الشكل](/?settings=prefs).', 'Make it yours: press **Customize** on [Home](/) to arrange it, and choose your colour and text size in [Appearance](/?settings=prefs).')),
    ...(boss ? [
      B('h2', L('عشان إنت المسؤول', 'Because you run this workspace')),
      todo(companyDoor() ? L('الفريق يدخل بنفس حساب DigiTell بتاعه. لو محتاج حد من بره، [ادعيه من هنا](/?settings=people).', 'The team comes in with their DigiTell account. To add someone from outside, [invite them here](/?settings=people).') : L('[ادعي الفريق](/?settings=people).', '[Invite the team](/?settings=people).')),
      todo(L('حط [لوجو الشركة ولونها](/?settings=ws)، عشان الفريق يلاقي البرنامج بشكلكم.', 'Add [the company’s logo and colour](/?settings=ws), so the team finds the app in your own look.')),
      todo(L('اعمل فريق عمل لكل قسم من [فرق العمل](/spaces)، وكل فريق ليه صفحاته وأعضاؤه.', 'Make a teamspace for each department in [Teamspaces](/spaces). Each has its own pages and members.')),
      todo(L('شغّل [المساعد الذكي](/?settings=ai) بمفتاح Claude بتاع الشركة.', 'Turn on [the assistant](/?settings=ai) with the company’s Claude key.')),
    ] : []),
    B('h2', L('ساعات هتحتاجها', 'Good to know')),
    B('toggle', L('اختصارات بتوفر وقت', 'Shortcuts that save time'), [
      table([
        [L('ابحث أو روح لأي صفحة', 'Search or go to any page'), '`Ctrl + K`'], [L('عنوان، أو مهمة، أو قايمة نقط', 'A heading, a to-do, a bulleted list'), L('`#` أو `[]` أو `-` وبعدها مسافة', '`#`, `[]` or `-`, then a space')],
        [L('ارجع خطوة', 'Undo'), '`Ctrl + Z`'], [L('انسخ السطر', 'Duplicate a line'), '`Ctrl + D`'], [L('كل الاختصارات', 'All shortcuts'), L('`?` وإنت مش بتكتب', '`?` while you are not typing')],
      ], { head: false }),
      B('p', L('على الماك استخدم `Cmd` بدل `Ctrl`.', 'On a Mac use `Cmd` instead of `Ctrl`.')),
    ]),
    B('toggle', L('لو مسحت حاجة بالغلط', 'If you delete something by mistake'), [
      B('bullet', L('دوس `Ctrl + Z` على طول.', 'Press `Ctrl + Z` right away.')),
      B('bullet', L('الصفحات اللي اتمسحت بتستناك في [المهملات](/trash).', 'Deleted pages wait for you in the [Trash](/trash).')),
      B('bullet', L('وكل صفحة ليها نسخ قديمة، من قايمة التلات نقط فوق.', 'And every page keeps its older versions, in the three-dot menu at the top.')),
    ]),
    B('toggle', L('على الموبايل', 'On your phone'), [
      B('p', L('افتح نفس العنوان من متصفح الموبايل وسجّل دخولك. وبعدها من قايمة المتصفح اختار "إضافة إلى الشاشة الرئيسية"، وهتلاقيه زي أي تطبيق.', 'Open the same address in your phone’s browser and sign in. Then choose “Add to Home Screen” in the browser’s menu, and it opens like any app.')),
    ]),
    N('divider'),
    B('p', [T(L('خلصت؟ امسح الصفحة دي من قايمتها، أو سيبها للي ييجي بعدك يسألك.', 'All done? Delete this page from its menu, or keep it for when someone asks you.'), ['fg', { c: 'gray' }])]),
    B('p'),
  ]
}

def({
  /** Made once for each person, in the language they are using. */
  'hello.page': (c, a) => {
    const ws = str(a.ws, 40), role = needRole(c.uid, ws), u = users.get(c.uid)!
    if (u.prefs.hello) return { page: null }
    const ar = oneOf(a.lang, ['ar', 'en'] as const, 'ar') === 'ar'
    const p = makePage(c.uid, { ws, title: ar ? 'ابدأ من هنا' : 'Start here', icon: { t: 'emoji', v: '👋' }, blocks: tour(ar, role === 'owner' || role === 'admin') } as any)
    u.prefs = { ...u.prefs, hello: 1 }
    saveUser(u)
    return { page: metaOutOf(p, c.uid) }
  },
})
