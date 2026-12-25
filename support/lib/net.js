const dns = require('node:dns').promises;
const https = require('node:https');
const net = require('node:net');
const { bad } = require('./util');
// العناوين اللي الشركات بتكتبها (إيميل، روابط ربط) ما ينفعش توصل لشبكة السيرفر الداخلية
const block = new net.BlockList(), block6 = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) block.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 8], ['64:ff9b::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) block6.addSubnet(a, n, 'ipv6');
const isPrivate = (ip) => { const v = net.isIP(ip); return !v || (v === 6 ? block6.check(ip, 'ipv6') : block.check(ip, 'ipv4')); };
async function publicIp(host) {
  host = String(host || '').trim().toLowerCase();
  if (!/^[a-z0-9.-]{3,253}$/.test(host)) throw bad('عنوان السيرفر غير صحيح');
  const list = await dns.lookup(host, { all: true }).catch(() => []);
  if (!list.length) throw bad('مش لاقيين السيرفر ده');
  if (list.some((x) => isPrivate(x.address))) throw bad('عنوان السيرفر ده مش مسموح');
  return (list.find((x) => x.family === 4) || list[0]).address;
}
// بنتصل بنفس العنوان اللي اتفحص، ومن غير تحويلات
async function post(url, body, headers) {
  const u = new URL(url); if (u.protocol !== 'https:' || u.username || (u.port && u.port !== '443')) throw bad('الرابط لازم يبدأ بـ https');
  const ip = await publicIp(u.hostname);
  return new Promise((ok, no) => {
    const r = https.request({ host: ip, servername: u.hostname, path: u.pathname + u.search, method: 'POST', headers: { ...headers, Host: u.hostname, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, timeout: 10e3 }, (res) => { res.resume(); ok(res.statusCode); });
    r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', no); r.end(body);
  });
}
module.exports = { publicIp, isPrivate, post };
