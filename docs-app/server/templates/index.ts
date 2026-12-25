import type { Tpl } from './kit.ts'
import { CLIENTS } from './clients.ts'
import { MARKETING } from './marketing.ts'
import { PROJECTS } from './projects.ts'

export const TPLS: Tpl[] = [...MARKETING, ...PROJECTS, ...CLIENTS]
