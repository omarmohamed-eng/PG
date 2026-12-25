// Takes the pictures of the ready-made templates for the gallery, from a running copy of the app.
// Run: node tools/shots.ts http://127.0.0.1:4100 someone@example.com password [key key …]
// Needs Playwright with a browser. Every template is taken in both languages, light and dark.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import sharp from 'sharp'
import { TPLS } from '../server/templates/index.ts'

const [base, email, password, ...only] = process.argv.slice(2)
if (!password) { console.error('node tools/shots.ts <address> <email> <password> [template…]'); process.exit(1) }
const { chromium } = createRequire(import.meta.url)('playwright')
const out = new URL('../client/public/tpl/', import.meta.url)
fs.mkdirSync(out, { recursive: true })
/** Views that need the network look better on another tab. */
const TAB: Record<string, number> = { trip: 1 }

const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
if (!r.ok) throw new Error('sign-in failed: ' + r.status)
const cookie = r.headers.get('set-cookie')!.split(';')[0]
const jobs = TPLS.filter((t) => !only.length || only.includes(t.key)).flatMap((t) => (['ar', 'en'] as const).map((lang) => ({ key: t.key, lang })))
const browser = await chromium.launch()
let done = 0
async function work() {
  const page = await browser.newPage({ viewport: { width: 1120, height: 700 } })
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const a = await fetch(base + '/api/m/tpl.show', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(j) }).then((x) => x.json())
    if (!a.id) throw new Error(`${j.key} ${j.lang}: ${JSON.stringify(a)}`)
    for (const mode of ['light', 'dark']) {
      await page.goto(`${base}/s/${a.id}?embed=1&mode=${mode}&look=dt`, { waitUntil: 'load' })
      await page.waitForSelector('.pg .body-a .ProseMirror')
      await page.waitForTimeout(600)
      const tab = TAB[j.key]
      if (tab) { await page.locator('.dbar').first().locator('.vt').nth(tab).click(); await page.waitForTimeout(400) }
      const shot = await page.screenshot()
      fs.writeFileSync(new URL(`${j.key}-${j.lang}-${mode}.webp`, out), await sharp(shot).resize(720, 450).webp({ quality: 74 }).toBuffer())
      done++
    }
  }
  await page.close()
}
await Promise.all([work(), work(), work()])
await browser.close()
console.log(done, 'pictures')
