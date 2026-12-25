import type { Tpl } from './kit.ts'
import { CLIENTS } from './clients.ts'
import { MARKETING } from './marketing.ts'
import { OPS } from './ops.ts'
import { PERSONAL } from './personal.ts'
import { PROJECTS } from './projects.ts'
import { TEAM } from './team.ts'

export const TPLS: Tpl[] = [...MARKETING, ...PROJECTS, ...CLIENTS, ...TEAM, ...OPS, ...PERSONAL]
