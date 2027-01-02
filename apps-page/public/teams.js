// The team tools part of the page: one tab per team, its main tool on top, then the rest under each client.
import { icons } from './icons.js';

const KIND = {
  sheet: ['شيت', 'table-2', '#1a7f46', 'افتح الشيت'], slides: ['عرض', 'presentation', '#9a6a00', 'افتح العرض'], doc: ['مستند', 'file-text', '#2f5fb3', 'افتح المستند'],
  form: ['فورم', 'clipboard-list', '#6b3fa0', 'افتح الفورم'], folder: ['فولدر', 'folder', '#59616b', 'افتح الفولدر'], app: ['داشبورد', 'layout-dashboard', '#c04a16', 'افتح الداشبورد'], site: ['برنامج', 'globe', '#3f5873', 'افتح'],
};
const WRONG = {
  bad_link: 'اللينك مش مظبوط. لازم يبدأ بـ https://', no_name: 'اكتب اسم الأداة.', already_there: 'الأداة دي موجودة عند الفريق ده فعلًا.', not_yours: 'تقدر تعدّل أدوات فريقك بس.', no_tool: 'الأداة دي اتشالت.',
};

export function teamsView({ api, toast, esc, norm, $, redraw, signedOut }) {
  let D = { teams: [], tools: [], clients: [], me: {} }, team = '', form = null;
  const on = () => D.teams.length > 0, by = (id) => D.tools.find((t) => t.id === Number(id)), teamBy = (id) => D.teams.find((t) => t.id === id);
  const client = (id) => D.clients.find((c) => c.id === id) || { id: '', name: 'عام', color: '#6b625c' };
  const icon = (t) => icons[t.icon] || icons[KIND[t.kind][1]], color = (t) => t.color || KIND[t.kind][2];
  const words = (n) => (n === 1 ? 'أداة واحدة' : n === 2 ? 'أداتين' : n >= 3 && n <= 10 ? `${n} أدوات` : `${n} أداة`);
  const dir = (s) => (/[\u0600-\u06ff]/.test(s) ? '' : ' dir="ltr"');
  const lines = [70, 35, 50, 45, 80, 40, 60, 35, 70, 55, 30, 65, 45, 75, 50, 35, 60, 40, 70, 50, 65, 45, 55, 35];
  const cover = (t) => {
    if (t.cover) return `<div class="cv" style="--pic:url(/covers/${t.cover}.jpg)"></div>`;
    if (t.kind === 'sheet') return `<div class="cv sh" style="--k:${client(t.client).color}"><div class="gr">${lines.map((w, i) => `<i${i < 4 ? ' class="h"' : ''} style="--w:${w}%"></i>`).join('')}</div></div>`;
    return `<div class="cv tint">${icon(t)}</div>`;
  };
  function card(t, where) {
    const edit = teamBy(t.team).edit;
    return `<div class="k" style="--c:${color(t)}"><a href="${esc(t.url)}" target="_blank" rel="noopener" data-tool>${cover(t)}
      <div class="t"><div class="ti">${icon(t)}</div><div><b${dir(t.name)}>${esc(t.name)}</b>${t.down ? '<span class="bad">مش شغال دلوقتي</span>' : `<span>${esc([where, t.about].filter(Boolean).join('، ') || KIND[t.kind][0])}</span>`}</div></div></a>
      <div class="ac">${edit ? `<button data-edit="${t.id}" aria-label="عدّل ${esc(t.name)}" title="عدّل">${icons.pencil}</button>` : ''}<button class="cp" data-tcopy="${t.id}" aria-label="انسخ لينك ${esc(t.name)}" title="انسخ اللينك">${icons.link}</button></div></div>`;
  }
  const adder = '<button class="ad" data-add>' + icons.plus + '<b>أضف أداة</b><span>الصق اللينك وخلاص</span></button>';
  /** Small clients next to each other share one heading, so a team with little per client has no half-empty rows. */
  function sections(list) {
    const out = [];
    for (const id of [...D.clients.map((c) => c.id), '']) {
      const l = list.filter((t) => client(t.client).id === id), last = out.at(-1);
      if (!l.length) continue;
      if (last && l.length <= 2 && last.every((g) => g.l.length <= 2) && last.reduce((n, g) => n + g.l.length, l.length) <= 4) last.push({ id, l });
      else out.push([{ id, l }]);
    }
    return out;
  }
  function html(q) {
    const w = norm(q).split(/\s+/).filter(Boolean);
    if (w.length) {
      const hit = D.tools.filter((t) => w.every((x) => norm(`${t.name} ${t.about} ${client(t.client).name} ${t.client} ${teamBy(t.team).name} ${t.team} ${KIND[t.kind][0]} ${t.kind}`).includes(x)));
      return hit.length ? `<h2>نتيجة البحث</h2><div class="g">${hit.map((t) => card(t, teamBy(t.team).name)).join('')}</div>` : '<p class="none">مفيش أداة بالاسم ده.</p>';
    }
    if (!teamBy(team)) team = teamBy(localStorage.team)?.id || teamBy(D.me.team)?.id || D.teams[0].id;
    const now = teamBy(team), mine = D.tools.filter((t) => t.team === team), top = mine.find((t) => t.main);
    let out = `<nav class="tm" aria-label="الفرق">${D.teams.map((t) => `<button data-team="${t.id}" aria-pressed="${t.id === team}" style="--c:${t.color}"><span class="ti">${icons[t.icon] || icons.folder}</span><span><b>${esc(t.name)}</b><small>${t.locked ? 'للمديرين بس' : words(D.tools.filter((x) => x.team === t.id).length)}</small></span></button>`).join('')}</nav>`;
    if (top) out += `<section class="star" style="--c:${color(top)}">${cover(top)}<div class="in2"><p>أهم أداة عند الفريق</p><h1${dir(top.name)}>${esc(top.name)}</h1>${top.parts.length ? `<div class="parts">${top.parts.map((p) => `<a href="${esc(p.url)}" target="_blank" rel="noopener"${dir(p.name)}>${esc(p.name)}</a>`).join('')}</div>` : `<p>${esc(top.about)}</p>`}</div>
      <div class="do"><a class="go" href="${esc(top.url)}" target="_blank" rel="noopener" data-tool>${icons['external-link']}${KIND[top.kind][3]}</a>${now.edit ? `<button class="ed" data-edit="${top.id}" aria-label="عدّل ${esc(top.name)}" title="عدّل">${icons.pencil}</button>` : ''}</div></section>`;
    const s = sections(mine.filter((t) => t !== top));
    s.forEach((gs, i) => {
      out += `<h2 class="dot">${gs.map((g) => `<span style="--d:${client(g.id).color}">${esc(client(g.id).name)}</span>`).join('')}</h2><div class="g">${gs.flatMap((g) => g.l.map((t) => card(t, gs.length > 1 && g.id ? client(g.id).name : ''))).join('')}${now.edit && i === s.length - 1 ? adder : ''}</div>`;
    });
    if (!s.length) out += now.edit ? `<div class="g only">${adder}</div>` : mine.length ? '' : '<p class="none">لسه مفيش أدوات للفريق ده.</p>';
    return out;
  }

  const opt = (l, v) => l.map((x) => `<option value="${x.id}"${x.id === v ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  function openForm(t) {
    const d = document.createElement('dialog');
    form = t || { team, client: '', url: '', name: '', about: '' };
    d.className = 'dl';
    d.setAttribute('aria-labelledby', 'dlh');
    d.innerHTML = `<form method="dialog"><div class="top"><h2 id="dlh">${t ? 'تعديل الأداة' : 'أداة جديدة'}</h2><button type="button" class="x" data-close aria-label="اقفل">${icons.x}</button></div>
      <label>اللينك<input name="url" type="url" dir="ltr" required placeholder="https://" value="${esc(form.url)}"></label>
      <label>الاسم<input name="name" maxlength="80" required value="${esc(form.name)}"></label>
      <label><span>بتعمل إيه <small>(اختياري)</small></span><input name="about" maxlength="120" value="${esc(form.about)}"></label>
      <div class="two"><label>الفريق<select name="team">${opt(D.teams.filter((x) => x.edit), form.team)}</select></label><label>العميل<select name="client">${opt([...D.clients, { id: '', name: 'عام' }], form.client)}</select></label></div>
      <label class="ck"><input name="main" type="checkbox"${form.main ? ' checked' : ''}>أهم أداة عند الفريق، تظهر فوق</label>
      <p class="err" role="alert"></p><div class="end"><button class="go">${t ? 'احفظ' : 'أضف الأداة'}</button>${t ? `<button type="button" class="rm" data-remove="${t.id}">${icons['trash-2']}شيلها</button>` : ''}</div></form>`;
    document.body.append(d);
    d.onclose = () => d.remove();
    const f = d.querySelector('form'), err = d.querySelector('.err');
    let asked = form.url, typed = !!t;
    f.name.addEventListener('input', () => { typed = true; });
    // The name of a Google file or of one of our apps fills itself in, unless the person already wrote one.
    const look = async () => {
      const url = f.url.value.trim();
      if (!/^https:\/\/\S+\.\S+/.test(url) || url === asked) return;
      asked = url;
      try {
        const r = await api('/api/tools/look', { url });
        if (f.url.value.trim() !== url) return;
        if (r.name && !typed) f.name.value = r.name;
        if (r.about && !f.about.value) f.about.value = r.about;
      } catch { /* saving says what is wrong */ }
    };
    f.url.addEventListener('input', () => setTimeout(look, 350));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = f.querySelector('.go');
      b.disabled = true;
      err.textContent = '';
      try {
        const v = { id: t?.id, url: f.url.value, name: f.name.value, about: f.about.value, team: f.team.value, client: f.client.value, main: f.main.checked };
        await api('/api/tools', v);
        await refresh();
        team = localStorage.team = v.team;
        d.close();
        redraw();
        toast(t ? 'اتحفظت' : 'الأداة اتضافت');
      } catch (x) {
        if (x.status === 401) { d.close(); return signedOut(); }
        err.textContent = WRONG[x.message] || 'ماتحفظتش. جرب تاني.';
        b.disabled = false;
      }
    };
    d.addEventListener('click', async (e) => {
      if (e.target === d || e.target.closest('[data-close]')) return d.close();
      const r = e.target.closest('[data-remove]');
      if (!r) return;
      const id = Number(r.dataset.remove);
      try {
        await api('/api/tools/remove', { id });
        await refresh();
        d.close();
        redraw();
        toast('الأداة اتشالت', { label: 'رجّعها', run: async () => { try { await api('/api/tools/remove', { id, back: true }); await refresh(); redraw(); toast('رجعت'); } catch { toast('مارجعتش. جرب تاني.'); } } });
      } catch (x) { err.textContent = WRONG[x.message] || 'ماتشالتش. جرب تاني.'; }
    });
    d.showModal();
    (t ? f.name : f.url).focus();
  }
  const refresh = async () => { D = await api('/api/teams'); };
  /** True when the click was ours. */
  async function click(b, clear) {
    const d = b.dataset;
    if (d.team) { team = localStorage.team = d.team; clear(); redraw(); $(`[data-team=${team}]`)?.focus(); }
    else if ('add' in d) openForm();
    else if (d.edit) openForm(by(d.edit));
    else if (d.tcopy) { try { await navigator.clipboard.writeText(by(d.tcopy).url); toast('اللينك اتنسخ'); } catch { toast('ماعرفتش أنسخه'); } }
    else return false;
    return true;
  }
  return { on, set: (d) => { D = d; team = ''; }, html, click };
}
