// Google Calendar: reads busy times and creates events with a Meet link.
const { token } = require('./secure');
const SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.freebusy',
];

module.exports = function google({ db, vault, baseUrl, bases = {} }) {
  const AUTH = bases.auth || 'https://accounts.google.com/o/oauth2/v2/auth';
  const TOKEN = bases.token || 'https://oauth2.googleapis.com/token';
  const REVOKE = bases.revoke || 'https://oauth2.googleapis.com/revoke';
  const API = bases.api || 'https://www.googleapis.com/calendar/v3';
  const access = new Map(), busy = new Map();

  const config = () => ({ id: db.setting('google_id'), secret: vault.open(db.setting('google_secret')) });
  const configured = () => { const c = config(); return !!(c.id && c.secret); };
  const redirect = () => `${baseUrl()}/google/callback`;

  async function call(url, opts = {}) {
    const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(12_000) });
    if (r.status === 204) return null;
    const text = await r.text();
    let body; try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!r.ok) {
      const e = new Error((body && (body.error_description || (body.error && body.error.message) || body.error)) || `Google ${r.status}`);
      e.status = r.status; e.code = body && typeof body.error === 'string' ? body.error : '';
      throw e;
    }
    return body;
  }
  const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });

  function authUrl(state) {
    return `${AUTH}?${new URLSearchParams({
      client_id: config().id, redirect_uri: redirect(), response_type: 'code', scope: SCOPES.join(' '),
      access_type: 'offline', prompt: 'consent', state,
    })}`;
  }

  async function connect(userId, code) {
    const c = config();
    const t = await call(TOKEN, form({ code, client_id: c.id, client_secret: c.secret, redirect_uri: redirect(), grant_type: 'authorization_code' }));
    if (!t.refresh_token) throw new Error('Google did not return a refresh token');
    const granted = String(t.scope || '').split(' ');
    if (SCOPES.slice(2).some((s) => !granted.includes(s))) { const e = new Error('calendar access not granted'); e.code = 'scope'; throw e; }
    let email = '';
    // The token came straight from Google over TLS, so its payload can be read without a signature check.
    try { email = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url')).email || ''; } catch { /* shown as connected without an address */ }
    db.run('UPDATE users SET google_token=?, google_email=?, google_error=NULL WHERE id=?', vault.seal(t.refresh_token), email, userId);
    access.delete(userId); busy.clear();
  }

  async function disconnect(user) {
    if (user.google_token) await call(REVOKE, form({ token: vault.open(user.google_token) })).catch(() => {});
    db.run('UPDATE users SET google_token=NULL, google_email=NULL, google_error=NULL WHERE id=?', user.id);
    access.delete(user.id); busy.clear();
  }

  async function bearer(user) {
    const hit = access.get(user.id);
    if (hit && hit.exp > Date.now()) return hit.token;
    const c = config();
    const t = await call(TOKEN, form({ client_id: c.id, client_secret: c.secret, refresh_token: vault.open(user.google_token), grant_type: 'refresh_token' }));
    access.set(user.id, { token: t.access_token, exp: Date.now() + (t.expires_in - 120) * 1000 });
    return t.access_token;
  }

  async function api(user, method, path, body) {
    try {
      const out = await call(API + path, {
        method, headers: { authorization: `Bearer ${await bearer(user)}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (user.google_error) db.run('UPDATE users SET google_error=NULL WHERE id=?', user.id);
      return out;
    } catch (e) {
      if (e.status === 401) access.delete(user.id);
      if (e.status !== 404 && e.status !== 410) db.run('UPDATE users SET google_error=? WHERE id=?', String(e.message).slice(0, 200), user.id);
      throw e;
    }
  }

  // Busy intervals of the primary calendar. Throws when Google cannot be read: the caller must not offer the time.
  async function busyTimes(user, from, to, fresh) {
    const key = `${user.id}:${from}:${to}`, hit = busy.get(key);
    if (!fresh && hit && hit.exp > Date.now()) return hit.list;
    const r = await api(user, 'POST', '/freeBusy', { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: [{ id: 'primary' }] });
    const cal = r.calendars.primary || Object.values(r.calendars)[0];
    if (cal.errors && cal.errors.length) throw new Error('Google calendar not readable');
    const list = cal.busy.map((b) => [Date.parse(b.start), Date.parse(b.end)]);
    if (busy.size > 500) busy.clear();
    busy.set(key, { list, exp: Date.now() + 60_000 });
    return list;
  }

  async function saveEvent(user, eventId, ev, wantMeet) {
    const body = {
      summary: ev.summary, description: ev.description, location: ev.location || undefined,
      start: { dateTime: new Date(ev.start).toISOString() }, end: { dateTime: new Date(ev.end).toISOString() },
      attendees: ev.attendees.map((a) => ({ email: a.email, displayName: a.name })), guestsCanSeeOtherGuests: !ev.hideGuests,
    };
    if (eventId) {
      try { return await api(user, 'PATCH', `/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=none`, body); }
      catch (e) { if (e.status !== 404 && e.status !== 410) throw e; }
    }
    if (wantMeet) body.conferenceData = { createRequest: { requestId: token(12), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
    return api(user, 'POST', '/calendars/primary/events?conferenceDataVersion=1&sendUpdates=none', body);
  }

  async function deleteEvent(user, eventId) {
    try { await api(user, 'DELETE', `/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=none`); }
    catch (e) { if (e.status !== 404 && e.status !== 410) throw e; }
  }
  return { configured, redirect, authUrl, connect, disconnect, busyTimes, saveEvent, deleteEvent, forget: () => busy.clear() };
};
