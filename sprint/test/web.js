// The program on a free port, and a way to call it as several people, each with their own cookie.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import { dataDir, open } from '../server/db.js';
import { makeApp } from '../server/index.js';

export async function serve() {
  open(':memory:');
  const server = makeApp().listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`,
    jar = {};
  const call = async (method, url, body, { as = 'owner', headers = {}, raw } = {}) => {
    const r = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: {
        ...(method === 'GET' ? {} : { 'x-sprint': '1' }),
        ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}),
        ...(jar[as] ? { cookie: jar[as] } : {}),
        ...headers,
      },
      body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    const c = r.headers.get('set-cookie');
    if (c && as) jar[as] = c.split(';')[0];
    const t = await r.text();
    let j = t;
    try {
      j = JSON.parse(t);
    } catch {
      /* not JSON */
    }
    return { status: r.status, body: j, headers: r.headers };
  };
  const ok = async (...a) => {
    const r = await call(...a);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const close = () => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(dataDir, { recursive: true, force: true });
  };
  return { base, jar, call, ok, close };
}
