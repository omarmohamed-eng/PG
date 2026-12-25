// Starts in the browser. A form's link opens only what it needs, not the whole app.
import '@fontsource-variable/alexandria'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/500.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import '@fontsource/ibm-plex-sans-arabic/700.css'
import '@fontsource-variable/noto-naskh-arabic'
import './css/base.css'
import './css/shell.css'
import './css/page.css'
import './css/db.css'
import './css/views.css'
import './css/wins.css'
import { createRoot } from 'react-dom/client'
import { SITE } from './sitecfg.ts'
import { watchKeyboard } from './keyboard.ts'

watchKeyboard()
const root = createRoot(document.getElementById('root')!), form = /^\/form\/([\w-]+)/.exec(location.pathname)?.[1]
if (form) Promise.all([import('./fill.tsx'), import('./ui.tsx')]).then(([{ FillPage }, { PopLayer, Safe, TipLayer, ToastLayer }]) => root.render(<Safe><FillPage id={form} /><PopLayer /><ToastLayer /><TipLayer /></Safe>))
else if (SITE) import('./site.tsx').then(({ Site }) => root.render(<Site />))
else import('./app.tsx').then(({ Root }) => root.render(<Root />))
