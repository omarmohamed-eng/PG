const U = require('./util');
// واتساب الرسمي (Cloud API). الرد الحر خلال 24 ساعة، وبعدها قالب معتمد بس.
const API = `https://graph.facebook.com/${process.env.GRAPH_VERSION || 'v26.0'}`;
const RANK = { queued: 0, sending: 1, unknown: 1, sent: 2, delivered: 3, read: 4 };
const MEDIA = { image: 'صورة', video: 'فيديو', audio: 'رسالة صوتية', document: 'ملف', sticker: 'ملصق' };

function signed(raw, header, appSecret) {
  const want = Buffer.from(`sha256=${U.crypto.createHmac('sha256', appSecret).update(raw || '').digest('hex')}`), got = Buffer.from(String(header || ''));
  return want.length === got.length && U.crypto.timingSafeEqual(want, got);
}
function content(m) {
  const media = MEDIA[m.type] && m[m.type]?.id ? { type: m.type, id: m[m.type].id, mime: m[m.type].mime_type, name: m[m.type].filename } : null;
  const body = m.text?.body ?? m[m.type]?.caption ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title
    ?? (m.location ? `موقع: https://maps.google.com/?q=${Number(m.location.latitude)},${Number(m.location.longitude)}` : null) ?? (MEDIA[m.type] ? `[${MEDIA[m.type]}]` : '[رسالة من نوع غير مدعوم]');
  return { body: U.text(body, 6000), media };
}

