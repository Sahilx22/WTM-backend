import type { WASocket, WAMessage } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { loadSubscription } from '../lib/subscription.js'
import { formatEmailDate } from '../emails/templates.js'

// While an organization's trial/plan has ended, its WhatsApp automation is
// paused (see connectionManager's messages.upsert). Rather than silently
// ignoring the admin, tell them why — privately, in their own chat, at most
// once every few hours. Employees' messages never trigger this.

const NOTICE_INTERVAL_MS = 6 * 60 * 60 * 1000
const lastNoticeAt = new Map<number, number>()

const AUTOMATION_TRIGGER_RE = /^(#task\b|#sced\b|\/\w|@ai\b)|#sced(\s+1IN\d+D)?(\s+till\s+\S+)?\s*$/i

export async function notifyAutomationPaused(sock: WASocket, m: WAMessage, organizationId: number, ownJid: string | null): Promise<void> {
  if (!ownJid || !m.key.fromMe) return
  const text = (m.message?.conversation ?? m.message?.extendedTextMessage?.text ?? '').trim()
  if (!AUTOMATION_TRIGGER_RE.test(text)) return

  const last = lastNoticeAt.get(organizationId) ?? 0
  if (Date.now() - last < NOTICE_INTERVAL_MS) return
  lastNoticeAt.set(organizationId, Date.now())

  const subscription = await loadSubscription(organizationId)
  const what = subscription?.isTrial ? 'free trial' : 'plan'
  const ended = subscription?.endsAt ? ` ended on ${formatEmailDate(subscription.endsAt)}` : ' has ended'
  await sock.sendMessage(ownJid, {
    text:
      `⚠️ *TaskChat is paused* — your ${what}${ended}.\n\n` +
      `New tasks, reminders, commands and @ai won't run until a plan is active. Nothing has been deleted, and everything resumes as soon as you upgrade.\n\n` +
      `To continue, email ${env.SUPPORT_EMAIL} or WhatsApp ${env.SUPPORT_WHATSAPP}.`
  })
}
