// Opening a row the way its view asks: beside the page, in the middle, or on its own.
import { setQuery, openPage, parse } from '../route.ts'
import { fresh } from '../actions.tsx'

/** The rows on screen in the order they are shown, so the arrows of an open row can walk through them. */
export const peekList = { ids: [] as string[] }
export type OpenMode = 'side' | 'center' | 'full'
export const openRow = (id: string, mode: OpenMode = 'side', e?: { metaKey?: boolean; ctrlKey?: boolean; button?: number; shiftKey?: boolean } | null, isNew = false) => {
  if (isNew) fresh.id = id
  if (e?.metaKey || e?.ctrlKey || e?.button === 1 || mode === 'full') return openPage(id, e as any)
  setQuery({ peek: id, m: mode === 'center' ? 'center' : undefined }, !!(parse() as any).peek)
}
