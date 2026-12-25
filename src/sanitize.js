// Cleans the HTML of an edited document before it is stored or shown on the public page.
// Only formatting tags survive; every attribute is dropped except a short list, and style keeps only safe properties.
const TAGS = new Set(['p', 'div', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'h1', 'h2', 'h3', 'h4', 'span', 'font', 'hr', 'blockquote', 'sub', 'sup', 'small', 'img']);
const VOID = new Set(['br', 'hr', 'img']);
const STYLE_PROPS = new Set(['text-align', 'font-weight', 'font-style', 'text-decoration', 'color', 'background-color', 'font-size', 'width',
  'margin-top', 'margin-bottom', 'padding', 'border', 'direction', 'line-height']);

function cleanStyle(style) {
  return String(style).split(';').map((d) => {
    const i = d.indexOf(':');
    if (i < 0) return '';
    const k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim();
    if (!STYLE_PROPS.has(k) || /url\s*\(|expression|javascript|[<>"\\]/i.test(v) || v.length > 60) return '';
    return `${k}: ${v}`;
  }).filter(Boolean).join('; ');
}

function cleanAttrs(tag, raw) {
  const out = [];
  const re = /([a-zA-Z-]+)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase(), val = m[3] ?? m[4] ?? m[5] ?? '';
    if (name === 'style') { const st = cleanStyle(val); if (st) out.push(`style="${st}"`); }
    else if (['colspan', 'rowspan'].includes(name) && /^\d{1,2}$/.test(val)) out.push(`${name}="${val}"`);
    else if (name === 'dir' && /^(rtl|ltr|auto)$/.test(val)) out.push(`dir="${val}"`);
    else if (name === 'align' && /^(right|left|center|justify)$/.test(val)) out.push(`style="text-align: ${val}"`);
    else if (name === 'color' && tag === 'font' && /^#?[0-9a-zA-Z]{3,20}$/.test(val)) out.push(`style="color: ${val}"`);
    else if (name === 'class' && /^[a-z0-9 _-]{1,60}$/.test(val)) out.push(`class="${val}"`);
    else if (name === 'src' && tag === 'img' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length < 400000) out.push(`src="${val}"`);
  }
  return out.length ? ' ' + out.join(' ') : '';
}

function sanitizeHtml(html) {
  let s = String(html || '').slice(0, 300000);
  // Drop whole dangerous elements with their content, then comments.
  s = s.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript|textarea|select|button|form|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (whole, name, attrs) => {
    const tag = name.toLowerCase();
    if (!TAGS.has(tag)) return '';
    if (whole.startsWith('</')) {
      if (VOID.has(tag)) return '';
      const at = stack.lastIndexOf(tag);
      if (at < 0) return '';
      const closing = stack.splice(at).reverse().map((t) => `</${t}>`).join('');
      return closing;
    }
    if (tag === 'img' && !/src\s*=\s*["']?data:image/i.test(attrs)) return '';
    if (!VOID.has(tag)) stack.push(tag);
    return `<${tag}${cleanAttrs(tag, attrs.replace(/\/\s*$/, ''))}>`;
  });
  // Stray angle brackets left in text become entities; close what is still open.
  s = s.replace(/<(?![a-z/])/gi, '&lt;');
  return s + stack.reverse().map((t) => `</${t}>`).join('');
}

const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = { sanitizeHtml, escHtml };
