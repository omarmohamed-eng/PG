// زرار الشات اللي بيتحط في موقع العميل
(function () {
  var s = document.currentScript, key = s && s.getAttribute('data-key'); if (!key) return;
  var base = new URL(s.src).origin, open = false, side = 'left', f, b = document.createElement('button');
  b.setAttribute('aria-label', 'الشات'); b.setAttribute('aria-expanded', 'false');
  b.style.cssText = 'position:fixed;bottom:20px;left:20px;width:58px;height:58px;border-radius:50%;border:0;background:#0b5c7a;color:#fff;cursor:pointer;z-index:2147483000;box-shadow:0 8px 24px #0a3b5066;display:grid;place-items:center;padding:0';
  b.innerHTML = '<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/></svg>';
  b.onclick = function () {
    open = !open; b.setAttribute('aria-expanded', open);
    if (!f) { f = document.createElement('iframe'); f.src = base + '/chat/' + encodeURIComponent(key); f.title = 'الشات'; f.style.cssText = 'position:fixed;bottom:90px;' + side + ':20px;width:min(380px,calc(100vw - 40px));height:min(600px,calc(100vh - 120px));border:0;border-radius:20px;box-shadow:0 20px 60px #0a3b5055;z-index:2147483000;background:#f4f8f9'; document.body.appendChild(f); }
    f.style.display = open ? 'block' : 'none';
  };
  // لون ومكان وشكل الزرار من إعدادات الشركة، ولو ما وصلتش بيفضل الشكل العادي
  var show = function () { document.body ? document.body.appendChild(b) : addEventListener('DOMContentLoaded', function () { document.body.appendChild(b); }); };
  fetch(base + '/api/chat/' + encodeURIComponent(key) + '/look').then(function (r) { return r.ok ? r.json() : Promise.reject(); }).then(function (l) {
    if (/^#[0-9a-f]{6}$/i.test(l.color)) b.style.background = l.color;
    if (l.side === 'right') { b.style.left = 'auto'; b.style.right = '20px'; side = 'right'; }
    if (l.shape === 'square') b.style.borderRadius = '16px';
    if (l.shape === 'pill') { b.style.cssText += ';width:auto;border-radius:30px;padding:0 20px;display:flex;align-items:center;gap:10px;font:600 16px system-ui,sans-serif'; var s = document.createElement('span'); s.textContent = l.label || 'محتاج مساعدة؟'; b.appendChild(s); }
  }).then(show, show);
})();
