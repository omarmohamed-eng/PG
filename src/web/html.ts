export class Safe { constructor(readonly s: string) {} toString() { return this.s; } }
export const raw = (s: string) => new Safe(s);
export function esc(v: unknown): string {
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
function render(v: unknown): string {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}
/** Tagged template that escapes every interpolation unless it is Safe. */
export function html(strings: TemplateStringsArray, ...vals: unknown[]): Safe {
  let out = strings[0] ?? '';
  vals.forEach((v, i) => { out += render(v) + (strings[i + 1] ?? ''); });
  return new Safe(out);
}
/** Only http(s) links from external data are rendered as links. */
export const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);
