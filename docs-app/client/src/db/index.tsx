import type { Ed } from '../editor/ed.ts'
export const freshDb = { id: '' }
export const DbFull = (_: { id: string; view?: string }) => <div className="db-wait" />
export const DbInline = (_: { ed: Ed; id: string; db: string; link?: boolean; fresh?: boolean }) => <div className="db-wait" />
