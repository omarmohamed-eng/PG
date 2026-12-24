// استقبال مواقع GPS من ثلاثة مصادر: تطبيق السائق أو المندوب، تطبيق Traccar Client، وأجهزة التتبع المركبة في الشاحنات
const { distance } = require('./util');

const OFFLINE_MIN = 10, STILL_M = 200, KEEP_DAYS = 60;
const real = (v) => { const n = Number(v); return v === undefined || v === null || v === '' || !Number.isFinite(n) ? null : n; };

function when(v) {
  if (v === undefined || v === null || v === '') return new Date();
  const s = String(v), n = Number(s);
  const d = Number.isFinite(n) ? new Date(n > 1e11 ? n : n * 1000) : new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
// صيغ معروفة: OsmAnd (روابط)، Traccar Client 9 (JSON)، و Traccar forward (JSON من أجهزة التتبع)
function parse(query, body) {
  const b = body && typeof body === 'object' ? body : {}, KNOT = 1.852;
  if (b.location?.coords) {
    const l = b.location, c = l.coords, sp = real(c.speed), bat = real(l.battery?.level);
    return { id: b.device_id, lat: real(c.latitude), lng: real(c.longitude), speed: sp === null || sp < 0 ? null : sp * 3.6, heading: real(c.heading), accuracy: real(c.accuracy), battery: bat === null || bat < 0 ? null : Math.round(bat <= 1 ? bat * 100 : bat), at: when(l.timestamp) };
  }
  if (b.position && b.device) {
    const p = b.position, sp = real(p.speed);
    return { id: b.device.uniqueId, lat: real(p.latitude), lng: real(p.longitude), speed: sp === null ? null : sp * KNOT, heading: real(p.course), accuracy: real(p.accuracy) || null, battery: real(p.attributes?.batteryLevel), at: when(p.fixTime) };
  }
  const p = { ...b, ...query }, [la, ln] = String(p.location || '').split(','), sp = real(p.speed);
  return { id: p.id ?? p.deviceid, lat: real(p.lat ?? la), lng: real(p.lon ?? p.lng ?? ln), speed: sp === null || sp < 0 ? null : sp * KNOT, heading: real(p.bearing ?? p.heading), accuracy: real(p.accuracy), battery: real(p.batt), at: when(p.timestamp) };
}
const valid = (p) => p.lat !== null && p.lng !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);

function gps(q) {
  let last = 0;
  // target: { vehicle } أو { user }. ترجع false لو النقطة مرفوضة
  function record(companyId, target, p, src) {
    if (!valid(p)) return false;
    const t = Date.now(); let at = p.at.getTime();
    if (at > t + 6e4) at = t;
    if (at < t - KEEP_DAYS * 864e5) return false;
    const iso = new Date(at).toISOString(), table = target.vehicle ? 'vehicles' : 'users', row = target.vehicle || target.user;
    const cur = q(`SELECT lat, lng, loc_at, speed, still_lat, still_lng, still_since, loc_src FROM ${table} WHERE id = ?`).get(row.id);
    const newer = !cur.loc_at || iso > cur.loc_at, gap = cur.loc_at ? (at - Date.parse(cur.loc_at)) / 1000 : Infinity;
    if (newer && gap < 3) return true;
    // جهاز الشاحنة أدق من موبايل السائق: لو شغال، الموبايل لا يغيّر مكانها
    if (src === 'phone' && cur.loc_src === 'device' && t - Date.parse(cur.loc_at) < 3 * 6e4) return true;
    let speed = p.speed;
    if (speed === null && newer && cur.lat !== null && gap < 600) { speed = distance(cur, p) / gap * 3.6; if (speed > 200) speed = null; } // قفزة في المكان وليست سرعة
    if (speed !== null) speed = Math.min(200, Math.round(speed));
    const trip = target.vehicle ? q("SELECT id FROM trips WHERE vehicle_id = ? AND status = 'road' AND departed_at <= ?").get(row.id, iso) : null;
    const rough = p.accuracy !== null && p.accuracy > 1500; // موقع تقريبي من الشبكة وليس GPS
    if (rough) return true;
    q('INSERT INTO positions (company_id, vehicle_id, user_id, trip_id, lat, lng, speed, heading, src, at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(companyId, target.vehicle?.id ?? null, target.user?.id ?? null, trip?.id ?? null, p.lat, p.lng, speed, p.heading, src, iso);
    if (newer) {
      const moved = cur.still_lat === null || distance({ lat: cur.still_lat, lng: cur.still_lng }, p) > STILL_M;
      q(`UPDATE ${table} SET lat=?, lng=?, speed=?, heading=?, battery=?, loc_at=?, loc_src=?, still_lat=?, still_lng=?, still_since=? WHERE id=?`)
        .run(p.lat, p.lng, speed, p.heading, p.battery, iso, src, moved ? p.lat : cur.still_lat, moved ? p.lng : cur.still_lng, moved ? iso : cur.still_since, row.id);
    }
    if (t - last > 36e5) { last = t; q('DELETE FROM positions WHERE at < ?').run(new Date(t - KEEP_DAYS * 864e5).toISOString()); }
    return true;
  }
  const state = (r) => (!r.loc_at ? 'none' : Date.now() - Date.parse(r.loc_at) > OFFLINE_MIN * 6e4 ? 'offline' : r.speed > 5 ? 'moving' : 'stopped');
  const stillMin = (r) => (r.loc_at && r.still_since ? Math.round((Date.parse(r.loc_at) - Date.parse(r.still_since)) / 6e4) : 0);
  const pub = (r) => ({ lat: r.lat, lng: r.lng, speed: r.speed, heading: r.heading, battery: r.battery, loc_at: r.loc_at, src: r.loc_src, state: state(r), still: stillMin(r) });
  // الباقي على الوصول من مكان الشاحنة الفعلي. طول الطريق تقديره المسافة المباشرة × 1.25
  function remaining(r, dest) {
    if (r.lat === null || !r.loc_at || !dest) return null;
    const km = Math.round(distance(r, { lat: dest[0], lng: dest[1] }) / 1000 * 1.25);
    return { km, eta: new Date(Date.parse(r.loc_at) + km / 70 * 36e5).toISOString() };
  }
  function path(where, ...args) {
    const rows = q(`SELECT lat, lng, speed, at FROM positions WHERE ${where} ORDER BY at`).all(...args);
    let m = 0; for (let i = 1; i < rows.length; i++) m += distance(rows[i - 1], rows[i]);
    const step = Math.max(1, Math.ceil(rows.length / 1200));
    return { km: Math.round(m / 100) / 10, max: rows.reduce((a, r) => Math.max(a, r.speed || 0), 0), points: rows.filter((_, i) => i % step === 0 || i === rows.length - 1).map((r) => [r.lat, r.lng, r.speed, r.at]) };
  }
  return { record, pub, state, stillMin, remaining, path };
}
module.exports = { gps, parse };
