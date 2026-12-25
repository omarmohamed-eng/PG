// Adds a booking button to any website:
// <script src=".../embed.js" data-link=".../b/intro" data-text="Book a meeting" data-color="#E9C58B" data-float="1"></script>
(() => {
  const me = document.currentScript, home = new URL(me.src).origin, link = new URL(me.dataset.link || '', home);
  if (link.origin !== home) return;
  link.searchParams.set('source', me.dataset.source || 'website');
  const color = /^#[0-9a-f]{6}$/i.test(me.dataset.color || '') ? me.dataset.color : '#E9C58B', n = parseInt(color.slice(1), 16);
  const dark = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140;
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = me.dataset.text || 'Book a meeting';
  b.style.cssText = `background:${color};color:${dark ? '#1B2230' : '#fff'};border:0;border-radius:14px;padding:14px 24px;font:600 16px system-ui,sans-serif;cursor:pointer;${me.dataset.float ? 'position:fixed;bottom:24px;inset-inline-end:24px;z-index:99998;box-shadow:0 8px 30px #0005' : ''}`;
  b.addEventListener('click', () => {
    const d = document.createElement('dialog'), f = document.createElement('iframe'), x = document.createElement('button');
    d.style.cssText = 'padding:0;border:0;border-radius:22px;width:min(1180px,96vw);height:min(880px,94vh);max-width:none;max-height:none;overflow:hidden;background:#0E1626';
    f.src = link; f.title = b.textContent; f.style.cssText = 'width:100%;height:100%;border:0;display:block';
    x.type = 'button'; x.textContent = '\u00d7'; x.setAttribute('aria-label', 'Close'); x.style.cssText = 'position:absolute;top:10px;left:50%;margin-left:-20px;width:40px;height:40px;border:0;border-radius:50%;background:#fff;color:#111;font-size:24px;line-height:1;cursor:pointer';
    x.addEventListener('click', () => d.close()); d.addEventListener('close', () => d.remove());
    d.append(f, x); document.body.append(d); d.showModal();
  });
  if (me.dataset.float) document.body.append(b); else me.after(b);
})();
