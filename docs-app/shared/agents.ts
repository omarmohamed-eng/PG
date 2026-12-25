// An agent is an assistant with a job of its own. It works by itself, only in the places it was given,
// when the clock, a change or a person starts it, and everything it did is written down.
import type { Icon, Level, Trigger } from './types.ts'
import type { AiRef } from './ai.ts'

/** Agents stand where people stand, under an id that no account can have. */
export const BOT = 'bot:'
export const isBot = (id?: string | null): id is string => !!id && id.startsWith(BOT)

/** What an agent may do in a place. It never shares pages, so it never has everything. */
export const REACHES = ['view', 'comment', 'content', 'edit'] as const
export type Reach = (typeof REACHES)[number]
export interface AgentPlace { k: 'page' | 'space'; id: string; level: Reach }

type Every = Extract<Trigger, { k: 'every' }>
export type AgentWhen =
  | (Every & { next?: number | null })
  /** Rows added to a database, or changed in a way that matters. */
  | { k: 'rows'; db: string; any?: 'any' | 'all'; on: Exclude<Trigger, Every>[] }
  /** Comments on a page or on anything inside it. */
  | { k: 'talk'; page: string }

/** Steps others would notice, or that lose something. An agent working alone may take only the ones it was allowed. */
export const MAYS = ['tell', 'comment', 'many', 'trash', 'values', 'columns', 'move'] as const
export type May = (typeof MAYS)[number]
/** Up to this many rows are changed in one step without a word. */
export const MANY_ROWS = 25

export interface AgentConf {
  /** One line for the people who may call it. */
  about: string
  /** What it is told to do, in its owner's words. */
  job: string
  places: AgentPlace[]; when: AgentWhen[]; may: May[]
  open: 'me' | 'team'
  web: boolean; deep: boolean; model: string
  /** Dollars a month. */
  cap: number
  /** Which reports go to its owner's inbox: all of them, or only when something went wrong. */
  tell: 'all' | 'bad'
}
export const FRESH: AgentConf = { about: '', job: '', places: [], when: [], may: [], open: 'me', web: false, deep: false, model: '', cap: 10, tell: 'all' }

/** What everybody in the workspace knows about an agent. */
export interface AgentCard { id: string; name: string; icon: Icon; about: string; by: string; on: boolean; open: 'me' | 'team'; /** Whether this person may give it work. */ call: boolean; gone?: boolean }
/** What its owner and administrators see. */
export interface Agent extends AgentCard, Omit<AgentConf, 'about' | 'open' | 'places'> {
  ws: string; mine: boolean
  places: (AgentPlace & { title: string; icon?: Icon; kind?: 'page' | 'db'; /** What its owner may do there, which is the most the agent can do. */ most: Level })[]
  ct: number; et: number; last: number | null; next: number | null; spent: number; busy: boolean
  /** Searching the web is allowed in this workspace. */
  net: boolean
  /** Why it does not work at the moment, or what went wrong the last time. */
  stop: string | null; err: string | null
}

/** Why an agent started. */
export interface AgentCause {
  k: 'every' | 'rows' | 'talk' | 'mention' | 'reply' | 'assign' | 'hand' | 'auto' | 'chat'
  /** Who asked, when somebody did. */
  by?: string | null
  /** The page it is about, or the database whose rows changed. */
  on?: AiRef | null
  n?: number
  /** Words that came with it: a comment, or a note from whoever started it. */
  s?: string
  thread?: string; block?: string
}
export interface AgentRun {
  id: string; cause: AgentCause; ct: number; et: number; live?: boolean
  /** "ok", or the code of what went wrong. */
  end: string | null
  text: string; on: AiRef[]; n: number; quiet?: boolean; usd: number
  /** The conversation can be opened: it is this person's own, or nobody's. */
  mine: boolean
}
/** Settings made from a description in everyday words, to be looked over before the agent is switched on. */
export interface AgentDraft extends Pick<AgentConf, 'about' | 'job' | 'places' | 'when' | 'may'> { name: string; icon: Icon; /** What the person has to choose or make first. */ missing: string }
/** An agent that found nothing to do says so with this one word. */
export const NOTHING = /^[\s"'*.]*NOTHING[\s"'*.]*$/
