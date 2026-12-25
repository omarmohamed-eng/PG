// Builds the page: node build.js. With --check it only lists texts that have no Arabic yet.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { spoken, TEMPLATES } from './server/templates.js';

const root = path.dirname(fileURLToPath(import.meta.url)),
  web = path.join(root, 'web'),
  out = path.join(web, 'build');
const sources = fs
  .readdirSync(web)
  .filter((f) => /\.jsx?$/.test(f))
  .map((f) => fs.readFileSync(path.join(web, f), 'utf8'));

// Every icon named anywhere in the code, and nothing else.
function icons() {
  const dir = path.join(root, 'node_modules/lucide-static/icons'),
    have = new Set(
      fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.svg'))
        .map((f) => f.slice(0, -4)),
    );
  const used = new Set(
    [
      ...sources,
      fs.readFileSync(path.join(root, 'server/templates.js'), 'utf8'),
      fs.readFileSync(path.join(root, 'server/importer.js'), 'utf8'),
    ]
      .flatMap((s) => [...s.matchAll(/['"]([a-z][a-z0-9]*(?:-[a-z0-9]+)*)['"]/g)].map((m) => m[1]))
      .filter((n) => have.has(n)),
  );
  return `export default ${JSON.stringify(
    Object.fromEntries(
      [...used].sort().map((n) => [
        n,
        fs
          .readFileSync(path.join(dir, `${n}.svg`), 'utf8')
          .replace(/<!--[\s\S]*?-->/g, '')
          .replace(/^[\s\S]*?<svg[^>]*>/, '')
          .replace('</svg>', '')
          .replace(/\s*\n\s*/g, '')
          .trim(),
      ]),
    ),
  )}`;
}
/** Icon names written in the code that the icon set does not have. */
export function lostIcons() {
  const dir = path.join(root, 'node_modules/lucide-static/icons');
  return [
    ...new Set(
      sources.flatMap((s) =>
        [
          ...s.matchAll(
            /(?:\bicon: |<(?:Btn|Pill|Empty|Pick|Fig|Nav|Fly|Drop)\b[^>]*? icon=|<(?:Icon|Ib) n=)\{?["']([a-z][a-z0-9-]*)["']/g,
          ),
        ].map((m) => m[1]),
      ),
    ),
  ].filter((n) => !fs.existsSync(path.join(dir, `${n}.svg`)));
}
/** English that the server sends and the page translates: ready rules, templates, mistakes in a search, and the words of the audit log. */
function sent() {
  const read = (f) => fs.readFileSync(path.join(root, 'server', f), 'utf8'),
    flat = (s) => s.replace(/([([{])\s*\n\s*/g, '$1').replace(/\s*\n\s*/g, ' '), // one call may be laid out over several lines
    all = (s, re) => [...s.matchAll(re)].map((m) => (m[1] ?? m[2]).replace(/\\(['"\\])/g, '$1')),
    Q = `(?:'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)")`;
  const templates = flat(read('templates.js')),
    search = read('jql.js'),
    servers = fs
      .readdirSync(path.join(root, 'server'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => flat(read(f)))
      .join('\n');
  const ready = new Set();
  for (const t of Object.values(TEMPLATES)) spoken(t, (s) => (ready.add(s), s));
  return [
    ...ready,
    ...all(flat(read('automation.js').split('export const LIBRARY')[1]), new RegExp(`\\b(?:name|group): ${Q}`, 'g')),
    ...all(templates, new RegExp(`\\babout: ${Q}`, 'g')),
    ...all(templates, new RegExp(`name: ${Q}, (?:about|doc):`, 'g')),
    ...all(flat(search), new RegExp(`fail\\(${Q}`, 'g')),
    ...all(search.match(/const NONE = \{[\s\S]*?\n\};/)[0], new RegExp(`: ${Q}`, 'g')),
    ...[...servers.matchAll(/\baudit\((?:ctx|c|null|\{[^}]*\}), '\w+', ([^;]*?), (?:p|b|i|u|l|n|nm|null|name|row|r|`)/g)]
      .flatMap((m) => all(m[1], /'([a-zA-Z][^']+)'/g))
      .map((x) => x[0].toUpperCase() + x.slice(1)),
  ];
}
/** Texts passed to t(), to see what the Arabic list still lacks. */
export function texts() {
  const here = sources.flatMap((s) =>
    [...s.matchAll(/\b[tT]\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)]
      .map((m) => (m[1] ?? m[2]).replace(/\\(['"\\])/g, '$1'))
      .concat([...s.matchAll(/\bplural\([^']+?,\s*'([^']+)',\s*'([^']+)'/g)].flatMap((m) => [m[1], m[2]])),
  );
  return [...new Set([...here, ...sent()])].sort();
}
export async function build({ dev = false } = {}) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'assets'), { recursive: true });
  const r = await esbuild.build({
    entryPoints: { main: path.join(web, 'main.jsx'), theme: path.join(web, 'theme.js') },
    bundle: true,
    splitting: true,
    format: 'esm',
    target: 'es2022',
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    metafile: true,
    outdir: out,
    entryNames: 'assets/[name]-[hash]',
    chunkNames: 'assets/[name]-[hash]',
    assetNames: 'assets/[name]-[hash]',
    publicPath: '/',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.woff2': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'none',
    plugins: [
      {
        name: 'icons',
        setup(b) {
          b.onResolve({ filter: /^icons$/ }, () => ({ path: 'icons', namespace: 'icons' }));
          b.onLoad({ filter: /.*/, namespace: 'icons' }, () => ({ contents: icons(), loader: 'js' }));
        },
      },
    ],
  });
  const file = (re) =>
    Object.keys(r.metafile.outputs)
      .map((f) => path.basename(f))
      .find((f) => re.test(f));
  fs.cpSync(path.join(web, 'public'), out, { recursive: true });
  fs.writeFileSync(
    path.join(out, 'index.html'),
    fs
      .readFileSync(path.join(web, 'index.html'), 'utf8')
      .replace('%THEME%', `/assets/${file(/^theme-.*\.js$/)}`)
      .replace('%JS%', `/assets/${file(/^main-.*\.js$/)}`)
      .replace('%CSS%', `/assets/${file(/^main-.*\.css$/)}`)
      .replace('%FONT%', `/assets/${file(/^ibm-plex-sans-latin-400-normal.*woff2$/)}`),
  );
  if (!dev)
    for (const f of fs.readdirSync(path.join(out, 'assets')))
      if (/\.(js|css)$/.test(f)) {
        const p = path.join(out, 'assets', f);
        fs.writeFileSync(`${p}.br`, zlib.brotliCompressSync(fs.readFileSync(p)));
      }
  const size = (re) =>
    fs
      .readdirSync(path.join(out, 'assets'))
      .filter((f) => re.test(f))
      .reduce((n, f) => n + fs.statSync(path.join(out, 'assets', f)).size, 0);
  // what the browser fetches before the first page shows: the main file and everything it imports at once
  const outs = r.metafile.outputs,
    first = new Set();
  const need = (f) => {
    if (first.has(f)) return;
    first.add(f);
    for (const i of outs[f].imports) if (i.kind === 'import-statement') need(i.path);
  };
  need(Object.keys(outs).find((f) => /^main-.*\.js$/.test(path.basename(f))));
  return {
    js: size(/\.js$/),
    first: [...first].reduce((n, f) => n + fs.statSync(path.join(out, 'assets', `${path.basename(f)}${dev ? '' : '.br'}`)).size, 0),
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const { default: ar } = await import('./web/ar.js');
    const lost = lostIcons();
    if (lost.length) {
      console.log(`Icons that do not exist: ${lost.join(', ')}`);
      process.exitCode = 1;
    }
    const miss = texts().filter((x) => !(x in ar));
    console.log(miss.length ? miss.join('\n') : 'Every text has Arabic.');
    if (miss.length) process.exitCode = 1;
  } else {
    const s = await build({ dev: process.argv.includes('--dev') });
    console.log(`Built. All code ${Math.round(s.js / 1024)} KB, first load ${Math.round(s.first / 1024)} KB.`);
  }
}
