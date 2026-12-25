/* Signature pad on a canvas: finger, stylus or mouse. sigPad(canvas) returns { empty(), clear(), toDataURL() }. */
window.sigPad = function sigPad(canvas) {
  const ratio = Math.max(1, window.devicePixelRatio || 1);
  const ctx = canvas.getContext('2d');
  let drawing = false, dirty = false, last = null;
  const size = () => {
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * ratio); canvas.height = Math.round(r.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a';
  };
  size();
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.arc(last.x, last.y, 1.1, 0, 7); ctx.fillStyle = '#0f172a'; ctx.fill(); dirty = true; });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last = p; dirty = true;
  });
  const end = () => { drawing = false; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  return {
    empty: () => !dirty,
    clear: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); dirty = false; },
    // Downscale to keep the stored image small.
    toDataURL: () => {
      const out = document.createElement('canvas');
      const w = Math.min(600, canvas.width / ratio), h = Math.round(w * canvas.height / canvas.width);
      out.width = w; out.height = h;
      out.getContext('2d').drawImage(canvas, 0, 0, w, h);
      return out.toDataURL('image/png');
    },
  };
};
