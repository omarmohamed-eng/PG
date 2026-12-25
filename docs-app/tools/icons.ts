// Writes shared/iconsvg.ts: the drawings of the page icons and of the column kinds, for files made on the server.
// Run: node tools/icons.ts
import fs from 'node:fs'
const src = fs.readFileSync('client/src/picons.ts', 'utf8')
const names = [...src.slice(src.indexOf('export const PICONS')).matchAll(/'([a-z0-9-]+)':\s*(\w+)/g)].map((m) => [m[1], m[2]])
// Names change between versions of lucide; its own index knows which file each one lives in.
const index = fs.readFileSync('node_modules/lucide-react/dist/esm/lucide-react.mjs', 'utf8')
const fileOf = (c: string) => index.match(new RegExp(`\\b(?:default as )?${c}\\b[^;]*?from '\\./icons/([\\w-]+)\\.mjs'`))?.[1]
async function draw(n: string, c: string): Promise<string> {
  let f = fileOf(({ IMap: 'Map', IImage: 'Image' } as any)[c] || c) || n
  // An older name only points at the file of the new one.
  f = fs.readFileSync(`node_modules/lucide-react/dist/esm/icons/${f}.mjs`, 'utf8').match(/from '\.\/([\w-]+)\.mjs'/)?.[1] || f
  const { __iconData } = await import(`lucide-react/dist/esm/icons/${f}.mjs`)
  return __iconData.node.map(([t, a]: [string, any]) => `<${t} ${Object.entries(a).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('')
}
const out: Record<string, string> = {}, kinds: Record<string, string> = {}
for (const [n, c] of names) out[n] = await draw(n, c)
const types = /const ICONS: Record<PropType, any> = \{(.+)\}/.exec(fs.readFileSync('client/src/db/types.tsx', 'utf8'))![1]
for (const m of types.matchAll(/(\w+): (\w+)/g)) kinds[m[1]] = await draw(m[2], m[2])
for (const [k, c] of [['_page', 'FileText'], ['_db', 'Table2'], ['_file', 'Paperclip'], ['_check', 'Check']]) kinds[k] = await draw(c, c)
const js = (o: any) => JSON.stringify(o, null, 1)
fs.writeFileSync('shared/iconsvg.ts', `// Made by tools/icons.ts from lucide (ISC licence). Do not edit by hand.\nexport const ICON_SVG: Record<string, string> = ${js(out)}\nexport const KIND_SVG: Record<string, string> = ${js(kinds)}\n`)
console.log(names.length, 'icons,', Object.keys(kinds).length, 'kinds')
