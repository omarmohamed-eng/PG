/* الدفعة الكبيرة: متجر، مالية (ربح ومصروفات، تدريب شخصي، أكواد خصم)، عملاء محتملين، تنبيهات، تحديات،
   تقارير، فاتورة ضريبية، قوالب تمارين، أجهزة، عقد وتوقيع، إعدادات (الصالة، العقد، الموظفين، سجل العمليات).
   يُحمّل قبل app.js ويستخدم أدواته وقت التشغيل. */
const isFull = () => state.me?.role === 'owner' && state.me.perm !== 'reception';
const chipsNav = (base, tabs, cur) => `<div class="chips">${tabs.map(([k, l, ic]) => `<a href="#/${base}${k ? '/' + k : ''}" class="${k === cur ? 'on' : ''}">${ic ? icon(ic, 15) + ' ' : ''}${l}</a>`).join('')}</div>`;
const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
const MONTH_SHORT = (m) => tr(MONTHS[+m.slice(5, 7) - 1]);

/* ---------- التنبيهات ---------- */
const N_COUNT = { 'أعياد ميلاد النهارده': ['عضو عيد ميلاده، ابعتله تهنئة', 'member(s) with a birthday, send a greeting'], 'أجهزة محتاجة صيانة': ['جهاز محتاج متابعة', 'machine(s) need attention'], 'متابعة عملاء محتملين النهارده': ['عميل مستني مكالمتك', 'lead(s) waiting for your call'] };
function nBody(x) {
  const c = N_COUNT[x.title];
  if (c && /^\d+$/.test(x.body)) return `<span class="num">${x.body}</span> ${L(c[0], c[1])}`;
  return x.body.split(' · ').map((p) => esc(tr(p))).join(' · ');
}
async function openNotifications() {
  const r = await api('/notifications');
  const el = sheet(`<div class="row" style="margin-bottom:8px"><h2 style="margin:0">التنبيهات</h2>${r.unread ? `<span class="tag acc"><span class="num">${r.unread}</span> ${L('جديد', 'new')}</span>` : ''}</div>
    ${r.items.length ? `<div class="list notif">${r.items.map((x) => `<a href="${esc(x.link || '#/')}" class="${x.read ? '' : 'unread'}"><span class="who"><span class="stat-ic" style="margin:0">${icon(x.icon || 'bell', 18)}</span><span><b>${esc(x.title)}</b>${x.body ? `<small>${nBody(x)}</small>` : ''}</span></span><small class="muted num">${dateAr(x.created_at.slice(0, 10))}</small></a>`).join('')}</div>` : empty('bell', 'مفيش تنبيهات')}
    <div class="actions"><a class="btn" href="#/inbox">${L('كل التنبيهات', 'All notifications')}</a><button class="btn line" data-x>إغلاق</button></div>`);
  $$('.notif a, .actions a', el).forEach((a) => { a.onclick = () => closeModal(); });
  if (r.unread) { await api('/notifications/read', 'POST', {}); state.unread = 0; $$('[data-bell] .badge').forEach((b) => b.remove()); }
}

