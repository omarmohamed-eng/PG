// Routes for published pages, forms, exports, imports, other programs and AI.
import express, { type Express, type Request, type Response } from 'express'
import { formRoutes } from './forms.ts'
import { exportRoutes } from './export/index.ts'
import { siteRoutes } from './site.ts'
import './templates.ts'
import { importBoot, importRoutes } from './import/jobs.ts'
import { who } from './auth.ts'
import { oauthRoutes, sweep } from './api/keys.ts'
import { mcpRoutes } from './api/mcp.ts'
import { restRoutes } from './api/rest.ts'
import { onDaily } from './auto.ts'
import { agentBoot, aiBoot } from './ai/index.ts'
import './feeds/index.ts'
import './hello.ts'
import { feedBoot } from './feeds/run.ts'
import { backupRoutes, nightly } from './backup.ts'
import { calRoutes } from './cals.ts'

export interface Kit { wrap: (f: (req: Request, res: Response) => any) => any; own: any; json: any; originOf: (r: any) => string }
export function extra(app: Express, k: Kit) {
  formRoutes(app, k)
  importRoutes(app, k, who)
  exportRoutes(app, k)
  siteRoutes(app, k)
  calRoutes(app, k)
  const form = [express.json({ limit: '100kb' }), express.urlencoded({ extended: false, limit: '100kb' })]
  oauthRoutes(app, k.originOf, form)
  mcpRoutes(app, k.originOf, express.json({ limit: '4mb' }))
  restRoutes(app, k.originOf, express.json({ limit: '8mb' }))
  onDaily(sweep)
  importBoot()
  aiBoot()
  agentBoot()
  feedBoot()
  backupRoutes(app)
  if (process.env.NODE_ENV !== 'test') setInterval(() => { nightly().catch((e) => console.error('backup', e)) }, 300000).unref()
}
