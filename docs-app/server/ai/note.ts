// A message from an agent to the inbox of people in the workspace. Only agents have this tool.
import { can, levelFor } from '../access.ts'
import { users } from '../store.ts'
import { limit } from '../rpc.ts'
import { notify } from '../notify.ts'
import { find, personIn, say, titleOf } from '../api/shape.ts'
import { List, O, S, type Op } from '../api/tools.ts'

export const NOTE: Op = {
  name: 'send_note', title: 'Write to someone', write: true,
  desc: 'Put a short message in the inbox of one or more people here, with a link to the page it is about. Use it to remind somebody or to tell them something they should act on. Your last message reaches your owner by itself, so it does not need this.',
  input: O({ to: List(S('Full name or email'), 'Who gets it', 50), text: S('The message, one to three sentences, in the language these people use'), page: S('Id or link of the page it is about') }, ['to', 'text']),
  run: (c, a) => {
    const text = a.text.replace(/\s+/g, ' ').trim().slice(0, 1000)
    if (!text || !a.to.length) return say('empty', 'Say who gets the message, and what it says.')
    const p = a.page ? find(c, a.page) : null, to: string[] = [...new Set<string>(a.to.map((x: any) => personIn(c, x)))].filter((u) => users.has(u))
    limit('note:' + c.uid, 300, 864e5)
    const blind = p ? to.filter((u) => !can(levelFor(u, p.id, { link: true }), 'view')) : []
    for (const u of to) notify(u, { kind: 'agent', ws: c.ws, page: p && !blind.includes(u) ? p.id : null, by: c.uid, data: { text } })
    return { sent_to: to.map((u) => users.get(u)!.name), ...(blind.length ? { note: `${blind.map((u) => users.get(u)!.name).join(', ')} cannot open "${titleOf(p!)}", so the message came without a link.` } : {}) }
  },
}
