const U = require('./util');
// نوع الملف من محتواه نفسه، ومش من الاسم اللي اتبعت بيه
function sniff(b, name) {
  const hex = b.subarray(0, 12).toString('hex'), tail = b.subarray(8, 12).toString('latin1');
  if (hex.startsWith('ffd8ff')) return 'image/jpeg'; if (hex.startsWith('89504e47')) return 'image/png'; if (hex.startsWith('52494646') && tail === 'WEBP') return 'image/webp';
  if (hex.startsWith('25504446')) return 'application/pdf'; if (hex.startsWith('4f676753')) return 'audio/ogg'; if (hex.startsWith('494433') || /^fff[b3a2]/.test(hex)) return 'audio/mpeg';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return tail.startsWith('M4A') ? 'audio/mp4' : 'video/mp4';
  const x = /\.(docx|xlsx|pptx|csv|txt)$/i.exec(name)?.[1].toLowerCase();
  if (hex.startsWith('504b0304') && ['docx', 'xlsx', 'pptx'].includes(x)) return { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }[x];
  return x === 'txt' || x === 'csv' ? 'text/plain' : null;
}
const typeOf = (mime) => (mime.startsWith('image/') ? 'image' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : 'document');
module.exports = function files({ q, clock }) {
  function save(cid, { name, data, ticketId = null, visitor = null }) {
    name = U.text(name, 120).replace(/[\\/\r\n"<>\u0000-\u001f]/g, '_') || 'ملف';
    const mime = sniff(data, name); if (!mime) return null;
    const token = U.token(), fid = Number(q('INSERT INTO files (company_id, ticket_id, token, name, mime, size, data, visitor, at) VALUES (?,?,?,?,?,?,?,?,?)').run(cid, ticketId, token, name, mime, data.length, data, visitor, clock()).lastInsertRowid);
    return { id: fid, token, name, media: { type: typeOf(mime), fid, token, name, mime } };
  }
  function serve(res, f) {
    const show = /^(image|audio|video)\//.test(f.mime);
    res.set({ 'Content-Type': f.mime, 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'Cache-Control': 'private, max-age=86400' }).send(Buffer.from(f.data));
  }
  return { save, serve };
};
module.exports.sniff = sniff;
