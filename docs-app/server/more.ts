// Routes for published pages, forms, exports, imports, other programs and AI.
import type { Express, Request, Response } from 'express'
import { formRoutes } from './forms.ts'

export interface Kit { wrap: (f: (req: Request, res: Response) => any) => any; own: any; json: any; originOf: (r: any) => string }
export function extra(app: Express, k: Kit) {
  formRoutes(app, k)
}
