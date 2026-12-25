// Signing in: the password of DigiTell Tasks or one kept here, sessions, invitations, API keys, limits and allowed networks.
import net from 'node:net';
import { all, get, insert, run, setSetting, setting, tx, update, val } from './db.js';
import { audit } from './audit.js';
import { metaChanged, sweep } from './bus.js';
import { bad, checkPassword, denied, hashPassword, missing, now, Oops, sha, token } from './util.js';

/** The lengths a company can choose for a sign-in, in hours without opening the program. */
const LENGTHS = [1, 8, 24, 168, 336, 720, 2160];
export const sessionHours = () => setting('session_hours', 720);
const until = () => new Date(Date.now() + sessionHours() * 36e5).toISOString(),
  usedAt = (s) => Date.parse(s.expires_at) - sessionHours() * 36e5;
const tries = new Map();
/** At most n calls per key in the given minutes. */
export function limit(key, n, mins = 15) {
  const t = Date.now(),
    l = (tries.get(key) || []).filter((x) => t - x < mins * 6e4);
  if (l.length >= n) throw new Oops(429, 'too_many_tries');
  l.push(t);
  tries.set(key, l);
  if (tries.size > 20000) for (const [k, v] of tries) if (t - v.at(-1) > 36e5) tries.delete(k);
}
export const forgive = (key) => tries.delete(key);

/**
 * Asks DigiTell whether the password is right. Gives null, or what it knows about the person.
 * DIGITELL_LOGIN_URL is the sign-in of Tasks (…/api/login) or of Project Management (…/login, a form that answers with a redirect).
 * With `curious`, the name, team and picture come from Tasks too.
 */
async function digitell(email, password, curious) {
  const url = process.env.DIGITELL_LOGIN_URL;
  if (!url) return null;
  const tasks = new URL(url).pathname.startsWith('/api/'),
    ask = (to, o = {}, ms = 4000) => fetch(new URL(to, url), { redirect: 'manual', signal: AbortSignal.timeout(ms), ...o });
  let r;
  try {
    r = await ask(
      url,
      {
        method: 'POST',
        headers: { 'content-type': tasks ? 'application/json' : 'application/x-www-form-urlencoded' },
        body: tasks ? JSON.stringify({ email, password }) : new URLSearchParams({ email, password }),
      },
      8000,
    );
    if (r.status >= 500) throw new Error(`status ${r.status}`);
  } catch (e) {
    console.error('[login] DigiTell did not answer:', e.message);
    throw new Oops(503, 'digitell_down');
  }
  if (r.status === 429) throw new Oops(429, 'too_many_tries');
  const got = r.headers.get('set-cookie') || '';
  if (!tasks) return r.status >= 300 && r.status < 400 && /(^|[\s,;])sid=[^;\s]/.test(got) ? {} : null;
  const cookie = r.status === 200 && /(?:^|[\s,;])(tid=[\w-]+)/.exec(got)?.[1];
  if (!cookie) return null;
  const who = {},
    headers = { cookie };
  if (curious)
    try {
      const { me } = await (await ask('/api/boot', { headers })).json();
      who.name = String(me.name || '').trim();
      who.team = String(me.team || '').trim();
      const p = me.photo && (await ask(`/photo/${Number(me.id)}`, { headers }));
      if (p?.ok) who.photo = { mime: p.headers.get('content-type'), data: Buffer.from(await p.arrayBuffer()) };
    } catch (e) {
      console.error('[login] no name or picture from Tasks:', e.message); // they come in all the same
    }
  // Asking opened a session over there. Nobody uses it, so close it.
  ask('/api/logout', { method: 'POST', headers }).catch(() => {});
  return who;
}
export async function login({ email, password, ip, ua }) {
  const e = String(email || '')
      .trim()
      .toLowerCase(),
    pw = String(password || '');
  if (!e || !pw) throw bad('bad_login');
  limit(`in:${ip}`, 40);
  limit(`in:${ip}:${e}`, 8);
  limit(`in:*:${e}`, 60); // the same account tried from many places
  let u = get('SELECT * FROM users WHERE email=?', e),
    who = null,
    ok = false;
  if (u?.password_hash) ok = await checkPassword(pw, u.password_hash);
  if (!ok) {
    who = await digitell(e, pw, !u?.last_seen_at);
    ok = !!who;
  }
  if (!ok && !u?.password_hash) await checkPassword(pw, null);
  if (!ok) throw new Oops(401, 'bad_login');
  if (u && !u.active) throw denied('account_off');
  if (!u) {
    if (!setting('auto_join', true)) throw denied('not_invited');
    const id = insert('users', {
      email: e,
      name:
        who?.name?.slice(0, 80) ||
        e
          .split('@')[0]
          .split(/[._-]+/)
          .filter(Boolean)
          .map((w) => w[0].toUpperCase() + w.slice(1))
          .join(' ') ||
        e,
      role: 'member',
      color: val('SELECT count(*) FROM users') % 8,
      created_at: now(),
    });
    u = get('SELECT * FROM users WHERE id=?', id);
    audit({ user: u, ip }, 'people', 'joined with a DigiTell account', u.name);
    metaChanged();
  }
  forgive(`in:${ip}:${e}`);
  forgive(`in:*:${e}`);
  return { user: u, who, token: session(u.id, ip, ua) };
}
export function session(userId, ip, ua) {
  const t = token(32);
  insert('sessions', {
    token_hash: sha(t),
    user_id: userId,
    created_at: now(),
    expires_at: until(),
    ip,
    ua: String(ua || '').slice(0, 300),
  });
  return t;
}
/** Who a cookie belongs to. Every use starts the length again, except for a page that only refreshes itself (idle). */
export function whoIs(cookie, idle) {
  if (!cookie) return null;
  const s = get('SELECT * FROM sessions WHERE token_hash=?', sha(cookie));
  if (!s || s.expires_at < now()) return null;
  const u = get('SELECT * FROM users WHERE id=? AND active=1', s.user_id);
  if (!u) return null;
  if (idle) return u;
  if (Date.now() - usedAt(s) > 6e4) run('UPDATE sessions SET expires_at=? WHERE token_hash=?', until(), s.token_hash);
  return seen(u);
}
/** Whether the cookie or key that opened a live page still counts. Looking does not make it last longer. */
export const stillIn = (cookie, bearer) =>
  !!(bearer
    ? get('SELECT 1 FROM api_tokens t JOIN users u ON u.id=t.user_id AND u.active=1 WHERE t.token_hash=?', sha(String(bearer)))
    : get(
        'SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id AND u.active=1 WHERE s.token_hash=? AND s.expires_at>?',
        sha(cookie || ''),
        now(),
      ));
