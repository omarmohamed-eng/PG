// DigiTell Ops live client: SSE -> refetch current page -> swap [data-live-region] blocks. No full reload.
(function () {
  'use strict';
  var dot = document.getElementById('conn');
  var label = document.getElementById('conn-label');
  var lat = document.getElementById('latency');
  window.__live = { updates: [], connected: false };

  function setConn(ok) {
    window.__live.connected = ok;
    if (dot) dot.className = 'dot ' + (ok ? 'ok' : 'bad');
    if (label) label.textContent = ok ? label.dataset.ok : label.dataset.bad;
  }

  var pending = null;
  var queuedTs = 0;
  var busy = false;
  function schedule(ts) {
    queuedTs = queuedTs ? Math.min(queuedTs, ts) : ts;
    if (pending) return;
    pending = setTimeout(refresh, 150);
  }

  function refresh() {
    pending = null;
    if (busy) { pending = setTimeout(refresh, 200); return; }
    var ts = queuedTs; queuedTs = 0;
    busy = true;
    fetch(location.href, { headers: { 'X-Live': '1' }, credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.text() : Promise.reject(r.status); })
      .then(function (text) {
        var doc = new DOMParser().parseFromString(text, 'text/html');
        var regions = doc.querySelectorAll('[data-live-region]');
        for (var i = 0; i < regions.length; i++) {
          var fresh = regions[i];
          var cur = fresh.id && document.getElementById(fresh.id);
          if (!cur) continue;
          if (cur.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) continue;
          cur.replaceWith(document.importNode(fresh, true));
        }
        tick();
        if (ts) {
          var ms = Date.now() - ts;
          window.__live.updates.push({ at: Date.now(), ms: ms });
          if (lat) lat.textContent = (lat.dataset.label || 'Last live update') + ': ' + ms + ' ms';
        }
      })
      .catch(function () { /* next event retries */ })
      .then(function () { busy = false; });
  }

  function connect() {
    var es = new EventSource('/events');
    es.addEventListener('hello', function () { setConn(true); });
    es.addEventListener('change', function (e) {
      var data = {};
      try { data = JSON.parse(e.data); } catch { /* ignore */ }
      schedule(data.ts || Date.now());
    });
    es.onopen = function () { setConn(true); };
    es.onerror = function () { setConn(false); };
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function tick() {
    var els = document.querySelectorAll('[data-timer-base]');
    var now = Date.now();
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var base = Number(el.getAttribute('data-timer-base')) || 0;
      var since = Number(el.getAttribute('data-timer-since')) || 0;
      var ms = base + (since ? now - since : 0);
      var s = Math.max(0, Math.floor(ms / 1000));
      el.textContent = pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
    }
  }
  // Tooltip for [data-tip] (timeline blocks): task name and times. Delegated, so it survives live swaps.
  var tip = document.createElement('div');
  tip.id = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  function place(e) {
    var w = tip.offsetWidth; var h = tip.offsetHeight;
    var x = Math.min(window.innerWidth - w - 8, Math.max(8, e.clientX - w / 2));
    var y = e.clientY - h - 14; if (y < 8) y = e.clientY + 18;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  // "10:00 AM–11:00 AM" stays in that order inside an Arabic line (left-to-right isolate around each clock span)
  function isolateClocks(s) { return String(s || '').replace(/\d{1,2}:\d{2} [AP]M(?:[–-]\d{1,2}:\d{2} [AP]M)?/g, '\u2066$&\u2069'); }
  function tipTarget(e) { return e.target && e.target.closest ? e.target.closest('[data-tip]') : null; }
  document.addEventListener('mouseover', function (e) { var el = tipTarget(e); if (!el) return; tip.textContent = isolateClocks(el.getAttribute('data-tip')); tip.hidden = false; place(e); });
  document.addEventListener('mousemove', function (e) { if (!tip.hidden && tipTarget(e)) place(e); });
  document.addEventListener('mouseout', function (e) { if (tipTarget(e)) tip.hidden = true; });
  document.addEventListener('scroll', function () { tip.hidden = true; }, true);

  setInterval(tick, 1000);
  tick();
  setConn(false);
  connect();
})();
