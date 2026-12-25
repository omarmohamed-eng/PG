// What a conversation with the assistant looks like to the person.
import type { Icon } from './types.ts'
import type { AgentCause } from './agents.ts'

export interface AiRef { id: string; title: string; icon?: Icon; kind?: 'page' | 'db'; row?: boolean }
export interface AiSrc { url: string; title: string }
/** prep: still writing what the step needs. ask: waiting for the person's yes. no: the person said no, or the run was stopped before it. */
export type AiState = 'prep' | 'run' | 'ok' | 'bad' | 'ask' | 'no'
export interface AiStep {
  k: 'step'; id: string; op: string; st: AiState
  /** The pages it is about, the first few, and how many there are in all. */
  on?: AiRef[]; n?: number
  /** Where something new was put. */
  to?: AiRef | null
  /** Words searched for, or the text of a comment. */
  q?: string
  /** Which parts change: title, icon, cover, text, values, or the names of columns. */
  what?: string[]
  /** Why the app asks first. */
  why?: string
  /** What went wrong, as the assistant was told. */
  err?: string
  /** Letters written so far, while it is still writing. */
  len?: number
  undo?: boolean; undone?: number
}
export type AiPart =
  | { k: 'text'; s: string; src?: AiSrc[] }
  | { k: 'say'; s: string }
  | AiStep
  | { k: 'web'; id: string; q: string; st: 'run' | 'ok' | 'bad'; src?: AiSrc[] }
  | { k: 'file'; url: string; name: string; mime: string; size: number }
  | { k: 'sel'; s: string }
  | { k: 'about'; on: AiRef[] }
  | { k: 'end'; code: string }
  /** What started an agent that works by itself. */
  | { k: 'cause'; c: AgentCause }
export interface AiTurn { id: string; role: 'user' | 'assistant'; parts: AiPart[]; ct: number; live?: boolean }
export interface AiChat { id: string; title: string; page: string | null; ct: number; et: number; /** Tokens the last question read. */ size: number; model: string; live?: boolean; ask?: boolean; /** The agent this conversation is with, and what started it if nobody did. */ agent?: string; cause?: AgentCause }

/** How much there is in an answer, to tell whether all of it has arrived. */
export const bulk = (parts: AiPart[]) => parts.reduce((n, p) => n + 1 + ('s' in p ? p.s.length : 0), 0)
/** Numbered marks inside an answer that lead to its web sources: ⟦2⟧. */
export const MARK = /⟦(\d+)⟧/g
