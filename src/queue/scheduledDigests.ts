import type { Job } from 'pg-boss'
import pino from 'pino'
import { boss } from './boss.js'
import { db } from '../db/index.js'
import { getPrimarySocketForOrganization, getPrimarySnapshotForOrganization } from '../whatsapp/connectionManager.js'
import { recipientDisplayName } from '../lib/recipientDisplay.js'
import { WEEKDAY_NUMBERS, cronFromTime } from './autoReports.js'
import { isProduction } from '../config/env.js'
import type { TaskSettings } from '../db/schema.js'

const logger = pino({ level: isProduction ? 'error' : 'warn' })

const QUEUE_DAILY_OVERVIEW = 'daily-overview'
const QUEUE_WEEKLY_REPORT = 'weekly-report'
const QUEUE_REVIEW_DIGEST = 'review-digest'

export async function initDigestQueues(): Promise<void> {
  await boss.createQueue(QUEUE_DAILY_OVERVIEW, { retryLimit: 1 })
  await boss.createQueue(QUEUE_WEEKLY_REPORT, { retryLimit: 1 })
  await boss.createQueue(QUEUE_REVIEW_DIGEST, { retryLimit: 1 })
}

// Idempotency guard shared by all three digest sends: a WhatsApp reconnect
// re-applies every organization's schedule (see applyDigestSchedule's
// callers), which can spawn a second, independent self-perpetuating chain
// alongside one that's already pending — this makes the actual *send* safe
// to attempt more than once, by refusing to send the same digest twice on
// the same calendar day, regardless of how many chains exist upstream.
function alreadySentToday(lastSentAt: Date | null): boolean {
  if (!lastSentAt) return false
  const now = new Date()
  return lastSentAt.getFullYear() === now.getFullYear() && lastSentAt.getMonth() === now.getMonth() && lastSentAt.getDate() === now.getDate()
}

function nextDailyAt(hour: number, minute: number, from: Date): Date {
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate(), hour, minute, 0, 0)
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1)
  return next
}

function nextWeeklyAt(dayNum: number, hour: number, minute: number, from: Date): Date {
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate(), hour, minute, 0, 0)
  const diff = (dayNum - from.getDay() + 7) % 7
  next.setDate(next.getDate() + diff)
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 7)
  return next
}

interface DigestJobData {
  organizationId: number
}

async function enqueueDigest(queueName: string, organizationId: number, startAfter: Date): Promise<void> {
  await boss.send(queueName, { organizationId }, { singletonKey: `${queueName}-${organizationId}`, startAfter })
}

// Schedules (or reschedules) the next occurrence of one organization's three
// digest chains, self-rescheduling like task reminders/auto-reports rather
// than a single shared pg-boss cron — every organization has its own
// independent enabled flag/time-of-day. Call this once per organization at
// boot (see queue/lifecycle.ts) and again whenever that organization saves
// new task settings.
export async function applyDigestSchedule(organizationId: number, settings: TaskSettings): Promise<void> {
  if (settings.daily_overview_enabled) {
    const { hour, minute } = cronFromTime(settings.daily_overview_time)
    await enqueueDigest(QUEUE_DAILY_OVERVIEW, organizationId, nextDailyAt(hour, minute, new Date()))
  }
  if (settings.weekly_report_enabled) {
    const { hour, minute } = cronFromTime(settings.weekly_report_time)
    const dayNum = WEEKDAY_NUMBERS[settings.weekly_report_day] ?? 1
    await enqueueDigest(QUEUE_WEEKLY_REPORT, organizationId, nextWeeklyAt(dayNum, hour, minute, new Date()))
  }
  if (settings.review_digest_enabled) {
    const { hour, minute } = cronFromTime(settings.review_digest_time)
    await enqueueDigest(QUEUE_REVIEW_DIGEST, organizationId, nextDailyAt(hour, minute, new Date()))
  }
}

// Long lists are capped so one person with a huge backlog can't produce an
// unreadably long message — the rest are summarized as "…and N more".
const MAX_PENDING_NAMES_LISTED = 25

