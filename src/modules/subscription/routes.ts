import { Router } from 'express'
import { db } from '../../db/index.js'
import { env } from '../../config/env.js'
import { countActiveUsers, countDelegates, loadSubscription } from '../../lib/subscription.js'

export const subscriptionRouter = Router()

// The signed-in organization's plan, trial/expiry state, limits and current
// usage — drives the portal's trial banner and "plan ended" screen. Always
// reachable, even when the subscription has ended (see requireAuth).
subscriptionRouter.get('/subscription', async (req, res) => {
  const organizationId = req.user?.organizationId
  if (!organizationId) {
    res.json({ subscription: null })
    return
  }

  const subscription = await loadSubscription(organizationId)
  if (!subscription) {
    res.json({ subscription: null })
    return
  }

  const [users, delegates, sessions] = await Promise.all([
    countActiveUsers(organizationId),
    countDelegates(organizationId),
    db
      .selectFrom('whatsapp_sessions')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('organization_id', '=', organizationId)
      .executeTakeFirst()
      .then((r) => Number(r?.count ?? 0))
  ])

  res.json({
    subscription: {
      planId: subscription.planId,
      planName: subscription.planName,
      isTrial: subscription.isTrial,
      state: subscription.state,
      endsAt: subscription.endsAt,
      graceEndsAt: subscription.graceEndsAt,
      daysLeft: subscription.daysLeft,
      limits: { users: subscription.maxUsers, delegates: subscription.maxDelegates, sessions: subscription.maxSessions },
      usage: { users, delegates, sessions },
      support: { email: env.SUPPORT_EMAIL, whatsapp: env.SUPPORT_WHATSAPP }
    }
  })
})
