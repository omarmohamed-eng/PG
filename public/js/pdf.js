/* PDF download for documents and invoices. The page is drawn by the browser (so Arabic letters join correctly),
   captured with html2canvas, cut into A4 pages and wrapped in a small PDF file written here. */
(function () {
  let loading = null;
  const loadH2C = () => loading || (loading = new Promise((res, rej) => {
    if (window.html2canvas) return res(window.html2canvas);
    const s = document.createElement('script');
    s.src = '/js/vendor/html2canvas.min.js';
    s.onload = () => res(window.html2canvas);
    s.onerror = () => { loading = null; rej(new Error('تعذر تحميل أداة PDF')); };
    document.head.appendChild(s);
  }));

  const enc = new TextEncoder();
  function buildPdf(pages) {
    // pages: [{ jpeg: Uint8Array, w, h }] in pixels; each page is drawn full-size on A4 (595.28 x 841.89 pt).
    const W = 595.28, H = 841.89;
    const parts = [], offsets = [];
    let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = pages.length;
    const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`));
    pages.forEach((p, i) => {
      const pg = 3 + i * 3, img = pg + 1, cnt = pg + 2;
      const h = Math.min(H, (p.h / p.w) * W);
      obj(pg, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${img} 0 R >> >> /Contents ${cnt} 0 R >>`));
      obj(img, () => { push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`); push(p.jpeg); push('\nendstream'); });
      const stream = `q ${W.toFixed(2)} 0 0 ${h.toFixed(2)} 0 ${(H - h).toFixed(2)} cm /Im${i} Do Q`;
      obj(cnt, () => push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
    });
    const total = 3 + n * 3;
    const xref = len;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  const jpegBytes = (canvas) => { const b64 = canvas.toDataURL('image/jpeg', 0.9).split(',')[1]; const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

  // el: the A4 element to capture. Its height is cut into pages of A4 proportion.
  async function elementToPdf(el) {
    const h2c = await loadH2C();
    await (document.fonts ? document.fonts.ready : Promise.resolve());
    const scale = 2;
    const canvas = await h2c(el, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: Math.max(document.documentElement.clientWidth, 900) });
    const pageH = Math.round(canvas.width * 297 / 210);
    const pages = [];
    for (let y = 0; y < canvas.height - 4; y += pageH) {
      const h = Math.min(pageH, canvas.height - y);
      const c = document.createElement('canvas');
      c.width = canvas.width; c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, h);
      g.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      pages.push({ jpeg: jpegBytes(c), w: c.width, h });
    }
    return buildPdf(pages);
  }
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  // Renders html off-screen at A4 width, then downloads it as a PDF.
  window.downloadPdf = async (html, name, btn) => {
    const old = btn && btn.innerHTML;
    if (btn) { btn.disabled = true; btn.textContent = (window.tr || ((s) => s))('جاري تجهيز الملف...'); }
    const host = document.createElement('div');
    host.className = 'pdf-host';
    host.innerHTML = html;
    document.body.appendChild(host);
    try {
      await new Promise((r) => setTimeout(r, 80));
      await Promise.all([...host.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
      const blob = await elementToPdf(host.firstElementChild);
      saveBlob(blob, name.replace(/[\\/:*?"<>|]/g, '-') + '.pdf');
      return blob;
    } finally {
      host.remove();
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
    }
  };
  window.buildPdf = buildPdf;
})();
