// Our own address, and where a person comes from.
import net from 'node:net';

/** The address people should get in links, without the slash at the end. */
export const home = () => (process.env.PUBLIC_URL || '').replace(/\/+$/, '');

// The networks of Cloudflare, from https://www.cloudflare.com/ips/ (the same since September 2023).
const cloudflare = new net.BlockList();
for (const x of [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
]) {
  const [a, bits] = x.split('/');
  cloudflare.addSubnet(a, Number(bits), kind(a));
}
function kind(ip) {
  return net.isIPv6(ip) ? 'ipv6' : 'ipv4';
}

/**
 * When our name goes through Cloudflare, all requests come from Cloudflare, and a header says who asked.
 * That header is believed only from their networks and only on our public name: on any other name of this server
 * anyone with a program at Cloudflare could write in it what they like.
 */
export function person(req) {
  const peer = String(req.ip || '').replace(/^::ffff:/i, ''),
    says = req.get('cf-connecting-ip');
  if (!says || !net.isIP(says) || !net.isIP(peer) || !cloudflare.check(peer, kind(peer))) return req.ip;
  return URL.canParse(home()) && req.hostname === new URL(home()).hostname ? says : req.ip;
}