export interface PendingTaskSummary {
  name: string
  // A standing ("rec") task — see taskParser.ts/lib/taskCompletion.ts. It
  // never leaves this pending list on its own, so it's labeled here — the
  // whole reason for the label is so the recipient knows that's expected,
  // not something they forgot to close out.
  neverCompletes: boolean
}

// How often a person's pending-task overview goes out depends on how many
// tasks they still have pending — the job itself still fires every day at
// daily_overview_time, and each recipient is checked against this rule:
//   fewer than 5 pending  → once a week (Sunday)
//   5 to 20 pending       → twice a week (Wednesday and Sunday)
//   more than 20 pending  → every alternate day
// Only "pending" tasks count — tasks waiting for review are left out, since
// the employee has already done their part on those.
const SUNDAY = 0
const WEDNESDAY = 3
const SATURDAY = 6

export function isPendingOverviewDue(pendingCount: number, date: Date): boolean {
  if (pendingCount <= 0) return false
  const day = date.getDay()
  if (pendingCount < 5) return day === SUNDAY
  if (pendingCount <= 20) return day === SUNDAY || day === WEDNESDAY
  // Alternate days: a calendar-day counter's parity, so it keeps alternating
  // across week and month boundaries instead of resetting every week.
  const dayIndex = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
  return dayIndex % 2 === 0
}

// The pending tasks are listed by name (not just counted) so the recipient
// can see exactly which tasks are still open. Completed and in-review tasks
// are not part of this message — completed ones go out once a week in the
// Saturday summary instead (buildWeeklyCompletedText).
export function buildPendingOverviewText(pendingTasks: PendingTaskSummary[]): string {
  const lines = [`📋 *Your pending tasks* (${pendingTasks.length})`]

  pendingTasks.slice(0, MAX_PENDING_NAMES_LISTED).forEach((task, i) => {
    lines.push(`   ${i + 1}. ${task.name}${task.neverCompletes ? ' (recurring)' : ''}`)
  })
  if (pendingTasks.length > MAX_PENDING_NAMES_LISTED) {
    lines.push(`   …and ${pendingTasks.length - MAX_PENDING_NAMES_LISTED} more`)
  }

  return lines.join('\n')
}

export function buildWeeklyCompletedText(completedNames: string[]): string {
  const lines = [`✅ *Tasks you completed this week* (${completedNames.length})`]
  completedNames.slice(0, MAX_PENDING_NAMES_LISTED).forEach((name, i) => lines.push(`   ${i + 1}. ${name}`))
  if (completedNames.length > MAX_PENDING_NAMES_LISTED) {
    lines.push(`   …and ${completedNames.length - MAX_PENDING_NAMES_LISTED} more`)
  }
  lines.push('', 'Great work 👏')
  return lines.join('\n')
}