module.exports = function whatsapp({ q, tx, clock, E, live, secret, mail, fetch: http = globalThis.fetch }) {
  const keys = (ch) => JSON.parse(U.unseal(ch.secret, secret));
  function receive(ch, payload) {
    for (const entry of payload.entry || []) for (const { value: v, field } of entry.changes || []) {
      if (field !== 'messages' || String(v?.metadata?.phone_number_id) !== ch.address) continue;
      for (const m of v.messages || []) {
        if (!m.from || !m.id || m.type === 'reaction' || m.type === 'system') continue;
        const from = U.digits(m.from).replace(/\D/g, ''), name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
        const at = Math.min(clock(), Number(m.timestamp) * 1000 || clock());
        tx(() => E.incoming(ch.company_id, { customerId: E.customer(ch.company_id, { kind: 'whatsapp', value: from, name }), source: 'whatsapp', channelId: ch.id, externalId: m.id, at, ...content(m) }));
      }
      for (const s of v.statuses || []) {
        const m = q('SELECT id, ticket_id, delivery FROM messages WHERE company_id = ? AND external_id = ?').get(ch.company_id, String(s.id));
        if (!m) continue;
        // الحالات ممكن توصل بترتيب غلط، فما نرجعش لورا
        if (s.status === 'failed') q("UPDATE messages SET delivery = 'failed', error = ? WHERE id = ?").run(U.text(s.errors?.[0]?.title || 'واتساب رفض الرسالة', 200), m.id);
        else if (RANK[s.status] > (RANK[m.delivery] ?? 9)) q('UPDATE messages SET delivery = ? WHERE id = ?').run(s.status, m.id);
        live(ch.company_id, { ticket: m.ticket_id });
      }
    }
  }
  async function deliver(m) {
    const ch = q('SELECT c.* FROM tickets t JOIN channels c ON c.id = t.channel_id WHERE t.id = ?').get(m.ticket_id);
    const done = (delivery, set = {}) => { q('UPDATE messages SET delivery = ?, error = ?, external_id = COALESCE(?, external_id), next_try = ? WHERE id = ?').run(delivery, set.error ?? null, set.ext ?? null, set.next ?? null, m.id); live(m.company_id, { ticket: m.ticket_id }); };
    if (m.kind === 'out' && ch?.kind === 'email') return ch.active ? mail().deliver(ch, m, done) : done('failed', { error: 'القناة دي موقوفة' });
    const to = q("SELECT i.value FROM tickets t JOIN identities i ON i.customer_id = t.customer_id AND i.kind = 'whatsapp' WHERE t.id = ?").get(m.ticket_id)?.value;
    if (!to || !ch?.active) return done('failed', { error: 'القناة موقوفة أو العميل من غير رقم' });
    const tpl = m.template && JSON.parse(m.template);
    const info = m.media && JSON.parse(m.media), file = info?.fid && q('SELECT name, mime, data FROM files WHERE id = ? AND company_id = ?').get(info.fid, m.company_id);
    let up; // الملف بيترفع الأول، ولو الرفع فشل يبقى الرسالة ما اتبعتتش أكيد
    if (file) try {
      const form = new FormData(); form.append('messaging_product', 'whatsapp'); form.append('type', file.mime); form.append('file', new Blob([file.data], { type: file.mime }), file.name);
      const r = await http(`${API}/${ch.address}/media`, { method: 'POST', headers: { Authorization: `Bearer ${keys(ch).token}` }, body: form, signal: AbortSignal.timeout(60e3) }), d = await r.json().catch(() => ({}));
      if (!d.id) return done('failed', { error: U.text(d.error?.message || 'واتساب رفض الملف', 200) }); up = d.id;
    } catch { return done('failed', { error: 'الملف ما اترفعش، جرّب تاني' }); }
    const cap = m.body && m.body !== file?.name ? { caption: m.body.slice(0, 1024) } : {};
    const body = { messaging_product: 'whatsapp', to, ...(tpl ? { type: 'template', template: { name: tpl.name, language: { code: tpl.language }, ...(tpl.params.length ? { components: [{ type: 'body', parameters: tpl.params.map((x) => ({ type: 'text', text: x })) }] } : {}) } } : file ? { type: info.type, [info.type]: { id: up, ...(info.type === 'audio' ? {} : cap), ...(info.type === 'document' ? { filename: file.name } : {}) } } : { type: 'text', text: { body: m.body } }) };
    let res;
    try {
      const { token } = keys(ch);
      res = await http(`${API}/${ch.address}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15e3) });
    } catch { return done('unknown', { error: 'الاتصال قطع، ومش متأكدين إنها وصلت' }); } // ما نعيدش لوحدنا عشان الرسالة ما توصلش مرتين
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.messages?.[0]?.id) return done('sent', { ext: data.messages[0].id });
    if (res.ok) return done('unknown', { error: 'واتساب رد من غير رقم للرسالة' });
    const tries = m.tries + 1;
    if (res.status === 429 && tries < 5) return done('queued', { next: clock() + 2 ** tries * 15e3 }); // مرفوضة أكيد، فالإعادة أمان
    if (res.status >= 500) return done('unknown', { error: 'مشكلة عند واتساب، ومش متأكدين إنها وصلت' });
    done('failed', { error: U.text(data.error?.error_user_msg || data.error?.message || `خطأ ${res.status}`, 200) });
  }
  let busy = false;
  async function flush() {
    if (busy) return;
    busy = true;
    try {
      for (let m; (m = q("SELECT * FROM messages WHERE delivery = 'queued' AND next_try <= ? ORDER BY id LIMIT 1").get(clock()));) {
        q("UPDATE messages SET delivery = 'sending', tries = tries + 1 WHERE id = ?").run(m.id);
        await deliver(m);
      }
    } finally { busy = false; }
  }
  // السيرفر وقف في نص الإرسال: الموظف يقرر يعيدها ولا لأ
  const recover = () => q("UPDATE messages SET delivery = 'unknown', error = 'السيرفر وقف وقت الإرسال' WHERE delivery = 'sending'").run();
  async function media(ch, info) {
    const auth = { Authorization: `Bearer ${keys(ch).token}` };
    const meta = await http(`${API}/${encodeURIComponent(info.id)}`, { headers: auth, signal: AbortSignal.timeout(15e3) }).then((r) => (r.ok ? r.json() : null));
    // المفتاح ما يتبعتش غير لعناوين ميتا
    if (!meta?.url || !/^https:\/\/[a-z0-9.-]+\.(facebook|fbsbx|fbcdn|whatsapp)\.(com|net)\//.test(meta.url) || meta.file_size > 25e6) return null;
    const r = await http(meta.url, { headers: auth, signal: AbortSignal.timeout(30e3) });
    return r.ok ? { type: meta.mime_type, data: Buffer.from(await r.arrayBuffer()) } : null;
  }
  return { receive, flush, recover, media, keys };
};
module.exports.signed = signed;