/* ---------- المتجر ---------- */
const CAT_ICON = { 'مكملات': 'package', 'سناكس': 'flame', 'مشروبات': 'target', 'إكسسوارات': 'dumbbell' };
let shopCat = '', cart = [];
async function shopPage() {
  const [products, s, members] = await Promise.all([api('/products'), api('/sales'), api('/members')]);
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))];
  const low = products.filter((p) => p.stock <= p.min_stock);
  cart = cart.filter((c) => products.some((p) => p.id === c.id));
  const full = isFull();
  shell('shop', `${head('المتجر', 'بيع سريع ومخزون', full ? `<button class="btn line" id="addp">${icon('plus', 17)} منتج جديد</button>` : '')}
    <section class="grid g4">
      ${statCard('shopping-cart', 'مبيعات النهارده', moneyBig(s.today.v), L(`<span class="num">${s.today.n}</span> عملية بيع`, `<span class="num">${s.today.n}</span> sales`), 'flat')}
      ${statCard('wallet', 'مبيعات الشهر', moneyBig(s.month.v), `${L('ربح', 'Profit')} ${money(s.month.profit)}`, '')}
      ${statCard('crown', 'الأكثر مبيعاً', `<span style="font-size:17px">${esc(s.top[0]?.name || '—')}</span>`, s.top[0] ? L(`<span class="num">${s.top[0].qty}</span> قطعة الشهر ده`, `<span class="num">${s.top[0].qty}</span> sold this month`) : '', 'flat')}
      ${statCard('circle-alert', 'قرب يخلص', `<span class="num count">${low.length}</span>`, low.length ? esc(low.map((p) => p.name).slice(0, 2).join(L('، ', ', '))) : 'المخزون تمام', low.length ? 'down' : 'flat')}
    </section>
    <section class="grid g21 pos">
      <div class="card"><div class="ch"><h2>${icon('shopping-bag', 18)} بيع سريع</h2></div>
        <div class="chips" style="margin:0 0 12px"><button data-cat="" class="${shopCat === '' ? 'on' : ''}">الكل</button>${cats.map((c) => `<button data-cat="${esc(c)}" class="${shopCat === c ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>
        <div class="prod-grid">${products.filter((p) => !shopCat || p.category === shopCat).map((p) => `<button class="prod ${p.stock ? '' : 'out'}" data-add="${p.id}" ${p.stock ? '' : 'disabled'}><span class="prod-ic">${icon(CAT_ICON[p.category] || 'package', 22)}</span><b>${esc(p.name)}</b><span class="row"><span>${money(p.price)}</span><small class="${p.stock <= p.min_stock ? 'warn-ink' : 'muted'}">${L(`باقي <span class="num">${p.stock}</span>`, `<span class="num">${p.stock}</span> left`)}</small></span></button>`).join('') || empty('package', 'ضيف منتجات للمتجر')}</div></div>
      <div class="card cart"><div class="ch"><h2>${icon('shopping-cart', 18)} الفاتورة</h2>${cart.length ? '<button class="link small" id="clear">مسح</button>' : ''}</div>
        <div id="cartBox"></div></div>
    </section>
    <section class="grid g2">
      <div class="card"><div class="ch"><h2>${icon('package', 18)} المخزون</h2></div><div class="table-wrap"><table><thead><tr><th>المنتج</th><th>السعر</th><th>المخزون</th><th class="hide-m">بيع الشهر</th><th></th></tr></thead><tbody>
        ${products.map((p) => `<tr><td><b style="font-weight:600">${esc(p.name)}</b><br><small class="muted">${esc(p.category)}</small></td><td>${money(p.price)}</td><td><span class="tag ${p.stock <= p.min_stock ? 'warn' : 'ok'} num">${p.stock}</span></td><td class="hide-m num">${p.sold_month}</td>
          <td style="text-align:end;white-space:nowrap">${full ? `<button class="btn ghost sm" data-recv="${p.id}" title="استلام بضاعة">${icon('plus', 15)}</button> <button class="btn ghost sm" data-edit="${p.id}" title="تعديل">${icon('pencil', 15)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><div class="ch"><h2>${icon('receipt', 18)} آخر المبيعات</h2></div>${s.sales.length ? `<div class="list">${s.sales.slice(0, 10).map((x) => `<div><span><b>${esc(x.items.map((i) => `${i.name} × ${i.qty}`).join(L('، ', ', ')))}</b><small class="muted" style="display:block">${dateAr(x.day)}${x.member_name ? ` · ${esc(x.member_name)}` : ''} · ${esc(tr(x.method))}</small></span><b>${money(x.total)}</b></div>`).join('')}</div>` : empty('receipt', 'لسه مفيش مبيعات')}</div>
    </section>`);
  const drawCart = () => {
    const total = cart.reduce((a, c) => a + c.price * c.qty, 0);
    $('#cartBox').innerHTML = cart.length ? `<div class="list">${cart.map((c) => `<div><span><b>${esc(c.name)}</b><small class="muted" style="display:block">${money(c.price)}</small></span><span class="qty"><button data-dec="${c.id}">${icon('minus', 14)}</button><b class="num">${c.qty}</b><button data-inc="${c.id}">${icon('plus', 14)}</button></span></div>`).join('')}</div>
      <label style="margin-top:14px">العضو (اختياري)<input id="cm" list="mlist" placeholder="اكتب اسم العضو"><datalist id="mlist">${members.map((m) => `<option value="${esc(m.name)}">`).join('')}</datalist></label>
      <label>طريقة الدفع<select id="cmeth"><option value="نقدي">${tr('نقدي')}</option><option value="شبكة">${tr('شبكة')}</option><option value="تحويل">${tr('تحويل بنكي')}</option></select></label>
      <div class="cart-total"><span>الإجمالي</span><b>${money(total)}</b></div><button class="btn big" id="pay">${icon('check', 18)} تأكيد البيع</button>`
      : `${empty('shopping-cart', 'دوس على أي منتج يتضاف هنا')}`;
    on('[data-inc]', (b) => { const c = cart.find((x) => x.id === +b.dataset.inc), p = products.find((x) => x.id === c.id); if (c.qty < p.stock) c.qty++; drawCart(); });
    on('[data-dec]', (b) => { const c = cart.find((x) => x.id === +b.dataset.dec); c.qty--; if (!c.qty) cart = cart.filter((x) => x !== c); drawCart(); });
    on('#pay', async () => {
      const mname = $('#cm').value.trim(), m = members.find((x) => x.name === mname);
      try {
        const r = await api('/sales', 'POST', { items: cart.map((c) => ({ product_id: c.id, qty: c.qty })), method: $('#cmeth').value, member_id: m?.id });
        cart = []; toast(L(`تم البيع بـ ${n(r.total, 2)}`, `Sold for ${n(r.total, 2)}`)); route();
      } catch (e) { toast(e.message); }
    });
  };
  drawCart();
  on('[data-add]', (b) => { const p = products.find((x) => x.id === +b.dataset.add), c = cart.find((x) => x.id === p.id); if (c) { if (c.qty < p.stock) c.qty++; } else cart.push({ id: p.id, name: p.name, price: p.price, qty: 1 }); drawCart(); });
  on('[data-cat]', (b) => { shopCat = b.dataset.cat; route(); });
  on('#clear', () => { cart = []; route(); });
  const pform = (p) => form(p ? 'تعديل المنتج' : 'منتج جديد', [
    { name: 'name', label: 'اسم المنتج', value: p?.name, required: true }, { name: 'category', label: 'القسم', value: p?.category, placeholder: 'مكملات، مشروبات، إكسسوارات' },
    { html: '<div class="two">' }, { name: 'price', label: 'سعر البيع', type: 'number', step: 'any', value: p?.price, required: true }, { name: 'cost', label: 'التكلفة', type: 'number', step: 'any', value: p?.cost ?? 0 }, { html: '</div><div class="two">' },
    { name: 'stock', label: 'الكمية', type: 'number', value: p?.stock ?? 0 }, { name: 'min_stock', label: 'نبهني لما يوصل لـ', type: 'number', value: p?.min_stock ?? 5 }, { html: '</div>' },
    ...(p ? [{ html: `<button type="button" class="btn danger sm" id="delp" style="margin-bottom:12px">${icon('trash-2', 15)} حذف المنتج</button>` }] : []),
  ], (d) => (p ? api('/products/' + p.id, 'PUT', d) : api('/products', 'POST', d)), { setup: (f) => { const b = $('#delp', f); if (b) b.onclick = () => confirm(tr('حذف المنتج؟')) && act(() => api('/products/' + p.id, 'DELETE'), 'تم الحذف'); } });
  on('#addp', () => pform());
  on('[data-edit]', (b) => pform(products.find((x) => x.id === +b.dataset.edit)));
  on('[data-recv]', (b) => { const p = products.find((x) => x.id === +b.dataset.recv); form(L(`استلام بضاعة: ${p.name}`, `Receive stock: ${tr(p.name)}`), [{ name: 'qty', label: 'الكمية اللي وصلت', type: 'number', required: true, value: 10 }], (d) => api(`/products/${p.id}/stock`, 'POST', { qty: +d.qty })); });
}

/* ---------- المالية: تبويبات ---------- */
const FIN_TABS = [['', 'الدخل والباقات', 'wallet'], ['profit', 'المصروفات والربح', 'chart-column'], ['pt', 'التدريب الشخصي', 'dumbbell'], ['codes', 'أكواد الخصم', 'percent']];
function finChipsInto() { $('.main .head')?.insertAdjacentHTML('afterend', chipsNav('money', FIN_TABS, '')); }
function profitChart(rows) {
  const W = 640, H = 230, pad = 34, mx = Math.max(1, ...rows.flatMap((r) => [r.income, r.expenses + r.shop_cost + r.commissions])), bw = (W - pad * 2) / rows.length;
  const y = (v) => H - 30 - v / mx * (H - 60);
  return `<svg class="area" viewBox="0 0 ${W} ${H}">${[0, 1, 2, 3].map((i) => `<line x1="${pad}" x2="${W - pad}" y1="${30 + i * (H - 60) / 3}" y2="${30 + i * (H - 60) / 3}" stroke="var(--line)" stroke-dasharray="3 5"/>`).join('')}
    ${rows.map((r, i) => { const x = pad + i * bw + bw * 0.18, w = bw * 0.3, cost = r.expenses + r.shop_cost + r.commissions; return `<rect x="${x}" y="${y(r.income)}" width="${w}" height="${H - 30 - y(r.income)}" rx="6" fill="var(--accent)" class="grow"/><rect x="${x + w + 4}" y="${y(cost)}" width="${w}" height="${H - 30 - y(cost)}" rx="6" fill="color-mix(in srgb, var(--bad) 70%, var(--card))" class="grow"/>
      <text x="${x + w + 2}" y="${Math.min(y(r.income), y(cost)) - 8}" text-anchor="middle" font-size="12" font-weight="700" fill="${r.net >= 0 ? 'var(--ok)' : 'var(--bad)'}">${r.net >= 0 ? '+' : ''}${n(r.net)}</text><text x="${x + w + 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--muted)">${MONTH_SHORT(r.month)}</text>`; }).join('')}</svg>
    <div class="legend row-legend"><div><i style="background:var(--accent)"></i><span>الدخل</span></div><div><i style="background:var(--bad)"></i><span>المصاريف</span></div><div><i style="background:var(--ok)"></i><span>صافي الربح</span></div></div>`;
}
async function financeTab(tab) {
  if (!isFull()) { location.hash = '#/'; return; }
  const top = (sub, actions = '') => `${head('المالية', sub, actions)}${chipsNav('money', FIN_TABS, tab)}`;
  if (tab === 'profit') {
    const [rows, exps] = await Promise.all([api('/profit'), api('/expenses')]);
    const cur = rows.at(-1), prev = rows.at(-2);
    shell('money', `${top('الدخل والمصاريف وصافي الربح', `<button class="btn" id="adde">${icon('plus', 17)} مصروف</button>`)}
      <section class="grid g4">
        ${statCard('wallet', L(`دخل ${MONTHS[+cur.month.slice(5) - 1]}`, `${MONTH_SHORT(cur.month)} income`), moneyBig(cur.income), L('اشتراكات + تدريب شخصي + متجر', 'Plans + PT + shop'), 'flat')}
        ${statCard('banknote', 'المصاريف', moneyBig(cur.expenses + cur.shop_cost + cur.commissions), L('مصروفات + تكلفة المتجر + عمولات', 'Expenses + shop cost + commissions'), 'flat')}
        ${statCard('trending-up', 'صافي الربح', `<span style="color:${cur.net >= 0 ? 'var(--ok)' : 'var(--bad)'}">${moneyBig(cur.net)}</span>`, prev.net ? `<span class="num">${cur.net >= prev.net ? '+' : ''}${pct(cur.net - prev.net, Math.abs(prev.net))}%</span> ${L('عن الشهر اللي فات', 'vs last month')}` : '', cur.net >= prev.net ? '' : 'down', rows.map((r) => r.net))}
        ${statCard('percent', 'هامش الربح', `<span class="num count">${pct(cur.net, cur.income)}</span>%`, L('من الدخل', 'of income'), 'flat')}
      </section>
      <section class="grid g21"><div class="card"><div class="ch"><h2>آخر 6 شهور</h2></div>${profitChart(rows)}</div>
        <div class="card"><div class="ch"><h2>الشهر ده بالتفصيل</h2></div><div class="kv-list">
          <div><span>${icon('credit-card', 15)} ${tr('الاشتراكات')}</span><b>${money(cur.subs)}</b></div><div><span>${icon('dumbbell', 15)} ${tr('التدريب الشخصي')}</span><b>${money(cur.pt)}</b></div><div><span>${icon('shopping-bag', 15)} ${tr('المتجر')}</span><b>${money(cur.shop)}</b></div>
          ${cur.expense_cats.map((e) => `<div><span class="bad-ink">− ${esc(tr(e.category))}</span><span class="bad-ink">${money(e.v)}</span></div>`).join('')}
          <div><span class="bad-ink">− ${tr('تكلفة بضاعة المتجر')}</span><span class="bad-ink">${money(cur.shop_cost)}</span></div><div><span class="bad-ink">− ${tr('عمولات المدربين')}</span><span class="bad-ink">${money(cur.commissions)}</span></div>
          <div class="total"><b>صافي الربح</b><b style="color:${cur.net >= 0 ? 'var(--ok)' : 'var(--bad)'}">${money(cur.net)}</b></div></div></div></section>
      <div class="card"><div class="ch"><h2>مصروفات الشهر</h2><a class="link small" href="/api/export/expenses.csv">${icon('download', 15)} Excel</a></div><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>النوع</th><th class="hide-m">ملاحظة</th><th>المبلغ</th><th></th></tr></thead><tbody>
        ${exps.map((e) => `<tr><td>${dateAr(e.day)}</td><td><span class="tag">${esc(tr(e.category))}</span></td><td class="hide-m muted">${esc(e.note)}</td><td><b>${money(e.amount)}</b></td><td style="text-align:end"><button class="ibtn" style="width:32px;height:32px;color:var(--bad)" data-dele="${e.id}">${icon('trash-2', 15)}</button></td></tr>`).join('') || `<tr><td colspan="5">${empty('banknote', 'مفيش مصروفات الشهر ده')}</td></tr>`}</tbody></table></div></div>`);
    on('#adde', () => form('مصروف جديد', [
      { name: 'category', label: 'النوع', type: 'select', options: ['إيجار', 'رواتب', 'كهرباء ومياه', 'صيانة', 'تسويق', 'نظافة', 'أجهزة', 'أخرى'].map((x) => [x, x]) },
      { name: 'amount', label: 'المبلغ', type: 'number', step: 'any', required: true }, { name: 'day', label: 'التاريخ', type: 'date', value: state.today }, { name: 'note', label: 'ملاحظة', placeholder: 'اختياري' },
    ], (d) => api('/expenses', 'POST', d)));
    on('[data-dele]', (b) => confirm(tr('حذف المصروف؟')) && act(() => api('/expenses/' + b.dataset.dele, 'DELETE')));
  } else if (tab === 'pt') {
    const [pk, rows] = await Promise.all([api('/pt-packages'), api('/profit')]);
    shell('money', `${top('باقات التدريب الشخصي وعمولة المدرب', `<button class="btn" id="addk">${icon('plus', 17)} باقة تدريب</button>`)}
      <section class="grid g3">${statCard('dumbbell', 'دخل التدريب الشخصي الشهر ده', moneyBig(rows.at(-1).pt), '', 'flat', rows.map((r) => r.pt))}${statCard('users', 'عمولات المدربين الشهر ده', moneyBig(rows.at(-1).commissions), L('بتتحسب على كل حصة بتتسجل', 'Counted per logged session'), 'flat')}${statCard('layers', 'عدد الباقات', `<span class="num count">${pk.length}</span>`, '', 'flat')}</section>
      <div class="grid g3">${pk.map((p) => `<div class="card plan"><span class="tag acc">${L(`عمولة ${p.commission}%`, `${p.commission}% commission`)}</span><h2>${esc(tr(p.name))}</h2><b class="price">${money(p.price)}</b><p class="muted small">${L(`<span class="num">${p.sessions}</span> حصة · الحصة بـ`, `<span class="num">${p.sessions}</span> sessions · per session`)} ${money(p.price / p.sessions)}</p><button class="btn line sm" data-delk="${p.id}" style="align-self:flex-start;color:var(--bad)">${icon('trash-2', 15)} حذف</button></div>`).join('') || `<div class="card">${empty('dumbbell', 'ضيف أول باقة تدريب شخصي')}</div>`}</div>
      <p class="muted small">${L('بيع الباقة للعضو بيتم من ملفه، تبويب "التدريب الشخصي".', 'Sell a package from the member profile, "Personal training" tab.')}</p>`);
    on('#addk', () => form('باقة تدريب شخصي', [{ name: 'name', label: 'اسم الباقة', required: true, placeholder: 'مثال: 12 حصة' }, { name: 'sessions', label: 'عدد الحصص', type: 'number', required: true }, { name: 'price', label: 'السعر', type: 'number', step: 'any', required: true }, { name: 'commission', label: 'عمولة المدرب %', type: 'number', value: 40 }], (d) => api('/pt-packages', 'POST', d)));
    on('[data-delk]', (b) => confirm(tr('حذف الباقة؟')) && act(() => api('/pt-packages/' + b.dataset.delk, 'DELETE')));
  } else {
    const codes = await api('/codes');
    shell('money', `${top('أكواد خصم للعروض والمواسم', `<button class="btn" id="addc">${icon('plus', 17)} كود جديد</button>`)}
      <div class="grid g3">${codes.map((c) => `<div class="card code-card"><div class="row"><b class="code" data-raw>${esc(c.code)}</b><button class="ibtn" style="width:32px;height:32px;color:var(--bad)" data-delc="${c.id}">${icon('trash-2', 15)}</button></div>
        <h2>${c.kind === 'pct' ? L(`خصم ${c.value}%`, `${c.value}% off`) : L(`خصم ${n(c.value)} ${state.gym.currency}`, `${n(c.value)} ${tr(state.gym.currency)} off`)}</h2>
        <div class="row small"><span class="muted">${L(`استُخدم <span class="num">${c.used}</span>${c.max_uses ? ` من <span class="num">${c.max_uses}</span>` : ' مرة'}`, `Used <span class="num">${c.used}</span>${c.max_uses ? ` of <span class="num">${c.max_uses}</span>` : ' times'}`)}</span><span class="muted">${c.expires ? `${L('لحد', 'until')} ${dateAr(c.expires)}` : L('من غير تاريخ انتهاء', 'No expiry')}</span></div>
        ${c.max_uses ? `<div class="meter"><i style="width:${pct(c.used, c.max_uses)}%"></i></div>` : ''}</div>`).join('') || `<div class="card">${empty('percent', 'ضيف أول كود خصم')}</div>`}</div>
      <p class="muted small">${L('العضو يكتب الكود وهو بيطلب التجديد من التطبيق، أو الاستقبال يكتبه وقت الاشتراك.', 'Members enter the code when requesting a renewal in the app, or reception enters it at sign-up.')}</p>`);
    on('#addc', () => form('كود خصم جديد', [
      { name: 'code', label: 'الكود (حروف إنجليزي وأرقام)', required: true, placeholder: 'RAMADAN25', ltr: true }, { name: 'kind', label: 'نوع الخصم', type: 'select', options: [['pct', 'نسبة %'], ['amount', 'مبلغ ثابت']] },
      { name: 'value', label: 'القيمة', type: 'number', step: 'any', required: true }, { name: 'max_uses', label: 'أقصى عدد مرات (0 = مفتوح)', type: 'number', value: 0 }, { name: 'expires', label: 'ينتهي يوم (اختياري)', type: 'date' },
    ], (d) => api('/codes', 'POST', d)));
    on('[data-delc]', (b) => confirm(tr('إيقاف الكود؟')) && act(() => api('/codes/' + b.dataset.delc, 'DELETE')));
  }
}

/* ---------- العملاء المحتملين ---------- */
const LEAD_COLS = [['new', 'جديد', 'user-plus'], ['contacted', 'اتكلمنا معاه', 'phone-call'], ['trial', 'جه يجرب', 'ticket'], ['won', 'اشترك', 'circle-check'], ['lost', 'ما اشتركش', 'circle-x']];
async function leadsPage() {
  const rows = await api('/leads');
  const due = rows.filter((l) => !['won', 'lost'].includes(l.status) && l.next_day && l.next_day <= state.today).length;
  const won = rows.filter((l) => l.status === 'won').length, closed = won + rows.filter((l) => l.status === 'lost').length;
  shell('leads', `${head('العملاء المحتملين', L(`<span class="num">${rows.length}</span> عميل · نسبة التحويل <span class="num">${pct(won, closed)}</span>%`, `<span class="num">${rows.length}</span> leads · <span class="num">${pct(won, closed)}</span>% conversion`), `<button class="btn" id="addl">${icon('plus', 17)} عميل جديد</button>`)}
    ${due ? `<div class="notice">${icon('phone-call', 20)}<span><b>${L(`<span class="num">${due}</span> متابعة مستحقة النهارده`, `<span class="num">${due}</span> follow-ups due today`)}</b><small>${L('كلمهم أو ابعتلهم واتساب، وغيّر الحالة', 'Call or WhatsApp them, then update the status')}</small></span></div>` : ''}
    <div class="kanban">${LEAD_COLS.map(([k, l, ic]) => { const list = rows.filter((x) => x.status === k); return `<div class="kcol k-${k}"><div class="kh">${icon(ic, 16)} <b>${l}</b><span class="tag num">${list.length}</span></div>
      ${list.map((x) => `<div class="kcard ${x.next_day && x.next_day <= state.today && !['won', 'lost'].includes(k) ? 'due' : ''}"><div class="row"><b>${esc(x.name)}</b>${x.source ? `<span class="tag">${esc(tr(x.source))}</span>` : ''}</div>
        ${x.note ? `<p class="small muted">${esc(x.note)}</p>` : ''}<div class="row small"><span class="muted num">${esc(x.phone)}</span>${x.next_day && !['won', 'lost'].includes(k) ? `<span class="${x.next_day <= state.today ? 'warn-ink' : 'muted'}">${icon('calendar-clock', 13)} ${dateAr(x.next_day)}</span>` : ''}</div>
        <div class="kact"><a class="ibtn wa-ic" href="${waLink(x.phone, L(`أهلاً ${first(x.name)}، معاك ${state.gym.name} 👋 حابين نعرف لو عندك أي سؤال عن الاشتراك أو تحب تيجي تجرب يوم مجاناً؟`, `Hi ${first(x.name)}, this is ${tr(state.gym.name)} 👋 Any questions about membership, or would you like a free trial day?`))}" target="_blank" rel="noopener" title="واتساب">${icon('message-circle', 16)}</a><a class="ibtn" href="tel:${esc(x.phone)}" title="اتصال">${icon('phone', 16)}</a>
          <select data-st="${x.id}">${LEAD_COLS.map(([v, t]) => `<option value="${v}" ${v === k ? 'selected' : ''}>${tr(t)}</option>`).join('')}</select>${k !== 'won' ? `<button class="ibtn" data-reg="${x.id}" title="سجّله عضو">${icon('user-plus', 16)}</button>` : ''}<button class="ibtn" data-note="${x.id}" title="ملاحظة وموعد">${icon('pencil', 15)}</button></div></div>`).join('') || `<p class="muted small" style="text-align:center;padding:14px 0">—</p>`}</div>`; }).join('')}</div>`);
  const lform = (x) => form(x ? 'متابعة العميل' : 'عميل جديد', [
    ...(x ? [] : [{ name: 'name', label: 'الاسم', required: true }, { name: 'phone', label: 'الجوال', required: true, ltr: true }, { name: 'source', label: 'جه منين؟', type: 'select', options: ['زيارة', 'إنستجرام', 'سناب شات', 'تيك توك', 'جوجل', 'صاحب عضو', 'أخرى'].map((v) => [v, v]) }]),
    { name: 'note', label: 'ملاحظة', type: 'textarea', value: x?.note }, { name: 'next_day', label: 'موعد المتابعة الجاية', type: 'date', value: x?.next_day || state.today },
  ], (d) => (x ? api('/leads/' + x.id, 'PUT', d) : api('/leads', 'POST', d)));
  on('#addl', () => lform());
  on('[data-note]', (b) => lform(rows.find((x) => x.id === +b.dataset.note)));
  $$('[data-st]').forEach((s) => { s.onchange = () => act(() => api('/leads/' + s.dataset.st, 'PUT', { status: s.value }), 'اتغيرت الحالة'); });
  on('[data-reg]', (b) => { const x = rows.find((y) => y.id === +b.dataset.reg); memberForm(null, { name: x.name, phone: x.phone }); });
}

/* ---------- التحديات ولوحة الأبطال ---------- */
async function challengesPage() {
  const [b, list] = await Promise.all([api('/leaderboard'), api('/challenges')]);
  const can = state.me.role !== 'member', podium = b.top.slice(0, 3);
  shell('challenges', `${head('التحديات ولوحة الأبطال', L(`نقاط ${MONTHS[+b.month.slice(5) - 1]}: الحضور 10، التمرين 5، الحصة 5`, `${MONTH_SHORT(b.month)} points: visit 10, workout 5, class 5`), can ? `<button class="btn" id="addch">${icon('plus', 17)} تحدي جديد</button>` : '')}
    ${b.me ? `<div class="notice ok">${icon('medal', 20)}<span><b>${L(`ترتيبك رقم ${b.me.rank} من ${b.total}`, `You're #${b.me.rank} of ${b.total}`)}</b><small>${L(`عندك ${b.me.points} نقطة الشهر ده`, `${b.me.points} points this month`)}</small></span></div>` : ''}
    <section class="grid g21"><div class="card"><div class="ch"><h2>${icon('crown', 18)} أبطال الشهر</h2></div>
      ${podium.length ? `<div class="podium">${[podium[1], podium[0], podium[2]].filter(Boolean).map((r) => `<div class="pod p${r.rank}">${av(r, r.rank === 1 ? 74 : 60)}<b>${esc(first(r.name))}</b><small class="num">${r.points}</small><i class="num">${r.rank}</i></div>`).join('')}</div>` : ''}
      <div class="list">${b.top.slice(3).map((r) => `<div class="${r.id === state.me.id ? 'me-row' : ''}"><span class="who"><span class="rank num">${r.rank}</span>${av(r, 36)}<span><b>${esc(r.name)}</b><small>${L(`<span class="num">${r.visits}</span> زيارة`, `<span class="num">${r.visits}</span> visits`)}</small></span></span><span class="tag acc num">${r.points}</span></div>`).join('')}</div></div>
      <div class="card"><div class="ch"><h2>${icon('star', 18)} إزاي تجمع نقاط</h2></div><div class="kv-list"><div><span>${icon('scan-line', 15)} ${tr('كل زيارة للصالة')}</span><b class="num">+10</b></div><div><span>${icon('dumbbell', 15)} ${tr('كل تمرين تخلصه من برنامجك')}</span><b class="num">+5</b></div><div><span>${icon('calendar-check', 15)} ${tr('كل حصة جماعية تحضرها')}</span><b class="num">+5</b></div></div></div></section>
    <div class="ch" style="margin:6px 0 -4px"><h2>التحديات</h2></div>
    <div class="grid g3">${list.map((c) => { const prog = c.mine ?? 0, done = prog >= c.target; return `<div class="pcard"><div class="pcard-img" style="${ph(c.photo || 'group')}"><div class="corner"><span class="tag">${c.active ? L(`لحد ${dateAr(c.end_day)}`, `Until ${dateAr(c.end_day)}`) : tr(c.start_day > state.today ? 'قريباً' : 'خلص')}</span></div><h2>${esc(c.title)}</h2><small>${icon('gift', 13)} ${esc(c.reward || '—')}</small></div>
      <div class="pcard-body">${state.me.role === 'member' ? `<div class="row small"><span>${done ? `<b class="ok-ink">${L('كمّلت التحدي 🎉', 'Challenge complete 🎉')}</b>` : L(`<span class="num">${prog}</span> من <span class="num">${c.target}</span>`, `<span class="num">${prog}</span> of <span class="num">${c.target}</span>`)}</span><b class="num">${Math.min(100, pct(prog, c.target))}%</b></div><div class="meter"><i style="width:${Math.min(100, pct(prog, c.target))}%"></i></div>`
        : `<div class="row small"><span class="muted">${L(`<span class="num">${c.joined}</span> مشترك · <span class="num">${c.done}</span> كمّلوا`, `<span class="num">${c.joined}</span> joined · <span class="num">${c.done}</span> completed`)}</span><span class="muted">${L('الهدف', 'Goal')} <span class="num">${c.target}</span></span></div>`}
        ${c.top.length ? `<div class="small-faces">${c.top.map((t) => av(t, 30)).join('')}<small class="muted">${L('الأوائل', 'Leaders')}</small></div>` : ''}
        ${can ? `<button class="btn ghost sm" data-delch="${c.id}" style="align-self:flex-start;color:var(--bad)">${icon('trash-2', 15)} حذف</button>` : ''}</div></div>`; }).join('') || `<div class="card">${empty('trophy', 'مفيش تحديات دلوقتي')}</div>`}</div>`);
  on('#addch', () => form('تحدي جديد', [
    { name: 'title', label: 'اسم التحدي', required: true, placeholder: 'مثال: 20 يوم حضور في الشهر' }, { name: 'kind', label: 'بيتحسب بإيه', type: 'select', options: [['checkins', 'أيام الحضور'], ['workouts', 'التمارين اللي خلصها']] },
    { name: 'target', label: 'الهدف (عدد)', type: 'number', required: true, value: 20 }, { html: '<div class="two">' }, { name: 'start_day', label: 'من', type: 'date', value: state.today }, { name: 'end_day', label: 'إلى', type: 'date', value: plusDays(state.today, 30) }, { html: '</div>' },
    { name: 'reward', label: 'الجايزة', placeholder: 'مثال: أسبوع مجاني' }, { html: photoPick('photo', 'cardio') },
  ], (d) => api('/challenges', 'POST', d)));
  on('[data-delch]', (b) => confirm(tr('حذف التحدي؟')) && act(() => api('/challenges/' + b.dataset.delch, 'DELETE')));
}

/* ---------- التقارير ---------- */
let repDays = 30;
async function reportsPage() {
  const from = plusDays(state.today, -(repDays - 1)), r = await api(`/reports?from=${from}&to=${state.today}`);
  const KIND = { sub: ['الاشتراكات', 'var(--accent)'], pt: ['التدريب الشخصي', '#7c9cff'], shop: ['المتجر', 'var(--warn)'] };
  const total = r.by_kind.reduce((a, k) => a + k.v, 0), mxHeat = Math.max(1, ...r.heat.flat());
  const hours = Array.from({ length: 19 }, (_, i) => i + 5), days = [6, 0, 1, 2, 3, 4, 5];
  let peak = { d: 0, h: 0, v: -1 }; r.heat.forEach((row, d) => row.forEach((v, h) => { if (v > peak.v) peak = { d, h, v }; }));
  shell('reports', `${head('التقارير', `${dateAr(from)} – ${dateAr(state.today)}`, `<span class="seg">${[7, 30, 90].map((k) => `<button data-days="${k}" class="${k === repDays ? 'on' : ''}">${L(`${k} يوم`, `${k} days`)}</button>`).join('')}</span>`)}
    <section class="grid g4">
      ${statCard('wallet', 'إجمالي الدخل', moneyBig(total), L(`<span class="num">${r.by_kind.reduce((a, k) => a + k.n, 0)}</span> عملية دفع`, `<span class="num">${r.by_kind.reduce((a, k) => a + k.n, 0)}</span> payments`), 'flat')}
      ${statCard('refresh-cw', 'نسبة التجديد', r.renewal.pct === null ? '—' : `<span class="num count">${r.renewal.pct}</span>%`, L(`<span class="num">${r.renewal.renewed}</span> جددوا من <span class="num">${r.renewal.ended}</span> اشتراك خلص`, `<span class="num">${r.renewal.renewed}</span> of <span class="num">${r.renewal.ended}</span> ended plans renewed`), r.renewal.pct !== null && r.renewal.pct < 50 ? 'down' : '')}
      ${statCard('clock', 'أزحم وقت', peak.v > 0 ? `<span style="font-size:20px">${tr(WD[peak.d])} ${time12(String(peak.h).padStart(2, '0') + ':00')}</span>` : '—', L(`<span class="num">${peak.v}</span> زيارة في الساعة دي`, `<span class="num">${peak.v}</span> visits in that hour`), 'flat')}
      ${statCard('user-plus', 'أعضاء جدد', `<span class="num count">${r.months.at(-1).joined}</span>`, L('الشهر ده', 'This month'), 'flat', r.months.map((m) => m.joined))}
    </section>
    <section class="grid g2">
      <div class="card"><div class="ch"><h2>الدخل حسب النوع</h2></div>${donut(r.by_kind.map((k) => ({ label: tr(KIND[k.kind]?.[0] || k.kind), value: Math.round(k.v), color: KIND[k.kind]?.[1] || 'var(--muted)' })), n(total), tr(state.gym.currency))}</div>
      <div class="card"><div class="ch"><h2>طرق الدفع</h2></div><div class="hbars">${r.by_method.map((m) => `<div><span>${esc(tr(m.method))}</span><i><b style="width:${pct(m.v, r.by_method[0].v)}%"></b></i><em>${money(m.v)}</em></div>`).join('') || empty('wallet', 'مفيش مدفوعات')}</div></div>
    </section>
    <div class="card"><div class="ch"><h2>${icon('clock', 18)} ساعات الذروة</h2><span class="muted small">${L('كل مربع = عدد الزيارات في الساعة دي', 'Each cell = visits in that hour')}</span></div>
      <div class="heat-wrap"><div class="heat" style="grid-template-columns: 74px repeat(${hours.length}, 1fr)"><span></span>${hours.map((h) => `<small class="num">${h % 12 || 12}</small>`).join('')}
        ${days.map((d) => `<small>${tr(WD[d]).slice(0, lang === 'en' ? 3 : 10)}</small>${hours.map((h) => { const v = r.heat[d][h]; return `<i title="${v}" style="--a:${(v / mxHeat).toFixed(2)}">${v || ''}</i>`; }).join('')}`).join('')}</div></div></div>
    <section class="grid g2">
      <div class="card"><div class="ch"><h2>الباقات الأكثر مبيعاً</h2></div><div class="table-wrap"><table><thead><tr><th>الباقة</th><th>العدد</th><th>الدخل</th></tr></thead><tbody>${r.by_plan.map((p) => `<tr><td><b style="font-weight:600">${esc(tr(p.plan_name))}</b></td><td class="num">${p.n}</td><td>${money(p.v)}</td></tr>`).join('') || `<tr><td colspan="3">${empty('credit-card', 'مفيش اشتراكات في الفترة دي')}</td></tr>`}</tbody></table></div>
        ${r.discounts.length ? `<div class="ch" style="margin-top:16px"><h2>${icon('percent', 16)} أكواد الخصم</h2></div><div class="list">${r.discounts.map((d) => `<div><b data-raw>${esc(d.code)}</b><span class="muted small">${L(`<span class="num">${d.n}</span> مرة · خصم`, `<span class="num">${d.n}</span> uses · off`)} ${money(d.v)}</span></div>`).join('')}</div>` : ''}</div>
      <div class="card"><div class="ch"><h2>أداء المدربين</h2></div><div class="table-wrap"><table><thead><tr><th>المدرب</th><th>متدربين</th><th class="hide-m">زيارات متدربينه</th><th>حصص خاصة</th><th>التقييم</th></tr></thead><tbody>${r.coaches.map((c) => `<tr><td>${who(c, '', 34)}</td><td class="num">${c.members}</td><td class="hide-m num">${c.visits}</td><td class="num">${c.pt_sessions}</td><td>${c.rating ? `<span class="stars-sm">${icon('star', 14)} <b class="num">${c.rating}</b></span>` : '—'}</td></tr>`).join('')}</tbody></table></div></div>
    </section>
    <section class="grid g21"><div class="card"><div class="ch"><h2>الزيارات والأعضاء الجدد</h2></div>${bars(r.months.map((m, i) => ({ label: MONTH_SHORT(m.month), value: m.visits, on: i === r.months.length - 1 })))}</div>
      <div class="card"><div class="ch"><h2>${icon('download', 18)} تصدير Excel</h2></div><div class="list exports">${[['members', 'الأعضاء', 'users'], ['payments', 'المدفوعات', 'wallet'], ['checkins', 'الحضور', 'scan-line'], ['sales', 'مبيعات المتجر', 'shopping-bag'], ['expenses', 'المصروفات', 'banknote']].map(([k, l, ic]) => `<a href="/api/export/${k}.csv" download><span class="who"><span class="stat-ic" style="margin:0">${icon(ic, 17)}</span><b>${tr(l)}</b></span>${icon('download', 17)}</a>`).join('')}</div></div></section>`);
  on('[data-days]', (b) => { repDays = +b.dataset.days; route(); });
}

/* ---------- الفاتورة الضريبية ---------- */
async function invoicePage(id) {
  const v = await api('/invoices/' + id);
  shell(state.me.role === 'member' ? 'plan' : 'money', `<a class="back no-print" href="#/${state.me.role === 'member' ? 'plan' : 'money'}">${icon('arrow-right', 16)} رجوع</a>
    <div class="invoice card"><div class="inv-head"><div><span class="brand-mark">${icon('dumbbell', 22)}</span><div><b>${esc(v.gym.name)}</b><small>${esc(v.gym.city || '')}${v.gym.phone ? ` · <span class="num">${esc(v.gym.phone)}</span>` : ''}</small>${v.gym.vat_number ? `<small>${v.gym.country === 'EG' ? L('رقم التسجيل الضريبي', 'Tax reg. No.') : L('الرقم الضريبي', 'VAT No.')} <span class="num">${esc(v.gym.vat_number)}</span></small>` : ''}</div></div>
      <div class="inv-title"><h1>${v.gym.country === 'EG' ? L('إيصال ضريبي', 'Tax receipt') : L('فاتورة ضريبية مبسطة', 'Simplified tax invoice')}</h1><small class="num" data-raw>${v.number}</small><small>${dateAr(v.date)}</small></div></div>
      <div class="inv-to"><small>${L('العميل', 'Customer')}</small><b>${esc(v.member.name)}</b><small class="num">${esc(v.member.phone)}</small></div>
      <table><thead><tr><th>${L('البيان', 'Description')}</th><th>${L('المبلغ', 'Amount')}</th></tr></thead><tbody><tr><td>${esc(v.description || tr(v.kind === 'shop' ? 'المتجر' : 'اشتراك'))}</td><td>${money(v.subtotal)}</td></tr></tbody></table>
      <div class="inv-foot">${v.qr ? `<div class="qr-box" style="width:150px;margin:0">${v.qr}</div>` : '<span></span>'}<div class="kv-list" style="min-width:240px"><div><span>${L('المبلغ قبل الضريبة', 'Subtotal')}</span><span>${money(v.subtotal)}</span></div><div><span>${L(`ضريبة القيمة المضافة ${v.rate}%`, `VAT ${v.rate}%`)}</span><span>${money(v.vat)}</span></div><div class="total"><b>${L('الإجمالي', 'Total')}</b><b>${money(v.total)}</b></div><div><span>${L('طريقة الدفع', 'Payment')}</span><span>${esc(tr(v.method))}</span></div></div></div>
      ${v.gym.vat_number ? '' : `<p class="muted small no-print">${icon('circle-alert', 14)} ${L(v.gym.country === 'EG' ? 'ضيف رقم التسجيل الضريبي للصالة من الإعدادات عشان يظهر في الإيصال.' : 'ضيف الرقم الضريبي للصالة من الإعدادات عشان يظهر في الفاتورة والـQR.', 'Add the gym VAT number in Settings so it appears on the invoice and QR.')}</p>`}</div>
    <div class="no-print" style="display:flex;gap:8px"><button class="btn" onclick="print()">${icon('printer', 17)} طباعة / PDF</button>${state.me.role === 'owner' ? `<a class="btn wa" target="_blank" rel="noopener" href="${waLink(v.member.phone, L(`فاتورتك من ${v.gym.name}: ${v.number} بمبلغ ${n(v.total, 2)}`, `Your invoice from ${tr(v.gym.name)}: ${v.number}, total ${n(v.total, 2)}`))}">${icon('message-circle', 17)} واتساب</a>` : ''}</div>`);
}

/* ---------- قوالب التمارين ---------- */
async function templatesPage() {
  const [list, members] = await Promise.all([api('/templates'), api('/members')]);
  shell('templates', `${head('مكتبة قوالب التمارين', 'اكتب البرنامج مرة، ووزعه على متدربين كتير بضغطة', `<button class="btn" id="addt">${icon('plus', 17)} قالب جديد</button>`)}
    <div class="grid g3">${list.map((t) => `<div class="pcard"><div class="pcard-img" style="${ph(t.focus || 'arms')}"><div class="corner"><span class="tag">${esc(t.coach_name || '')}</span></div><h2>${esc(t.title)}</h2><small><span class="num">${t.exercises.length}</span> ${L('تمارين', 'exercises')}</small></div>
      <div class="pcard-body"><div>${t.exercises.map((e, i) => `<div class="ex"><i class="num">${i + 1}</i><span><b>${esc(e.name)}</b>${e.weight ? `<small>${esc(e.weight)}</small>` : ''}</span><em class="num">${esc(e.sets)} × ${esc(e.reps)}</em></div>`).join('')}</div>
        <div style="display:flex;gap:8px;margin-top:auto"><button class="btn" style="flex:1" data-assign="${t.id}">${icon('send', 16)} وزّعه على متدربين</button>${t.mine || isFull() ? `<button class="btn danger sm" data-delt="${t.id}">${icon('trash-2', 15)}</button>` : ''}</div></div></div>`).join('') || `<div class="card">${empty('list-checks', 'لسه مفيش قوالب')}</div>`}</div>`);
  on('#addt', () => {
    const row = () => `<div class="exrow"><input placeholder="التمرين" data-k="name"><input placeholder="جولات" data-k="sets"><input placeholder="عدّات" data-k="reps"><input placeholder="الوزن" data-k="weight"><button type="button" data-rm>${icon('x', 15)}</button></div>`;
    form('قالب جديد', [{ name: 'title', label: 'اسم القالب', required: true, placeholder: 'مثال: يوم أرجل للمبتدئين' }, { html: photoPick('focus', 'legs') },
      { html: `<div class="small muted" style="margin-bottom:6px">التمارين</div><div id="exs">${row()}${row()}${row()}</div><button type="button" class="btn ghost sm" id="addex" style="margin-bottom:14px">${icon('plus', 15)} تمرين</button>` }],
    (d, f) => { d.exercises = $$('.exrow', f).map((r) => Object.fromEntries($$('input', r).map((i) => [i.dataset.k, i.value]))); return api('/templates', 'POST', d); },
    { setup: (f) => { $('#addex', f).onclick = () => $('#exs', f).insertAdjacentHTML('beforeend', row()); $('#exs', f).onclick = (e) => { e.target.closest('[data-rm]')?.parentElement.remove(); }; } });
  });
  on('[data-delt]', (b) => confirm(tr('حذف القالب؟')) && act(() => api('/templates/' + b.dataset.delt, 'DELETE')));
  on('[data-assign]', (b) => {
    const t = list.find((x) => x.id === +b.dataset.assign);
    form(L(`توزيع: ${t.title}`, `Assign: ${tr(t.title)}`), [{ name: 'day', label: 'اليوم في البرنامج', type: 'select', options: [['', 'أي يوم'], ...WEEK.map((d) => [d, d])] },
      { html: `<div class="row small" style="margin-bottom:6px"><span class="muted">${tr('المتدربين')}</span><button type="button" class="link small" id="all">${tr('اختار الكل')}</button></div><div class="pick-list">${members.map((m) => `<label class="chk">${av(m, 30)}<span style="flex:1">${esc(m.name)}</span><input type="checkbox" value="${m.id}"></label>`).join('')}</div>` }],
    async (d, f) => { const ids = $$('.pick-list input:checked', f).map((i) => +i.value); const r = await api(`/templates/${t.id}/assign`, 'POST', { member_ids: ids, day: d.day }); toast(L(`اتوزع على ${r.assigned} متدرب`, `Assigned to ${r.assigned} trainees`)); },
    { ok: 'توزيع', setup: (f) => { $('#all', f).onclick = () => $$('.pick-list input', f).forEach((i) => { i.checked = true; }); } });
  });
}

/* ---------- الأجهزة والصيانة ---------- */
async function equipmentPage() {
  const list = await api('/equipment'), owner = state.me.role === 'owner';
  const ST = { ok: ['ok', 'شغال'], broken: ['bad', 'عطلان'], maintenance: ['warn', 'في الصيانة'] };
  const due = list.filter((e) => e.due).length;
  shell('equipment', `${head('الأجهزة والصيانة', L(`<span class="num">${list.length}</span> جهاز · <span class="num">${due}</span> محتاج متابعة`, `<span class="num">${list.length}</span> machines · <span class="num">${due}</span> need attention`), owner && isFull() ? `<button class="btn" id="adde">${icon('plus', 17)} جهاز جديد</button>` : '')}
    <div class="grid g3">${list.map((e) => `<div class="card eq ${e.status}"><div class="row"><span class="who"><span class="stat-ic" style="margin:0">${icon(e.status === 'ok' ? 'wrench' : 'circle-alert', 18)}</span><span><b>${esc(e.name)}</b><small>${esc(e.area)}</small></span></span><span class="tag ${ST[e.status][0]}">${ST[e.status][1]}</span></div>
      <div class="kv-list" style="margin-top:12px"><div><span>${tr('آخر صيانة')}</span><span>${dateAr(e.last_service)}</span></div><div><span>${tr('الصيانة الجاية')}</span><span class="${e.next_service <= state.today ? 'warn-ink' : ''}">${dateAr(e.next_service)}</span></div></div>
      ${e.logs.length ? `<div class="eq-log">${e.logs.slice(0, 2).map((l) => `<small>${icon(l.kind === 'broken' ? 'circle-alert' : 'check', 12)} ${dateAr(l.day)} · ${tr({ broken: 'بلاغ عطل', service: 'صيانة دورية', repair: 'تصليح' }[l.kind])}${l.note ? ` · ${esc(l.note)}` : ''}${l.cost ? ` · ${money(l.cost)}` : ''}</small>`).join('')}</div>` : ''}
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">${e.status !== 'broken' ? `<button class="btn ghost sm" data-log="${e.id}:broken">${icon('circle-alert', 15)} بلّغ عن عطل</button>` : ''}${owner ? `<button class="btn sm" data-log="${e.id}:${e.status === 'ok' ? 'service' : 'repair'}">${icon('wrench', 15)} ${e.status === 'ok' ? tr('سجّل صيانة') : tr('اتصلح')}</button>` : ''}</div></div>`).join('') || `<div class="card">${empty('wrench', 'ضيف أجهزة الصالة')}</div>`}</div>`);
  on('#adde', () => form('جهاز جديد', [{ name: 'name', label: 'اسم الجهاز', required: true }, { name: 'area', label: 'المكان', placeholder: 'الكارديو، الأوزان' }, { name: 'every_days', label: 'صيانة كل كام يوم', type: 'number', value: 90 }, { name: 'last_service', label: 'آخر صيانة', type: 'date', value: state.today }], (d) => api('/equipment', 'POST', d)));
  on('[data-log]', (b) => {
    const [id, kind] = b.dataset.log.split(':');
    form(tr({ broken: 'بلاغ عطل', service: 'صيانة دورية', repair: 'تصليح' }[kind]), [{ name: 'note', label: 'التفاصيل', placeholder: kind === 'broken' ? 'إيه المشكلة؟' : 'اختياري' }, ...(kind === 'broken' ? [] : [{ name: 'cost', label: 'التكلفة (بتتسجل في المصروفات)', type: 'number', step: 'any', value: 0 }])],
      (d) => api(`/equipment/${id}/log`, 'POST', { ...d, kind }));
  });
}

/* ---------- العقد والإقرار الصحي (المتدرب) ---------- */
async function contractPage() {
  const c = await api('/contract');
  shell('account', `${head('عقد الاشتراك', esc(c.gym))}
    ${c.signed_at ? `<div class="notice ok">${icon('shield-check', 20)}<span><b>${L('وقّعت العقد', 'You signed the contract')}</b><small>${dateAr(c.signed_at.slice(0, 10))}</small></span></div>` : ''}
    <div class="card contract"><div class="ch"><h2>${icon('file-text', 18)} شروط الاشتراك</h2></div><div class="contract-text">${esc(c.text).replace(/\n/g, '<br>')}</div></div>
    ${c.signed_at ? '' : `<form id="sg" class="card"><div class="ch"><h2>${icon('heart-pulse', 18)} الإقرار الصحي</h2></div><div class="err" hidden></div>
      <div class="list">${c.health.map((h, i) => `<label class="yn"><span>${esc(h)}</span><span class="seg"><input type="radio" name="h${i}" value="0" checked id="h${i}n"><label for="h${i}n">${tr('لا')}</label><input type="radio" name="h${i}" value="1" id="h${i}y"><label for="h${i}y">${tr('نعم')}</label></span></label>`).join('')}</div>
      <label style="margin-top:14px">أي ملاحظة صحية للمدرب<input name="note" placeholder="اختياري"></label>
      <div class="ch" style="margin-top:10px"><h2>${icon('pen-line', 18)} توقيعك</h2><button type="button" class="link small" id="clr">مسح</button></div>
      <canvas id="pad" class="pad"></canvas><p class="muted small">${L('ارسم توقيعك بصباعك أو بالماوس', 'Sign with your finger or mouse')}</p>
      <button class="btn big">${icon('shield-check', 18)} أوافق وأوقّع</button></form>`}`);
  const pad = $('#pad'); if (!pad) return;
  const r = pad.getBoundingClientRect(); pad.width = r.width * 2; pad.height = r.height * 2;
  const g = pad.getContext('2d'); g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  let drawing = false, drawn = false;
  const pos = (e) => { const b = pad.getBoundingClientRect(); return [(e.clientX - b.left) * 2, (e.clientY - b.top) * 2]; };
  pad.onpointerdown = (e) => { drawing = true; pad.setPointerCapture(e.pointerId); g.beginPath(); g.moveTo(...pos(e)); };
  pad.onpointermove = (e) => { if (!drawing) return; g.lineTo(...pos(e)); g.stroke(); drawn = true; };
  pad.onpointerup = () => { drawing = false; };
  $('#clr').onclick = () => { g.clearRect(0, 0, pad.width, pad.height); drawn = false; };
  $('#sg').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    if (!drawn) { const box = $('.err', f); box.textContent = tr('ارسم توقيعك الأول'); box.hidden = false; return; }
    try { await api('/member/sign', 'POST', { signature: pad.toDataURL('image/png'), answers: c.health.map((_, i) => f[`h${i}`].value === '1'), note: f.note.value }); state.me.signed_at = new Date().toISOString(); toast('شكراً، اتسجل توقيعك'); route(); }
    catch (err) { const box = $('.err', f); box.textContent = err.message; box.hidden = false; }
  };
}

/* ---------- التدريب الشخصي (المتدرب) ---------- */
async function memberPtPage() {
  const list = await api('/member/pt');
  shell('pt', `${head('التدريب الشخصي', '')}
    ${list.length ? list.map((p) => `<div class="card"><div class="row" style="align-items:center;gap:16px">${ring((p.sessions - p.used) / p.sessions, p.sessions - p.used, tr('حصة باقية'))}<div style="flex:1"><small class="muted">${esc(tr(p.name))}</small><h2 style="margin:2px 0 8px">${L(`مع كابتن ${first(p.coach_name)}`, `With coach ${tr(first(p.coach_name))}`)}</h2>
      <div class="sess">${Array.from({ length: p.sessions }, (_, i) => `<i class="${i < p.used ? 'on' : ''}"></i>`).join('')}</div></div>${av({ id: p.coach_user_id, name: p.coach_name, photo_v: p.coach_photo_v }, 56)}</div>
      ${p.log.length ? `<div class="list" style="margin-top:14px">${p.log.map((l, i) => `<div><span><b>${L(`حصة ${p.used - i}`, `Session ${p.used - i}`)}</b>${l.note ? ` <small class="muted">· ${esc(l.note)}</small>` : ''}</span><small class="muted">${dateAr(l.day)}</small></div>`).join('')}</div>` : ''}</div>`).join('')
    : `<div class="promo" style="${ph('arms')}"><span class="kick">${icon('dumbbell', 15)} ${L('تدريب شخصي', 'Personal training')}</span><b>${L('مدرب معاك خطوة بخطوة، ونتيجة أسرع. اسأل الاستقبال عن الباقات.', 'A coach with you every step, faster results. Ask reception about packages.')}</b></div>`}`);
}

/* ---------- تقييم المدرب ---------- */
async function rateCoach(coach) {
  const cur = await api('/member/rate');
  let stars = cur?.stars || 0;
  const el = sheet(`<div style="text-align:center"><h2>${L(`قيّم كابتن ${first(coach.name)}`, `Rate coach ${tr(first(coach.name))}`)}</h2><p class="muted small">${L('تقييمك بيوصل للإدارة بس', 'Only management sees your rating')}</p>
    <div class="stars-pick">${[1, 2, 3, 4, 5].map((k) => `<button data-star="${k}">${icon('star', 34)}</button>`).join('')}</div>
    <textarea id="rc" placeholder="${tr('اكتب رأيك (اختياري)')}" style="margin:14px 0">${esc(cur?.comment || '')}</textarea>
    <div class="actions"><button class="btn" id="sendr">إرسال</button><button class="btn line" data-x>إلغاء</button></div></div>`);
  const paint = () => $$('[data-star]', el).forEach((b) => b.classList.toggle('on', +b.dataset.star <= stars));
  paint();
  $$('[data-star]', el).forEach((b) => { b.onclick = () => { stars = +b.dataset.star; paint(); }; });
  $('#sendr', el).onclick = () => { if (!stars) return toast('اختار من 1 لـ 5 نجوم'); act(async () => { await api('/member/rate', 'POST', { stars, comment: $('#rc', el).value }); closeModal(); }, 'شكراً على تقييمك'); };
}

/* ---------- ملف العضو: التدريب الشخصي وصور التقدم والإقرار ---------- */
function memberPtTab(d, id) {
  const owner = state.me.role === 'owner';
  return `<div class="row"><span class="muted">${L('باقات التدريب الشخصي وعدد الحصص', 'Personal training packages and sessions')}</span>${owner ? `<button class="btn" id="sellpt">${icon('plus', 18)} باقة تدريب</button>` : ''}</div>
    ${d.pt.length ? `<div class="grid g2">${d.pt.map((p) => `<div class="card"><div class="row" style="gap:14px">${ring((p.sessions - p.used) / p.sessions, p.sessions - p.used, tr('حصة باقية'))}<div style="flex:1"><b>${esc(tr(p.name))}</b><p class="muted small">${L('مع', 'With')} ${esc(p.coach_name)} · ${dateAr(p.created_day)}</p><div class="sess">${Array.from({ length: p.sessions }, (_, i) => `<i class="${i < p.used ? 'on' : ''}"></i>`).join('')}</div></div></div>
      ${p.used < p.sessions && (owner || p.coach_id === state.me.id) ? `<button class="btn sm" style="margin-top:12px" data-sess="${p.id}">${icon('check', 15)} سجّل حصة النهارده</button>` : p.used >= p.sessions ? `<span class="tag warn" style="margin-top:12px">${tr('الباقة خلصت')}</span>` : ''}</div>`).join('')}</div>` : `<div class="card">${empty('dumbbell', 'مفيش تدريب شخصي')}</div>`}`;
}
function wireMemberExtras(d, id) {
  on('#sellpt', async () => {
    const [pk, coaches] = await Promise.all([api('/pt-packages'), api('/coaches')]);
    if (!pk.length) return toast('ضيف باقات التدريب الشخصي من المالية');
    form('باقة تدريب شخصي', [
      { name: 'package_id', label: 'الباقة', type: 'select', options: pk.map((p) => [p.id, `${tr(p.name)} · ${n(p.price)} ${tr(state.gym.currency)}`]) },
      { name: 'coach_id', label: 'المدرب', type: 'select', value: d.member.coach_id ?? '', options: coaches.map((c) => [c.id, c.name]) },
      { name: 'paid', label: 'المبلغ المدفوع الآن (اتركه فارغاً إذا دفع كامل السعر)', type: 'number', step: 'any' },
      { name: 'method', label: 'طريقة الدفع', type: 'select', options: [['نقدي', 'نقدي'], ['شبكة', 'شبكة'], ['تحويل', 'تحويل بنكي']] },
    ], (v) => api(`/members/${id}/pt`, 'POST', v), { ok: 'تأكيد' });
  });
  on('[data-sess]', (b) => form('تسجيل حصة', [{ name: 'note', label: 'اتمرنتوا على إيه؟', placeholder: 'مثال: صدر وترايسبس' }], async (v) => { const r = await api(`/pt/${b.dataset.sess}/session`, 'POST', v); toast(L(`اتسجلت، باقي ${r.left}`, `Logged, ${r.left} left`)); }));
  on('#addphoto', () => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    inp.onchange = async () => {
      const file = inp.files[0]; if (!file) return;
      try { const bmp = await createImageBitmap(file), sc = Math.min(1, 900 / Math.max(bmp.width, bmp.height)), c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * sc), height: Math.round(bmp.height * sc) });
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); await api(`/members/${id}/photos`, 'POST', { data: c.toDataURL('image/jpeg', 0.82) }); toast('اتضافت الصورة'); route(); } catch (e) { toast(e.message); }
    };
    inp.click();
  });
  on('[data-delph]', (b) => confirm(tr('حذف الصورة؟')) && act(() => api('/progress-photo/' + b.dataset.delph, 'DELETE')));
}
function inbodyCards(rows) {
  const keys = [['body_fat', 'الدهون', '%', true], ['muscle', 'العضل', L('كجم', 'kg'), false], ['water', 'الماء', '%', false], ['waist', 'الوسط', L('سم', 'cm'), true], ['visceral', 'دهون حشوية', '', true]];
  const cards = keys.map(([k, l, u, lowGood]) => { const pts = rows.filter((r) => r[k] != null); if (!pts.length) return ''; const last = pts.at(-1)[k], d = pts.length > 1 ? Math.round((last - pts[0][k]) * 10) / 10 : null, good = d === null ? null : lowGood ? d < 0 : d > 0;
    return `<div class="card"><small class="muted">${tr(l)}</small><b class="num" style="font-size:22px;display:block">${last}<em style="font-size:13px;color:var(--muted);font-style:normal"> ${u}</em></b>${d !== null && d !== 0 ? `<small class="${good ? 'ok-ink' : 'bad-ink'} num">${d > 0 ? '+' : ''}${d}</small>` : '<small>&nbsp;</small>'}</div>`; }).join('');
  return cards ? `<div class="ch" style="margin:4px 0 -4px"><h2>${icon('ruler', 17)} ${L('قياسات InBody', 'InBody')}</h2></div><div class="inbody">${cards}</div>` : '';
}
function photosCard(d, id, canAdd = true) {
  const ph2 = d.photos;
  const cmp = ph2.length >= 2 ? `<div class="ba"><figure><img src="/api/progress-photo/${ph2[0].id}" alt=""><figcaption>${L('قبل', 'Before')} · ${dateAr(ph2[0].day)}</figcaption></figure><figure><img src="/api/progress-photo/${ph2.at(-1).id}" alt=""><figcaption>${L('بعد', 'After')} · ${dateAr(ph2.at(-1).day)}</figcaption></figure></div>` : '';
  return `<div class="card"><div class="ch"><h2>${icon('image-plus', 18)} ${L('صور قبل وبعد', 'Before & after')}</h2>${canAdd ? `<button class="btn ghost sm" id="addphoto">${icon('camera', 15)} ${tr('صورة جديدة')}</button>` : ''}</div>
    ${cmp}${ph2.length ? `<div class="thumbs">${ph2.map((p) => `<span><img src="/api/progress-photo/${p.id}" alt="" loading="lazy"><small>${dateAr(p.day)}</small><button data-delph="${p.id}" title="حذف">${icon('x', 13)}</button></span>`).join('')}</div>` : empty('image-plus', 'صوّر نفسك كل شهر وشوف الفرق')}</div>`;
}
function healthCard(d) {
  const h = d.health, m = d.member;
  return `<div class="card"><div class="ch"><h2>${icon('shield-check', 18)} ${L('العقد والإقرار الصحي', 'Contract & health')}</h2>${m.signed_at ? `<span class="tag ok">${L('وقّع', 'Signed')} ${dateAr(m.signed_at.slice(0, 10))}</span>` : `<span class="tag warn">${L('لسه ما وقّعش', 'Not signed yet')}</span>`}</div>
    ${h ? `<div class="kv-list">${h.answers.map((a) => `<div><span>${esc(tr(a.q))}</span><span class="tag ${a.yes ? 'warn' : ''}">${tr(a.yes ? 'نعم' : 'لا')}</span></div>`).join('')}${h.note ? `<div><span>${tr('ملاحظة')}</span><span>${esc(h.note)}</span></div>` : ''}</div>
      <img class="sig" src="/api/users/${m.id}/signature" alt="">` : `<p class="muted small">${L('العضو بيوقّع من التطبيق بتاعه، وبيظهرله تنبيه لحد ما يوقّع.', 'The member signs from their app and keeps getting a reminder until they do.')}</p>`}</div>`;
}

/* ---------- الإعدادات: تبويبات ---------- */
const SET_TABS = [['', 'القواعد والأوقات', 'settings'], ['gym', 'بيانات الصالة', 'receipt'], ['contract', 'العقد', 'file-text'], ['staff', 'الموظفين', 'user-cog'], ['audit', 'سجل العمليات', 'history']];
const AUDIT = [[/^\/members\/\d+\/subscriptions/, 'اشتراك أو تجديد', 'credit-card'], [/^\/members\/\d+\/checkin|^\/checkin-code|^\/member\/checkin/, 'تسجيل حضور', 'scan-line'], [/^\/members\/\d+\/pt$/, 'بيع تدريب شخصي', 'dumbbell'], [/^\/pt\/\d+\/session/, 'حصة تدريب شخصي', 'dumbbell'],
  [/^\/members\/\d+\/freezes|^\/freezes/, 'تجميد اشتراك', 'snowflake'], [/^\/members$/, 'عضو جديد', 'user-plus'], [/^\/members\/\d+$/, 'تعديل عضو', 'pencil'], [/^\/sales/, 'بيع من المتجر', 'shopping-bag'], [/^\/products/, 'تعديل المتجر', 'package'], [/^\/expenses/, 'مصروف', 'banknote'],
  [/^\/subscriptions\/\d+\/payments|^\/renewals/, 'تحصيل أو تجديد', 'wallet'], [/^\/settings|^\/gym|^\/contract/, 'تعديل الإعدادات', 'settings'], [/^\/plans|^\/pt-packages|^\/codes/, 'باقات وعروض', 'percent'], [/^\/coaches|^\/staff/, 'الفريق', 'users'],
  [/^\/leads/, 'عميل محتمل', 'user-plus'], [/^\/classes/, 'الحصص', 'calendar-days'], [/^\/workouts|^\/templates|^\/members\/\d+\/workouts/, 'برامج التمرين', 'list-checks'], [/^\/equipment/, 'الأجهزة', 'wrench'], [/^\/challenges/, 'التحديات', 'trophy'], [/^\/login|^\/logout/, 'دخول وخروج', 'log-out']];
async function settingsHub(tab = '') {
  if (!isFull()) { location.hash = '#/'; return; }
  const top = () => `${head('إعدادات الصالة', '')}${chipsNav('settings', SET_TABS, tab)}`;
  if (!tab) { await settingsPage(); $('.main .head').insertAdjacentHTML('afterend', chipsNav('settings', SET_TABS, '')); return; }
  if (tab === 'gym') {
    const g = state.gym;
    shell('settings', `${top()}<form id="gf" class="card" style="max-width:640px"><div class="err" hidden></div><label>اسم الصالة<input name="name" value="${esc(g.name)}" required></label><div class="two"><label>المدينة<input name="city" value="${esc(g.city || '')}"></label><label>الجوال<input name="phone" value="${esc(g.phone || '')}" dir="ltr" style="text-align:right"></label></div>
      <label>${L('الدولة', 'Country')}<select name="country">${[['SA', L('السعودية (ر.س، ضريبة 15%)', 'Saudi Arabia (SAR, 15% VAT)')], ['EG', L('مصر (ج.م، ضريبة 14%)', 'Egypt (EGP, 14% VAT)')]].map(([k, l]) => `<option value="${k}" ${(g.country || 'SA') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><p class="muted small" style="margin:-6px 0 14px">${L('الدولة بتغيّر العملة ونسبة الضريبة وشكل الفاتورة والتوقيت وكود الواتساب', 'Country sets currency, VAT rate, invoice format, time zone and WhatsApp code')}</p>
      <label>${(g.country || 'SA') === 'EG' ? L('رقم التسجيل الضريبي (9 أرقام)', 'Tax registration No. (9 digits)') : L('الرقم الضريبي (15 رقم)', 'VAT number (15 digits)')}<input name="vat_number" value="${esc(g.vat_number || '')}" dir="ltr" style="text-align:right" placeholder="${(g.country || 'SA') === 'EG' ? 'xxxxxxxxx' : '3xxxxxxxxxxxxx3'}"></label><p class="muted small" style="margin:-6px 0 14px">${(g.country || 'SA') === 'EG' ? L('بيظهر في الإيصال الضريبي. الأسعار شاملة ضريبة 14%. الربط مع منظومة الإيصال الإلكتروني لمصلحة الضرائب هيتعمل لما الصالة تسجل فيها.', 'Shown on the tax receipt. Prices include 14% VAT. Linking to the Egyptian e-receipt system comes once the gym registers.') : L('بيظهر في الفاتورة الضريبية المبسطة وفي رمز QR بتاعها (المرحلة الأولى من الفوترة الإلكترونية). الأسعار شاملة ضريبة 15%.', 'Shown on the simplified tax invoice and its QR (e-invoicing phase 1). Prices include 15% VAT.')}</p>
      <button class="btn">${icon('check', 17)} حفظ</button></form>`);
    $('#gf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('/gym', 'PUT', Object.fromEntries(new FormData(f))); const me = await api('/me'); state.gym = me.gym; toast('تم الحفظ'); route(); } catch (err) { const b = $('.err', f); b.textContent = err.message; b.hidden = false; } };
  } else if (tab === 'contract') {
    const c = await api('/contract');
    shell('settings', `${top()}<form id="cf" class="card"><div class="ch"><h2>${icon('file-text', 18)} نص عقد الاشتراك</h2></div><textarea name="text" style="min-height:280px;line-height:1.9">${esc(c.text)}</textarea>
      <p class="muted small" style="margin:8px 0 14px">${L('العضو بيقرا العقد ويجاوب على أسئلة الإقرار الصحي ويوقّع بصباعه من التطبيق. لو قال "نعم" على أي سؤال، مدربه بيوصله تنبيه.', 'Members read the contract, answer the health questions and sign with their finger in the app. A "yes" answer alerts their coach.')}</p>
      <div class="ch"><h2>${icon('heart-pulse', 18)} أسئلة الإقرار الصحي</h2></div><ul class="qlist">${c.health.map((h) => `<li>${esc(h)}</li>`).join('')}</ul><button class="btn">${icon('check', 17)} حفظ العقد</button></form>`);
    $('#cf').onsubmit = (e) => { e.preventDefault(); act(() => api('/contract', 'PUT', { text: e.target.text.value }), 'تم الحفظ'); };
  } else if (tab === 'staff') {
    const list = await api('/staff');
    shell('settings', `${top()}<div class="row" style="margin-bottom:-4px"><span class="muted">${L('موظف الاستقبال بيسجل الأعضاء والحضور والاشتراكات والمتجر، ومش بيشوف المصروفات والتقارير والإعدادات.', 'Reception can register members, check-ins, plans and shop sales, but not expenses, reports or settings.')}</span><button class="btn" id="adds">${icon('plus', 17)} موظف استقبال</button></div>
      <div class="grid g3">${list.map((u) => `<div class="card coach-card">${av(u, 72)}<h2>${esc(u.name)}</h2><span class="tag ${u.perm ? '' : 'acc'}" style="margin-top:6px">${u.perm ? tr('استقبال') : tr('مالك الصالة')}</span><div class="kv"><div><b class="num" style="font-size:15px">${esc(u.phone)}</b><small>الجوال</small></div></div>${u.perm ? `<button class="btn danger sm" data-dels="${u.id}">إيقاف الحساب</button>` : ''}</div>`).join('')}</div>`);
    on('#adds', () => form('موظف استقبال جديد', [{ name: 'name', label: 'الاسم', required: true }, { name: 'phone', label: 'رقم الجوال (يدخل به التطبيق)', required: true, ltr: true }, { name: 'password', label: 'كلمة السر', type: 'password', required: true }], (d) => api('/staff', 'POST', d)));
    on('[data-dels]', (b) => confirm(tr('إيقاف حساب الموظف؟')) && act(() => api('/staff/' + b.dataset.dels, 'DELETE'), 'تم الإيقاف'));
  } else {
    const rows = await api('/audit');
    const lab = (p) => AUDIT.find(([r]) => r.test(p)) || [null, 'عملية', 'history'];
    shell('settings', `${top()}<div class="card"><div class="list audit">${rows.map((a) => { const [, l, ic] = lab(a.path); return `<div><span class="who"><span class="stat-ic" style="margin:0">${icon(ic, 17)}</span><span><b>${tr(l)}</b><small>${esc(a.name || '—')} · ${tr(a.perm ? 'استقبال' : ROLE[a.role] || '')}</small></span></span><small class="muted"><span class="num">${a.at.slice(11, 16)}</span> · ${dateAr(a.at.slice(0, 10))}</small></div>`; }).join('') || empty('history', 'لسه مفيش عمليات')}</div></div>`);
  }
}

/* ---------- حصص: قائمة الحاضرين ---------- */
async function rosterSheet(id) {
  const r = await api(`/classes/${id}/roster`);
  const el = sheet(`<h2>${esc(r.class.title)}</h2><p class="muted small" style="margin:-6px 0 12px">${tr(r.class.day)} · ${time12(r.class.time)} · ${L('علّم على اللي حضروا النهارده', 'Tick who attended today')}</p>
    <div class="list">${r.booked.map((m) => `<label class="chk" style="justify-content:space-between">${who(m, `<span class="num">${esc(m.phone)}</span>`, 36)}<input type="checkbox" data-att="${m.id}" ${m.came ? 'checked' : ''}></label>`).join('') || empty('users', 'مفيش حجوزات')}</div>
    ${r.waitlist.length ? `<div class="ch" style="margin-top:14px"><h2>${icon('hourglass', 16)} ${L('قائمة الانتظار', 'Waitlist')}</h2></div><div class="list">${r.waitlist.map((m, i) => `<div>${who(m, '', 32)}<span class="tag num">${i + 1}</span></div>`).join('')}</div>` : ''}
    <div class="actions"><button class="btn line" data-x>إغلاق</button></div>`);
  $$('[data-att]', el).forEach((c) => { c.onchange = () => api(`/classes/${id}/attend`, 'POST', { member_id: +c.dataset.att }).catch((e) => toast(e.message)); });
}

/* ---------- المالك: أعياد الميلاد على الرئيسية ---------- */
async function birthdaysCard() {
  const rows = await api('/birthdays').catch(() => []);
  if (!rows.length) return '';
  return `<div class="card"><div class="ch"><h2>${icon('party-popper', 18)} ${L('أعياد ميلاد', 'Birthdays')}</h2></div><div class="list">${rows.map((m) => `<div class="req">${who(m, m.in_days === 0 ? `<b class="ok-ink">${tr('النهارده')}</b>` : L(`بعد ${m.in_days} ${m.in_days > 2 ? 'أيام' : 'يوم'}`, `In ${m.in_days} day${m.in_days > 1 ? 's' : ''}`))}
    <div class="req-act"><a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(m.phone, L(`كل سنة وأنت طيب يا ${first(m.name)} 🎉 فريق ${state.gym.name} بيتمنالك سنة مليانة صحة وإنجازات، وهديتك عندنا في الاستقبال 🎁`, `Happy birthday ${first(m.name)} 🎉 Everyone at ${tr(state.gym.name)} wishes you a year full of health and wins. Your gift is waiting at reception 🎁`))}">${icon('message-circle', 15)} ${tr('تهنئة')}</a></div></div>`).join('')}</div></div>`;
}
