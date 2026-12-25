import { insert, run } from './db.js';
import { now } from './util.js';
/** A line in the audit log: who changed settings, people, access or whole projects. */
export function audit(ctx, area, action, target, detail) {
  insert('audit', {
    at: now(),
    user_id: ctx?.user?.id ?? null,
    ip: ctx?.ip ?? null,
    area,
    action,
    target: target ?? null,
    detail: detail === undefined ? null : typeof detail === 'string' ? detail : JSON.stringify(detail),
  });
}
export const trimAudit = (days = 730) => run('DELETE FROM audit WHERE at<?', new Date(Date.now() - days * 864e5).toISOString());
