// Outgoing mail, only when an admin has filled in a mail server.
import nodemailer from 'nodemailer'
import { wss } from './store.ts'

export async function sendMail(ws: string, to: string, subject: string, text: string): Promise<boolean> {
  const s = wss.get(ws)?.settings.smtp
  if (!s?.host || !s.from) return false
  const t = nodemailer.createTransport({ host: s.host, port: s.port || 587, secure: s.port === 465, ...(s.user ? { auth: { user: s.user, pass: s.pass || '' } } : {}), connectionTimeout: 10000 })
  await t.sendMail({ from: s.from, to, subject, text })
  return true
}
