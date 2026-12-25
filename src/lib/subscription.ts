import { sql } from 'kysely'
import { db } from '../db/index.js'
import { logger } from './logger.js'

// Subscription state for an organization (migration 050).
//
//   no plan + no end date ............ "active"  — legacy / manually managed
//   now < subscription_ends_at ........ "trialing" (trial plan) or "active"
//   within GRACE_DAYS after the end ... "grace"   — portal read-only, WhatsApp
//                                                   automation paused
//   after that ........................ "locked"  — sign-in blocked
//
// Nothing is ever deleted on expiry: setting a new plan/end date in Super
// Admin restores everything, including paused reminders (their jobs just keep
// deferring while the organization isn't operational — see
// isOrganizationOperational below).

export const GRACE_DAYS = 3

export type SubscriptionState = 'active' | 'trialing' | 'grace' | 'locked'

export interface OrganizationSubscription {
  organizationId: number
  planId: string | null
  planName: string
  isTrial: boolean
  state: SubscriptionState
  endsAt: Date | null
  graceEndsAt: Date | null
  daysLeft: number | null
  maxUsers: number | null
  maxDelegates: number | null
  maxSessions: number
}

export class PlanLimitError extends Error {}

const DAY_MS = 86_400_000

export function computeState(endsAt: Date | null, isTrial: boolean, now = new Date()): SubscriptionState {
  if (!endsAt) return 'active'
  if (now < endsAt) return isTrial ? 'trialing' : 'active'
  if (now.getTime() < endsAt.getTime() + GRACE_DAYS * DAY_MS) return 'grace'
  return 'locked'
}

export async function loadSubscription(organizationId: number): Promise<OrganizationSubscription | null> {
  const row = await db
    .selectFrom('organizations')
    .leftJoin('plans', 'plans.id', 'organizations.plan_id')
    .select([
      'organizations.id',
      'organizations.plan_id',
      'organizations.subscription_ends_at',
      'organizations.max_users',
      'organizations.max_delegates',
      'organizations.max_sessions',
      'plans.name as planName',
      'plans.is_trial as planIsTrial'
    ])
    .where('organizations.id', '=', organizationId)
    .executeTakeFirst()
  if (!row) return null

  const endsAt = row.subscription_ends_at ? new Date(row.subscription_ends_at) : null
  const isTrial = row.planIsTrial === true
  const state = computeState(endsAt, isTrial)
  const subscription: OrganizationSubscription = {
    organizationId: row.id,
    planId: row.plan_id,
    planName: row.planName ?? 'Custom',
    isTrial,
    state,
    endsAt,
    graceEndsAt: endsAt ? new Date(endsAt.getTime() + GRACE_DAYS * DAY_MS) : null,
    daysLeft: endsAt ? Math.max(0, Math.ceil((endsAt.getTime() - Date.now()) / DAY_MS)) : null,
    maxUsers: row.max_users,
    maxDelegates: row.max_delegates,
    maxSessions: row.max_sessions
  }
  stateCache.set(organizationId, { state, endsAt, isTrial, loadedAt: Date.now() })
  return subscription
}

// ---------------------------------------------------------------------------
// Synchronous "may this organization's automation run right now?" check, for
// hot paths that can't await (the WhatsApp socket getters every queue worker
// goes through, and the inbound message pipeline). Backed by a cache that's
// refreshed in the background; an organization that isn't cached yet is
// assumed operational, so a cold start never blocks a paying customer.
// ---------------------------------------------------------------------------

interface CachedState {
  state: SubscriptionState
  endsAt: Date | null
  isTrial: boolean
  loadedAt: number
}

const stateCache = new Map<number, CachedState>()
const REFRESH_INTERVAL_MS = 60_000
let refreshTimer: NodeJS.Timeout | null = null

async function refreshAllStates(): Promise<void> {
  try {
    const rows = await db
      .selectFrom('organizations')
      .leftJoin('plans', 'plans.id', 'organizations.plan_id')
      .select(['organizations.id', 'organizations.subscription_ends_at', 'plans.is_trial as planIsTrial'])
      .execute()
    const now = Date.now()
    for (const row of rows) {
      const endsAt = row.subscription_ends_at ? new Date(row.subscription_ends_at) : null
      const isTrial = row.planIsTrial === true
      stateCache.set(row.id, { state: computeState(endsAt, isTrial), endsAt, isTrial, loadedAt: now })
    }
  } catch (err) {
    // Keep the last known states — a DB blip must not pause every customer.
    logger.warn({ err }, 'failed to refresh organization subscription states')
  }
}