/** The company chose another length: every sign-in now counts it from its last use. */
export function setLength(ctx, h) {
  if (!LENGTHS.includes(h)) throw bad('bad_length');
  const was = sessionHours(),
    by = (h - was) * 36e5;
  tx(() => {
    setSetting('session_hours', h);
    for (const s of all('SELECT token_hash, expires_at FROM sessions'))
      run('UPDATE sessions SET expires_at=? WHERE token_hash=?', new Date(Date.parse(s.expires_at) + by).toISOString(), s.token_hash);
    audit(ctx, 'security', 'length of a sign-in changed', null, `${was} h > ${h} h`);
    sweep();
  });
}
export function whoHas(bearer) {
  const t = get('SELECT * FROM api_tokens WHERE token_hash=?', sha(String(bearer)));
  if (!t) return null;
  if (!t.last_used_at || Date.now() - Date.parse(t.last_used_at) > 6e4) run('UPDATE api_tokens SET last_used_at=? WHERE id=?', now(), t.id);
  const u = get('SELECT * FROM users WHERE id=? AND active=1', t.user_id);
  return u && seen(u);
}
const seen = (u) => {
  if (!u.last_seen_at || Date.now() - Date.parse(u.last_seen_at) > 3e5) run('UPDATE users SET last_seen_at=? WHERE id=?', now(), u.id);
  return u;
};
export const logout = (cookie) => cookie && run('DELETE FROM sessions WHERE token_hash=?', sha(cookie));
export const sessions = (u, cookie) =>
  all(
    'SELECT token_hash h, created_at at, expires_at, ip, ua FROM sessions WHERE user_id=? AND expires_at>? ORDER BY expires_at DESC',
    u.id,
    now(),
  ).map((s) => ({
    id: s.h.slice(0, 16),
    at: s.at,
    used: new Date(usedAt(s)).toISOString(),
    ip: s.ip,
    ua: s.ua,
    here: s.h === sha(cookie || ''),
  }));
export const endSession = (u, id) => {
  run('DELETE FROM sessions WHERE user_id=? AND substr(token_hash,1,16)=?', u.id, String(id));
  sweep();
};
export const endOthers = (u, keep) => {
  run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', u.id, sha(keep || ''));
  sweep();
};
/** An admin signs one person out everywhere, or everyone. The sign-in of who asks stays. */
export function signOut(ctx, { userId, everyone }, keep) {
  if (everyone !== true) {
    const u = get('SELECT * FROM users WHERE id=?', Number(userId) || 0);
    if (!u) throw missing();
    if (u.role === 'owner' && ctx.user.role !== 'owner') throw denied();
    endOthers(u, keep);
    audit(ctx, 'security', 'signed out everywhere', u.name);
  } else {
    const n = run('DELETE FROM sessions WHERE token_hash<>?', sha(keep || '')).changes;
    audit(ctx, 'security', 'everyone signed out', null, String(n));
    sweep();
  }
}