async function sendDailyOverview(organizationId: number): Promise<void> {
  const settings = await db.selectFrom('task_settings').selectAll().where('organization_id', '=', organizationId).executeTakeFirst()
  if (!settings || !settings.daily_overview_enabled) return

  const { hour, minute } = cronFromTime(settings.daily_overview_time)

  if (alreadySentToday(settings.daily_overview_last_sent_at)) {
    logger.warn({ organizationId }, 'daily overview already sent today — skipping duplicate, just rescheduling tomorrow')
    await enqueueDigest(QUEUE_DAILY_OVERVIEW, organizationId, nextDailyAt(hour, minute, new Date()))
    return
  }

  const sock = getPrimarySocketForOrganization(organizationId)
  if (!sock) {
    logger.warn({ organizationId }, 'skipped daily overview — WhatsApp not connected, retrying shortly')
    await enqueueDigest(QUEUE_DAILY_OVERVIEW, organizationId, new Date(Date.now() + 5 * 60_000))
    return
  }

  const today = new Date()

  // 1) Pending-task overview — only for people who still have pending work,
  //    and only on the days their pending count calls for.
  const pendingRows = await db
    .selectFrom('tasks')
    .select(['recipient_jid', 'name', 'never_completes'])
    .where('status', '=', 'pending')
    .where('organization_id', '=', organizationId)
    .orderBy('created_at', 'asc')
    .execute()

  const pendingByRecipient = new Map<string, PendingTaskSummary[]>()
  for (const row of pendingRows) {
    const arr = pendingByRecipient.get(row.recipient_jid) ?? []
    arr.push({ name: row.name, neverCompletes: row.never_completes })
    pendingByRecipient.set(row.recipient_jid, arr)
  }

  for (const [recipientJid, pendingTasks] of pendingByRecipient) {
    if (!isPendingOverviewDue(pendingTasks.length, today)) continue
    try {
      await sock.sendMessage(recipientJid, { text: buildPendingOverviewText(pendingTasks) })
    } catch (err) {
      logger.warn({ err, organizationId, recipient_jid: recipientJid }, 'failed to send pending overview')
    }
  }

  // 2) Saturday only: one summary of the tasks each person completed this
  //    week (Monday to today). Completed tasks never appear in the overview
  //    above, so this is the only place they're reported back to the person.
  if (today.getDay() === SATURDAY) {
    const completedRows = await db
      .selectFrom('tasks')
      .select(['recipient_jid', 'name'])
      .where('status', '=', 'completed')
      .where('completed_at', '>=', startOfWeek(today))
      .where('organization_id', '=', organizationId)
      .orderBy('completed_at', 'asc')
      .execute()

    const completedByRecipient = new Map<string, string[]>()
    for (const row of completedRows) {
      const arr = completedByRecipient.get(row.recipient_jid) ?? []
      arr.push(row.name)
      completedByRecipient.set(row.recipient_jid, arr)
    }

    for (const [recipientJid, names] of completedByRecipient) {
      try {
        await sock.sendMessage(recipientJid, { text: buildWeeklyCompletedText(names) })
      } catch (err) {
        logger.warn({ err, organizationId, recipient_jid: recipientJid }, 'failed to send weekly completed summary')
      }
    }
  }

  await db.updateTable('task_settings').set({ daily_overview_last_sent_at: new Date() }).where('organization_id', '=', organizationId).execute()

  await enqueueDigest(QUEUE_DAILY_OVERVIEW, organizationId, nextDailyAt(hour, minute, new Date()))
}

function startOfWeek(date: Date): Date {
  const day = date.getDay() // 0 = Sunday .. 6 = Saturday
  const diffToMonday = (day + 6) % 7
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - diffToMonday)
}

async function sendWeeklyReport(organizationId: number): Promise<void> {
  const settings = await db.selectFrom('task_settings').selectAll().where('organization_id', '=', organizationId).executeTakeFirst()
  if (!settings || !settings.weekly_report_enabled) return

  const dayNum = WEEKDAY_NUMBERS[settings.weekly_report_day] ?? 1
  const { hour, minute } = cronFromTime(settings.weekly_report_time)

  if (alreadySentToday(settings.weekly_report_last_sent_at)) {
    logger.warn({ organizationId }, 'weekly report already sent today — skipping duplicate, just rescheduling next week')
    await enqueueDigest(QUEUE_WEEKLY_REPORT, organizationId, nextWeeklyAt(dayNum, hour, minute, new Date()))
    return
  }

  const sock = getPrimarySocketForOrganization(organizationId)
  if (!sock) {
    logger.warn({ organizationId }, 'skipped weekly report — WhatsApp not connected, retrying shortly')
    await enqueueDigest(QUEUE_WEEKLY_REPORT, organizationId, new Date(Date.now() + 5 * 60_000))
    return
  }

  const thisWeekStart = startOfWeek(new Date())
  const lastWeekStart = new Date(thisWeekStart)
  lastWeekStart.setDate(lastWeekStart.getDate() - 7)

  const rows = await db
    .selectFrom('tasks')
    .select(['recipient_jid', 'status'])
    .where('created_at', '>=', lastWeekStart)
    .where('created_at', '<', thisWeekStart)
    .where('status', 'in', ['pending', 'needs_review', 'completed'])
    .where('organization_id', '=', organizationId)
    .execute()

  const byRecipient = new Map<string, typeof rows>()
  for (const row of rows) {
    const arr = byRecipient.get(row.recipient_jid) ?? []
    arr.push(row)
    byRecipient.set(row.recipient_jid, arr)
  }

  for (const [recipientJid, taskRows] of byRecipient) {
    try {
      const completed = taskRows.filter((r) => r.status === 'completed').length
      const pending = taskRows.filter((r) => r.status === 'pending').length
      const needsReview = taskRows.filter((r) => r.status === 'needs_review').length

      const text = `🗓️ *Your weekly task report*\n✅ Completed: ${completed}\n🕓 Pending: ${pending}\n🔎 In review: ${needsReview}`
      await sock.sendMessage(recipientJid, { text })
    } catch (err) {
      logger.warn({ err, organizationId, recipientJid }, 'failed to send weekly report')
    }
  }

  await db.updateTable('task_settings').set({ weekly_report_last_sent_at: new Date() }).where('organization_id', '=', organizationId).execute()

  await enqueueDigest(QUEUE_WEEKLY_REPORT, organizationId, nextWeeklyAt(dayNum, hour, minute, new Date()))
}