function ensureRefresher(): void {
  if (refreshTimer) return
  void refreshAllStates()
  refreshTimer = setInterval(() => void refreshAllStates(), REFRESH_INTERVAL_MS)
  refreshTimer.unref()
}

export function isOrganizationOperational(organizationId: number): boolean {
  ensureRefresher()
  const cached = stateCache.get(organizationId)
  if (!cached) return true
  // Recompute from the cached end date so a trial ends on time even between
  // refreshes.
  const state = computeState(cached.endsAt, cached.isTrial)
  return state === 'active' || state === 'trialing'
}

const REQUEST_CACHE_MS = 30_000

/** Current state for an API request — at most one DB read per organization every 30 s. */
export async function getOrganizationState(organizationId: number): Promise<SubscriptionState> {
  const cached = stateCache.get(organizationId)
  if (cached && Date.now() - cached.loadedAt < REQUEST_CACHE_MS) return computeState(cached.endsAt, cached.isTrial)
  return (await loadSubscription(organizationId))?.state ?? 'active'
}

/** Call after changing an organization's plan/end date so the change applies immediately. */
export async function invalidateSubscription(organizationId: number): Promise<void> {
  await loadSubscription(organizationId)
}

// ---------------------------------------------------------------------------
// Plan limits
// ---------------------------------------------------------------------------

// A "user" for plan purposes is a distinct person (or group) that tasks are
// assigned to and who is currently active: has an open task, or was given one
// in the last 30 days — so people who left don't count against the plan
// forever. Identity prefers the saved contact (which covers both the
// phone-number and LID forms of the same person), else the raw jid.
const ACTIVE_USER_WINDOW_DAYS = 30

const assigneeIdentitySql = sql<string>`coalesce('c:' || tasks.contact_id::text, 'j:' || coalesce(tasks.assigned_jid, tasks.recipient_jid))`

export function taskAssigneeIdentity(contactId: number | null, assignedJid: string | null, recipientJid: string): string {
  return contactId !== null ? `c:${contactId}` : `j:${assignedJid ?? recipientJid}`
}

export async function countActiveUsers(organizationId: number): Promise<number> {
  const row = await db
    .selectFrom('tasks')
    .select(sql<string>`count(distinct ${assigneeIdentitySql})`.as('count'))
    .where('organization_id', '=', organizationId)
    .where((eb) => eb.or([eb('status', '!=', 'completed'), eb('created_at', '>=', sql<Date>`now() - make_interval(days => ${ACTIVE_USER_WINDOW_DAYS})`)]))
    .executeTakeFirst()
  return Number(row?.count ?? 0)
}

export async function assertCanAssignTask(organizationId: number | null, identity: string): Promise<void> {
  if (organizationId === null) return
  const subscription = await loadSubscription(organizationId)
  if (!subscription || subscription.maxUsers === null) return

  const existing = await db
    .selectFrom('tasks')
    .select('id')
    .where('organization_id', '=', organizationId)
    .where(sql<boolean>`${assigneeIdentitySql} = ${identity}`)
    .where((eb) => eb.or([eb('status', '!=', 'completed'), eb('created_at', '>=', sql<Date>`now() - make_interval(days => ${ACTIVE_USER_WINDOW_DAYS})`)]))
    .limit(1)
    .executeTakeFirst()
  if (existing) return

  const activeUsers = await countActiveUsers(organizationId)
  if (activeUsers >= subscription.maxUsers) {
    throw new PlanLimitError(
      `Your ${subscription.planName} plan covers ${subscription.maxUsers} team members, and all of them already have tasks. ` +
        `Upgrade your plan to assign tasks to more people.`
    )
  }
}

export async function countDelegates(organizationId: number): Promise<number> {
  const row = await db
    .selectFrom('users')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('organization_id', '=', organizationId)
    .where('role', '=', 'restricted')
    .where('is_active', '=', true)
    .executeTakeFirst()
  return Number(row?.count ?? 0)
}

export async function assertCanAddDelegate(organizationId: number): Promise<void> {
  const subscription = await loadSubscription(organizationId)
  if (!subscription || subscription.maxDelegates === null) return
  if ((await countDelegates(organizationId)) >= subscription.maxDelegates) {
    throw new PlanLimitError(
      `Your ${subscription.planName} plan includes ${subscription.maxDelegates} delegate login${subscription.maxDelegates === 1 ? '' : 's'}. ` +
        `Upgrade your plan to add more.`
    )
  }
}
