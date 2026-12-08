import { hmacSha256Hex, safeEqualHex } from '../lib/crypto.js';

export interface WebhookEvent {
  action?: string;
  created_at?: string;
  resource?: { gid: string; resource_type?: string; resource_subtype?: string };
  parent?: { gid: string; resource_type?: string } | null;
  change?: { field?: string };
}

export type WebhookOutcome =
  | { kind: 'handshake'; secret: string }
  | { kind: 'heartbeat' }
  | { kind: 'events'; events: WebhookEvent[] }
  | { kind: 'rejected'; status: number; reason: string };

/**
 * Pure webhook request handling:
 *  - handshake: Asana sends X-Hook-Secret once; we must echo it and store it.
 *  - every later delivery carries X-Hook-Signature = hex HMAC-SHA256(secret, raw body).
 *  - heartbeats are signed deliveries with an empty events array.
 */
export function handleWebhook(headers: Record<string, string | undefined>, rawBody: Buffer, storedSecret: string | null): WebhookOutcome {
  const hookSecret = headers['x-hook-secret'];
  if (hookSecret) {
    if (storedSecret) return { kind: 'rejected', status: 409, reason: 'handshake already completed for this webhook' };
    if (!/^[\w-]{8,512}$/.test(hookSecret)) return { kind: 'rejected', status: 400, reason: 'malformed hook secret' };
    return { kind: 'handshake', secret: hookSecret };
  }
  if (!storedSecret) return { kind: 'rejected', status: 401, reason: 'unknown webhook or no handshake yet' };
  const sig = headers['x-hook-signature'];
  if (!sig || !/^[0-9a-f]+$/i.test(sig)) return { kind: 'rejected', status: 401, reason: 'missing signature' };
  if (!safeEqualHex(hmacSha256Hex(storedSecret, rawBody), sig.toLowerCase())) return { kind: 'rejected', status: 401, reason: 'bad signature' };
  let parsed: { events?: WebhookEvent[] };
  try { parsed = JSON.parse(rawBody.toString('utf8')) as { events?: WebhookEvent[] }; } catch { return { kind: 'rejected', status: 400, reason: 'invalid JSON' }; }
  const events = Array.isArray(parsed.events) ? parsed.events : [];
  if (events.length === 0) return { kind: 'heartbeat' };
  return { kind: 'events', events };
}

/** Task GIDs an event batch affects (stories point at their parent task). Only these are fetched. */
export function affectedTaskGids(events: WebhookEvent[]): string[] {
  const out = new Set<string>();
  for (const e of events) {
    if (e.resource?.resource_type === 'task') out.add(e.resource.gid);
    else if (e.resource?.resource_type === 'story' && e.parent?.resource_type === 'task') out.add(e.parent.gid);
    if (e.resource?.resource_type === 'task' && e.parent?.resource_type === 'task') out.add(e.parent.gid);
  }
  return [...out];
}
