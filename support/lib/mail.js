const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');
const PostalMime = require('postal-mime').default || require('postal-mime');
const U = require('./util');
const { publicIp } = require('./net');
const MAX = 12e6;

// كلام العميل الجديد بس، من غير الرسايل القديمة اللي تحته
function fresh(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l, i) => i > 0 && (/^\s*(On .{5,200} wrote:|.{0,10}(في|بتاريخ) .{5,200}(كتب|كتبت).{0,60}:|-{2,}\s*(Original Message|الرسالة الأصلية).*|_{20,})\s*$/.test(l.slice(0, 300)) || (/^(From|من):\s/.test(l) && /^(Sent|Date|To|تاريخ|إلى)/.test(lines[i + 1] || ''))));
  const top = (cut > 0 ? lines.slice(0, cut) : lines).filter((l) => !/^>/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return top || lines.join('\n').trim();
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
const plain = (html) => String(html || '').slice(0, 5e5).replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, '').replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^<>]{0,500}>/gi, '\n').replace(/<[^<>]{0,5000}>/g, '').replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, k) => ENT[k]);
// الردود الآلية والنشرات ما بتفتحش تذاكر، وإلا نفضل نرد على بعض
function robot(m) {
  const h = (k) => (m.headers || []).find((x) => x.key === k)?.value?.toLowerCase() || '';
  return (h('auto-submitted') && h('auto-submitted') !== 'no') || /^(bulk|junk|list|auto_reply)$/.test(h('precedence')) || !!h('list-id') || !!h('list-unsubscribe') || !!h('x-autoreply') || /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/.test(m.from?.address?.toLowerCase() || '');
}