async function sendReviewDigest(organizationId: number): Promise<void> {
  const settings = await db.selectFrom('task_settings').selectAll().where('organization_id', '=', organizationId).executeTakeFirst()
  if (!settings || !settings.review_digest_enabled) return

  const { hour, minute } = cronFromTime(settings.review_digest_time)

  if (alreadySentToday(settings.review_digest_last_sent_at)) {
    logger.warn({ organizationId }, 'review digest already sent today — skipping duplicate, just rescheduling tomorrow')
    await enqueueDigest(QUEUE_REVIEW_DIGEST, organizationId, nextDailyAt(hour, minute, new Date()))
    return
  }

  const sock = getPrimarySocketForOrganization(organizationId)
  const snapshot = getPrimarySnapshotForOrganization(organizationId)
  if (!sock || !snapshot?.waJid) {
    logger.warn({ organizationId }, 'skipped review digest — WhatsApp not connected, retrying shortly')
    await enqueueDigest(QUEUE_REVIEW_DIGEST, organizationId, new Date(Date.now() + 5 * 60_000))
    return
  }

  const rows = await db
    .selectFrom('tasks')
    .leftJoin('contacts', 'contacts.id', 'tasks.contact_id')
    .leftJoin('groups', 'groups.wa_jid', 'tasks.recipient_jid')
    .select([
      'tasks.id',
      'tasks.name',
      'tasks.recipient_jid',
      'contacts.display_name as contactName',
      'groups.subject as groupSubject'
    ])
    .where('tasks.status', '=', 'needs_review')
    .where('tasks.organization_id', '=', organizationId)
    .orderBy('tasks.updated_at', 'asc')
    .execute()

  if (rows.length > 0) {
    const lines = rows.map((t) => `#${t.id} *${t.name}* — ${recipientDisplayName(t.recipient_jid, t.contactName, t.groupSubject)}`)
    const text = `🔎 *Today's tasks awaiting review* (${rows.length})\n\n${lines.join('\n')}\n\nUse /complete <id> once you've reviewed one.`

    try {
      await sock.sendMessage(snapshot.waJid, { text })
    } catch (err) {
      logger.warn({ err, organizationId }, 'failed to send review digest')
    }
  }

  await db.updateTable('task_settings').set({ review_digest_last_sent_at: new Date() }).where('organization_id', '=', organizationId).execute()

  await enqueueDigest(QUEUE_REVIEW_DIGEST, organizationId, nextDailyAt(hour, minute, new Date()))
}

export async function startDigestWorkers(): Promise<void> {
  await boss.work<DigestJobData>(QUEUE_DAILY_OVERVIEW, { batchSize: 1 }, async (jobs: Job<DigestJobData>[]) => {
    for (const job of jobs) await sendDailyOverview(job.data.organizationId)
  })
  await boss.work<DigestJobData>(QUEUE_WEEKLY_REPORT, { batchSize: 1 }, async (jobs: Job<DigestJobData>[]) => {
    for (const job of jobs) await sendWeeklyReport(job.data.organizationId)
  })
  await boss.work<DigestJobData>(QUEUE_REVIEW_DIGEST, { batchSize: 1 }, async (jobs: Job<DigestJobData>[]) => {
    for (const job of jobs) await sendReviewDigest(job.data.organizationId)
  })
}
