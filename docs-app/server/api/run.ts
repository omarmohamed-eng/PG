// Runs one operation for a program and turns what went wrong into a sentence it can act on.
import { Deny } from '../access.ts'
import { check, type Op } from './tools.ts'
import { pace } from './keys.ts'
import { Say, type Api } from './shape.ts'

/** Refusals that come from inside the app, in words for a program. */
const WORDS: Record<string, string> = {
  not_found: 'There is no such page here, or this account cannot see it.', no_access: 'This account is not allowed to do that here.', need_edit: 'This account may change the content here but not its structure.', need_full: 'Only somebody with full access can do that.', need_member: 'Guests cannot do that.',
  locked: 'This page or database is locked.', fixed_column: 'This account may not change that column.', synced_rows: 'The rows of this database come from another program, so they are added, moved and removed there.', bad_value: 'One of the values is not allowed here.', too_long: 'That is too long.', too_many: 'That is too much for one call. Send it in parts.', slow_down: 'Too many calls. Wait a minute and go on.',
  inside_itself: 'A page cannot be moved inside itself.', other_ws: 'That place is in another workspace.', in_trash: 'That place is in the trash.', last_view: 'A database needs at least one view.', same_name: 'There is already a column with that name.', circle: 'The formula refers to itself.', need_db: 'A relation needs an existing database.', use_row_create: 'Use add_rows for a row of a database.', empty: 'There is nothing to save.', too_big: 'The file is too big.',
}
export function explain(e: any): { code: string; text: string; status: number } {
  if (e instanceof Say) return { code: e.code, text: e.text, status: e.status }
  if (e instanceof Deny) return { code: e.code, text: WORDS[e.code] || e.code.replace(/_/g, ' '), status: e.status }
  console.error('api', e)
  return { code: 'server', text: 'Something went wrong on the server. Try again.', status: 500 }
}
export async function runOp(op: Op, c: Api, a: any): Promise<any> {
  pace(c)
  if (op.write && c.scope !== 'write') throw new Say('read_only', 'This connection can only read. Ask the person to connect again and allow changes.', 403)
  check(op.input, a ?? {})
  return op.run(c, a ?? {})
}