module.exports = function mail({ q, tx, clock, E, live, secret, saveFile, transport }) {
  const keys = (ch) => JSON.parse(U.unseal(ch.secret, secret));
  // رسالة وصلت على صندوق الشركة
  async function receive(ch, source) {
    const m = await PostalMime.parse(source), from = U.email(m.from?.address);
    if (!from || from === ch.address || robot(m)) return null;
    const ext = U.text(m.messageId, 400) || `sha:${U.sha(source)}`, subject = U.text(m.subject, 200).replace(/^((re|fwd?|رد|إعادة توجيه)\s*:\s*)+/i, '');
    const refs = `${m.inReplyTo || ''} ${m.references || ''}`.match(/<[^<>\s]{3,300}>/g) || [];
    const text = U.text(fresh(m.text || plain(m.html)), 6000) || subject || '[رسالة فاضية]';
    return tx(() => {
      const customerId = E.customer(ch.company_id, { kind: 'email', value: from, name: U.text(m.from.name, 80) || from.split('@')[0] });
      // التكملة لنفس العميل بس: حد تاني عارف رقم الرسالة ما يدخلش على تذكرة غيره
      const old = refs.slice(-20).map((r) => q('SELECT m.ticket_id t FROM messages m JOIN tickets t ON t.id = m.ticket_id WHERE m.company_id = ? AND m.external_id = ? AND t.customer_id = ?').get(ch.company_id, r, customerId)).find(Boolean)?.t;
      const t = E.incoming(ch.company_id, { customerId, source: 'email', channelId: ch.id, subject, body: text, externalId: ext, threadId: old, fresh: true, replyTo: from });
      if (t) for (const a of (m.attachments || []).filter((x) => x.disposition !== 'inline' || !x.related).slice(0, 10)) {
        const data = Buffer.from(a.content), f = data.length && data.length <= 8e6 && saveFile(ch.company_id, { name: a.filename || 'ملف', data, ticketId: t.id });
        if (f) q("INSERT INTO messages (company_id, ticket_id, kind, body, media, at) VALUES (?,?,'in',?,?,?)").run(ch.company_id, t.id, f.name, JSON.stringify(f.media), clock());
      }
      return t;
    });
  }
  async function smtp(k) {
    if (transport) return transport;
    return nodemailer.createTransport({ host: await publicIp(k.smtp_host), port: k.smtp_port, secure: k.smtp_port === 465, requireTLS: k.smtp_port !== 465, auth: { user: k.user, pass: k.pass }, tls: { servername: k.smtp_host }, connectionTimeout: 15e3, greetingTimeout: 15e3, socketTimeout: 30e3, disableFileAccess: true, disableUrlAccess: true });
  }
  const signed = (m) => { const s = m.user_id && !m.auto && JSON.parse(q('SELECT prefs FROM users WHERE id = ?').get(m.user_id)?.prefs || '{}').signature; return s ? `${m.body}\n\n${s}` : m.body; };
  async function deliver(ch, m, done) {
    const t = E.ticket(m.ticket_id), last = q("SELECT external_id x FROM messages WHERE ticket_id = ? AND external_id LIKE '<%' ORDER BY id DESC LIMIT 1").get(t.id)?.x;
    if (!t.reply_to) return done('failed', { error: 'العميل من غير إيميل' });
    const ext = `<sup-${m.id}-${U.token(8)}@${ch.address.split('@')[1]}>`, info = m.media && JSON.parse(m.media), f = info?.fid && q('SELECT name, mime, data FROM files WHERE id = ? AND company_id = ?').get(info.fid, m.company_id);
    let k, tr; try { k = keys(ch); tr = await smtp(k); } catch (e) { return done('failed', { error: U.text(e.message, 200) }); }
    try {
      await tr.sendMail({ from: { name: ch.name, address: ch.address }, to: { name: '', address: t.reply_to }, subject: `Re: ${t.subject}`, text: signed(m), messageId: ext, ...(last ? { inReplyTo: last, references: [last] } : {}), ...(m.auto ? { headers: { 'Auto-Submitted': 'auto-replied' } } : {}), attachments: f ? [{ filename: f.name, content: Buffer.from(f.data), contentType: f.mime }] : [] });
      done('sent', { ext });
    } catch (e) {
      const refused = e.responseCode || ['EAUTH', 'ECONNECTION', 'EDNS', 'ETLS', 'EENVELOPE'].includes(e.code);
      done(refused ? 'failed' : 'unknown', { error: refused ? U.text(e.code === 'EAUTH' ? 'الإيميل أو كلمة السر اترفضوا' : e.response || e.message, 200) : 'الاتصال قطع، ومش متأكدين إنها وصلت' });
    }
  }
  const imap = async (k) => { const c = new ImapFlow({ host: await publicIp(k.imap_host), servername: k.imap_host, port: k.imap_port, secure: true, auth: { user: k.user, pass: k.pass }, logger: false, socketTimeout: 60e3, greetingTimeout: 15e3, connectionTimeout: 15e3 }); c.on('error', () => {}); return c; };
  // بنسأل الصندوق كل دقيقة، وأول مرة بنبدأ من دلوقتي ومش من الرسايل القديمة
  async function poll(ch) {
    const c = await imap(keys(ch)); await c.connect();
    try {
      const box = await c.mailboxOpen('INBOX', { readOnly: true }), v = String(box.uidValidity), was = ch.cursor && JSON.parse(ch.cursor);
      let uid = was?.v === v ? was.uid : box.uidNext - 1;
      const save = () => q('UPDATE channels SET cursor = ?, error = NULL WHERE id = ?').run(JSON.stringify({ v, uid }), ch.id);
      if (was?.v === v && box.uidNext - 1 > uid) {
        const list = []; for await (const m of c.fetch(`${uid + 1}:*`, { uid: true, size: true }, { uid: true })) if (m.uid > uid) list.push(m);
        for (const m of list.sort((a, b) => a.uid - b.uid).slice(0, 50)) {
          if (m.size <= MAX) { const full = await c.fetchOne(String(m.uid), { source: true }, { uid: true }); if (full?.source) try { await receive(ch, full.source); } catch (e) { console.error('mail parse', e.message); } }
          uid = m.uid; save();
        }
      } else save();
    } finally { await c.logout().catch(() => c.close()); }
  }
  let busy = false;
  async function pull() {
    if (busy) return; busy = true;
    try {
      for (const ch of q("SELECT * FROM channels WHERE kind = 'email' AND active = 1").all()) {
        try { await poll(ch); } catch (e) { q('UPDATE channels SET error = ? WHERE id = ?').run(U.text(e.authenticationFailed ? 'الإيميل أو كلمة السر اترفضوا' : e.message, 200), ch.id); live(ch.company_id, { channel: ch.id }); }
      }
    } finally { busy = false; }
  }
  async function check(k) { // قبل ما نحفظ: الدخول شغال للاستقبال والإرسال
    const c = await imap(k); try { await c.connect(); await c.logout(); } catch (e) { c.close(); throw U.bad(e.authenticationFailed ? 'سيرفر الاستقبال رفض الإيميل أو كلمة السر' : 'مش عارفين نوصل لسيرفر الاستقبال'); }
    const t = await smtp(k); try { await t.verify(); } catch (e) { throw U.bad(e.code === 'EAUTH' ? 'سيرفر الإرسال رفض الإيميل أو كلمة السر' : 'مش عارفين نوصل لسيرفر الإرسال'); } finally { t.close?.(); }
  }
  return { receive, deliver, pull, check };
};
Object.assign(module.exports, { fresh, plain, robot });
