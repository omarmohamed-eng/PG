import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Principal } from '../services/auth.js';
import type { AppSettings, DataSource } from '../services/settings.js';
import type { Lang, T } from './i18n.js';

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  query: URLSearchParams;
  body: Record<string, string>;
  rawBody: Buffer;
  principal: Principal | null;
  lang: Lang;
  t: T;
  settings: AppSettings;
  source: DataSource;
  csrf: string;
  visibleTeams: string[];
  status: { lastSync: string | null; workerHeartbeat: string | null; lastError: string | null };
  nowMs: number;
}

export interface Reply { status?: number; headers?: Record<string, string | string[]>; body?: string | Buffer }
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
