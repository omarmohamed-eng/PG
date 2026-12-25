/* The A4 page of a clinic document: letterhead, title, number and date, body, doctor's signature and stamp,
   verification QR and footer. Used by the app (editor, print, PDF) and by the public document page. */
(function () {
  const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dmy = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
  // opts: { editable, bodyHtml (overrides d.body), noSign, qrLabel, extraMeta: [[label, value]] }
  window.docPageHtml = (d, opts = {}) => {
    const c = d.clinic || {}, doc = d.doctor;
    const color = /^#[0-9a-fA-F]{6}$/.test(c.doc_color || '') ? c.doc_color : '#0e7c86';
    const meta = [['رقم المستند', `<span dir="ltr">${e(d.doc_no)}</span>`], ['التاريخ', dmy(d.created_at)], ...(opts.extraMeta || [])];
    const sign = opts.noSign ? '<div></div>' : `<div class="a4-sign">${doc ? `<b>${e(doc.name)}</b>${doc.specialty ? `<div>${e(doc.specialty)}</div>` : ''}${doc.license_no ? `<div>رقم التصنيف: <span dir="ltr">${e(doc.license_no)}</span></div>` : ''}` : '<b>&nbsp;</b>'}
      <div class="a4-stamp">${doc && doc.stamp ? `<img src="${e(doc.stamp)}" alt="">` : ''}</div><div class="a4-line">التوقيع والختم</div></div>`;
    const qr = d.qr && (opts.forceQr || c.doc_qr !== 0) ? `<div class="a4-qr"><img src="${e(d.qr)}" alt="QR"><small>${opts.qrLabel || 'امسح الرمز للتحقق من المستند'}</small></div>` : '<div></div>';
    return `<div class="a4${d.status === 'cancelled' ? ' a4-cancelled' : ''}" dir="rtl" data-noi18n style="--doc:${color}">
      <header class="a4-head">
        <div class="a4-brand">${c.logo ? `<img class="a4-logo" src="${e(c.logo)}" alt="">` : `<div class="a4-mark">+</div>`}
          <div><div class="a4-name">${e(c.name)}</div>${c.name_en ? `<div class="a4-en" dir="ltr">${e(c.name_en)}</div>` : ''}
          <div class="a4-sub">${[c.address, c.district, c.city].filter(Boolean).map(e).join('، ')}${c.phone ? ` · <span dir="ltr">${e(c.phone)}</span>` : ''}</div>
          <div class="a4-sub">${c.license_number ? `ترخيص وزارة الصحة <span dir="ltr">${e(c.license_number)}</span>` : ''}${c.vat_number ? ` · الرقم الضريبي <span dir="ltr">${e(c.vat_number)}</span>` : ''}</div></div></div>
        <div class="a4-meta">${meta.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      </header>
      ${c.doc_header ? `<div class="a4-headline">${e(c.doc_header)}</div>` : ''}
      <h2 class="a4-title"${opts.editable ? ' contenteditable="true" id="docTitle" spellcheck="false"' : ''}>${e(d.title)}</h2>
      <div class="a4-body" data-noi18n${opts.editable ? ' contenteditable="true" id="docBody"' : ''}>${opts.bodyHtml ?? d.body}</div>
      <footer class="a4-foot">${sign}${qr}</footer>
      <div class="a4-footer">${c.doc_footer ? `<div>${e(c.doc_footer)}</div>` : ''}<div>مستند إلكتروني صادر من ${e(c.name)} · <span dir="ltr">${e(d.doc_no)}</span></div></div>
      ${d.status === 'cancelled' ? '<div class="a4-void">ملغي</div>' : ''}
    </div>`;
  };
})();