// ---- first run, invitations, passwords
export const setupCode = token(9);
export const needsSetup = () => !val('SELECT count(*) FROM users');
const strong = (pw) => {
  if (String(pw || '').length < 8) throw bad('short_password');
  return String(pw);
};
const mail = (e) => {
  const s = String(e || '')
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('bad_email');
  return s;
};
export async function setup({ code, name, email, password, company }, ip, ua) {
  limit(`setup:${ip}`, 10);
  if (!needsSetup()) throw denied();
  if (code !== setupCode) throw denied('bad_code');
  if (!String(name || '').trim()) throw bad('name_needed');
  const hash = await hashPassword(strong(password));
  const id = tx(() => {
    if (!needsSetup()) throw denied();
    if (company) setSetting('company', String(company).slice(0, 80));
    return insert('users', {
      email: mail(email),
      name: String(name).trim().slice(0, 80),
      role: 'owner',
      password_hash: hash,
      created_at: now(),
    });
  });
  return session(id, ip, ua);
}
export function invite(userId, days = 14) {
  run('DELETE FROM invites WHERE user_id=?', userId);
  const t = token(24);
  insert('invites', { token_hash: sha(t), user_id: userId, expires_at: new Date(Date.now() + days * 864e5).toISOString() });
  return `/#/join/${t}`;
}
export const invited = (t) => {
  const i = get('SELECT * FROM invites WHERE token_hash=? AND used_at IS NULL AND expires_at>?', sha(String(t)), now());
  if (!i) throw missing('invite_gone');
  const u = get('SELECT * FROM users WHERE id=? AND active=1', i.user_id);
  if (!u) throw missing('invite_gone');
  return { ...i, user: u };
};
export async function join(t, { password, name }, ip, ua) {
  limit(`join:${ip}`, 20);
  const i = invited(t),
    hash = await hashPassword(strong(password));
  tx(() => {
    if (run('UPDATE invites SET used_at=? WHERE token_hash=? AND used_at IS NULL', now(), i.token_hash).changes !== 1)
      throw missing('invite_gone');
    update('users', i.user_id, { password_hash: hash, ...(String(name || '').trim() ? { name: String(name).trim().slice(0, 80) } : {}) });
    run('DELETE FROM sessions WHERE user_id=?', i.user_id);
  });
  audit({ user: i.user, ip }, 'people', 'set a password', i.user.name);
  metaChanged();
  return session(i.user_id, ip, ua);
}
export async function setPassword(u, { old, password }, keep) {
  limit(`pw:${u.id}`, 10);
  if (u.password_hash && !(await checkPassword(old, u.password_hash))) throw bad('wrong_password');
  update('users', u.id, { password_hash: await hashPassword(strong(password)) });
  endOthers(u, keep);
  audit({ user: u }, 'people', 'changed the password', u.name);
}

