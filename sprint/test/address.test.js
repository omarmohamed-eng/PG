// The address of the program in links, and where a person comes from when Cloudflare stands in between.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import * as Auth from '../server/auth.js';
import { get, run } from '../server/db.js';
import { serve } from './web.js';

const PW = 'a long password',
  HOME = 'sprint.example.com',
  EDGE = '172.64.10.20', // one of Cloudflare's
  PERSON = '196.221.10.10';
let call, ok, close;
/** A request as the web server in front of the program hands it over. */
const via = (peer, says, host = HOME) => ({
  headers: { 'x-forwarded-for': peer, 'x-forwarded-host': host, ...(says ? { 'cf-connecting-ip': says } : {}) },
});
const seen = async (o) => {
  run('DELETE FROM sessions');
  await ok('POST', '/api/login', { email: 'owner@example.com', password: PW }, o);
  return get('SELECT ip FROM sessions').ip;
};
before(async () => {
  process.env.TRUST_PROXY = '1';
  process.env.PUBLIC_URL = `https://${HOME}/`;
  ({ call, ok, close } = await serve());
  await ok('POST', '/api/setup', { name: 'Owner', email: 'owner@example.com', password: PW, code: Auth.setupCode });
});
after(() => {
  delete process.env.TRUST_PROXY;
  delete process.env.PUBLIC_URL;
  close();
});

test('pages know the address that people should get', async () => {
  assert.equal((await ok('GET', '/api/boot')).settings.url, `https://${HOME}`);
});

test('behind Cloudflare a person counts with their own address', async () => {
  assert.equal(await seen(via(EDGE, PERSON)), PERSON);
  assert.equal(await seen(via('2606:4700:10::1', '2c0f:fc89:8000::5')), '2c0f:fc89:8000::5');
  assert.equal(await seen(via(PERSON)), PERSON, 'and without Cloudflare as before');
});

test('nobody can choose the address they come from', async () => {
  assert.equal(await seen(via('41.33.1.2', PERSON)), '41.33.1.2', 'only Cloudflare is believed');
  assert.equal(await seen(via(EDGE, PERSON, '45-87-80-62.sslip.io')), EDGE, 'and only on the name that goes through it');
  assert.equal(await seen(via(EDGE, 'somewhere')), EDGE);
  assert.equal(await seen(via(EDGE)), EDGE);
});

test('the allowed networks look at the person, not at Cloudflare', async () => {
  await seen(via(EDGE, PERSON));
  const r = await call('POST', '/api/admin/ips', { list: ['172.64.0.0/13'] }, via(EDGE, PERSON));
  assert.deepEqual([r.body.error, r.body.ip], ['would_lock_you_out', PERSON]);
  await ok('POST', '/api/admin/ips', { list: ['196.221.10.0/24'] }, via(EDGE, PERSON));
  await ok('GET', '/api/home', undefined, via(EDGE, PERSON));
  assert.equal((await call('GET', '/api/home', undefined, via(EDGE, '41.33.1.2'))).body.error, 'ip_blocked');
  await ok('POST', '/api/admin/ips', { list: [] }, via(EDGE, PERSON));
});