// ---- people
export const userOut = (u) => ({
  id: u.id,
  name: u.name,
  title: u.title,
  role: u.role,
  color: u.color,
  avatar: u.avatar_id ? `/api/files/${u.avatar_id}/a` : null,
  active: !!u.active,
});
export function savePerson(ctx, b, id) {
  const old = id ? get('SELECT * FROM users WHERE id=?', Number(id)) : null;
  if (id && !old) throw missing();
  const me = ctx.user,
    row = {};
  if (old?.role === 'owner' && me.role !== 'owner') throw denied();
  if (b.role !== undefined && (!['owner', 'admin', 'member', 'guest'].includes(b.role) || (b.role === 'owner' && me.role !== 'owner')))
    throw denied('bad_role');
  if (b.name !== undefined || !old) {
    row.name = String(b.name || '')
      .trim()
      .slice(0, 80);
    if (!row.name) throw bad('name_needed');
  }
  if (b.email !== undefined || !old) {
    row.email = mail(b.email);
    if (get('SELECT 1 FROM users WHERE email=? AND id<>?', row.email, id || 0)) throw bad('email_taken');
  }
  if (b.title !== undefined) row.title = String(b.title || '').slice(0, 80);
  if (b.role !== undefined) row.role = b.role;
  if (b.active !== undefined) row.active = b.active ? 1 : 0;
  if (
    old?.role === 'owner' &&
    ((row.role && row.role !== 'owner') || row.active === 0) &&
    val("SELECT count(*) FROM users WHERE role='owner' AND active=1") < 2
  )
    throw bad('last_owner');
  return tx(() => {
    if (old) {
      update('users', old.id, row);
      if (row.active === 0) {
        run('DELETE FROM sessions WHERE user_id=?', old.id);
        run('DELETE FROM api_tokens WHERE user_id=?', old.id);
        sweep();
      }
    } else id = insert('users', { color: val('SELECT count(*) FROM users') % 8, ...row, created_at: now() });
    if (b.teams) {
      run('DELETE FROM team_members WHERE user_id=?', Number(id));
      for (const t of b.teams) run('INSERT OR IGNORE INTO team_members SELECT id, ? FROM teams WHERE id=?', Number(id), Number(t));
    }
    audit(
      ctx,
      'people',
      old
        ? row.active === 0
          ? 'account turned off'
          : row.active === 1 && !old.active
            ? 'account turned on'
            : 'person changed'
        : 'person added',
      row.name || old.name,
      old && row.role && row.role !== old.role ? `${old.role} > ${row.role}` : undefined,
    );
    metaChanged();
    return Number(id);
  });
}
/** Many people at once: one per line, "name, email, team, role". */
export function addMany(ctx, text) {
  const out = { added: 0, skipped: [] };
  for (const line of String(text || '').split(/\r?\n/)) {
    const [name, email, team, role] = line.split(/[,;\t]/).map((x) => x.trim());
    if (!name && !email) continue;
    try {
      tx(() => {
        let t = [];
        if (team) {
          const f = get('SELECT id FROM teams WHERE lower(name)=lower(?)', team);
          t = [f ? f.id : insert('teams', { name: team, color: val('SELECT count(*) FROM teams') % 8 })];
        }
        savePerson(ctx, { name, email, teams: t, role: ['admin', 'member', 'guest'].includes(role) ? role : 'member' });
      });
      out.added++;
    } catch (e) {
      if (!e.code) throw e;
      out.skipped.push({ line, code: e.code });
    }
  }
  return out;
}

// ---- API keys and allowed networks
export const keys = (u) => all('SELECT id, name, created_at at, last_used_at used FROM api_tokens WHERE user_id=? ORDER BY id DESC', u.id);
export function addKey(ctx, name) {
  if (val('SELECT count(*) FROM api_tokens WHERE user_id=?', ctx.user.id) >= 20) throw bad('too_many_keys');
  const t = `spr_${token(30)}`,
    n =
      String(name || '')
        .trim()
        .slice(0, 60) || 'Key';
  insert('api_tokens', { user_id: ctx.user.id, name: n, token_hash: sha(t), created_at: now() });
  audit(ctx, 'people', 'API key made', n);
  return { token: t };
}
export function dropKey(ctx, id) {
  run('DELETE FROM api_tokens WHERE id=? AND user_id=?', Number(id), ctx.user.id);
  audit(ctx, 'people', 'API key removed');
}
const v4 = (ip) => ip.replace(/^::ffff:/i, '');
export function inNet(ip, cidr) {
  const [a, bits] = cidr.trim().split('/'),
    x = v4(ip),
    kind = net.isIP(x);
  if (!kind || net.isIP(a) !== kind) return false;
  const l = new net.BlockList();
  const f = kind === 6 ? 'ipv6' : 'ipv4';
  if (bits === undefined) l.addAddress(a, f);
  else l.addSubnet(a, Number(bits), f);
  return l.check(x, f);
}
export const allowedIp = (ip) => {
  const l = setting('ip_allow', []);
  return !l.length || l.some((c) => inNet(ip, c));
};
export function setAllowed(ctx, list) {
  const l = (list || []).map((x) => String(x).trim()).filter(Boolean);
  for (const c of l) {
    const [a, b] = c.split('/'),
      k = net.isIP(a);
    if (!k || (b !== undefined && !(Number.isInteger(Number(b)) && b !== '' && Number(b) >= 0 && Number(b) <= (k === 6 ? 128 : 32))))
      throw bad('bad_ip', { ip: c });
  }
  if (l.length && !l.some((c) => inNet(ctx.ip, c))) throw bad('would_lock_you_out', { ip: v4(ctx.ip) });
  setSetting('ip_allow', l);
  audit(ctx, 'security', 'allowed networks changed', null, l.join(', '));
}
export const tidy = () => {
  run('DELETE FROM sessions WHERE expires_at<?', now());
  run('DELETE FROM invites WHERE expires_at<?', now());
};
