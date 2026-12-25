import { Router } from 'express'
import { z } from 'zod'
import { db } from '../../db/index.js'
import { requireSuperAdmin } from '../../auth/middleware.js'
import { recordAuditLog } from '../../lib/auditLog.js'

// Super admin's view of marketing-site leads (contact form + trial signups).
// Per-route requireSuperAdmin, matching organizationsRouter's convention —
// this router is mounted at the API root alongside every other module.
export const leadsRouter = Router()

const LEAD_STATUSES = ['new', 'contacted', 'converted', 'closed'] as const

const listQuerySchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  source: z.enum(['contact_form', 'trial_signup']).optional(),
  q: z.string().trim().max(100).optional()
})

leadsRouter.get('/leads', requireSuperAdmin, async (req, res) => {
  const parsed = listQuerySchema.safeParse(req.query)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid filters.' })
    return
  }
  const { status, source, q } = parsed.data

  let query = db
    .selectFrom('leads')
    .leftJoin('organizations', 'organizations.id', 'leads.organization_id')
    .selectAll('leads')
    .select(['organizations.name as organization_name'])
    .orderBy('leads.created_at', 'desc')
    .limit(300)
  if (status) query = query.where('leads.status', '=', status)
  if (source) query = query.where('leads.source', '=', source)
  if (q) {
    const like = `%${q}%`
    query = query.where((eb) =>
      eb.or([eb('leads.name', 'ilike', like), eb('leads.business', 'ilike', like), eb('leads.email', 'ilike', like), eb('leads.phone', 'ilike', like)])
    )
  }

  const [leads, counts] = await Promise.all([
    query.execute(),
    db.selectFrom('leads').select(['status', (eb) => eb.fn.countAll<string>().as('count')]).groupBy('status').execute()
  ])
  res.json({ leads, counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.count)])) })
})

const updateSchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  notes: z.string().max(5000).nullable().optional()
})

leadsRouter.put('/leads/:id', requireSuperAdmin, async (req, res) => {
  const id = Number(req.params.id)
  const parsed = updateSchema.safeParse(req.body)
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Nothing to update.' })
    return
  }

  const lead = await db
    .updateTable('leads')
    .set({ ...parsed.data, updated_at: new Date() })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst()
  if (!lead) {
    res.status(404).json({ error: 'Lead not found.' })
    return
  }

  await recordAuditLog({ userId: req.user?.id ?? null, action: 'lead_updated', entityType: 'lead', entityId: id, metadata: parsed.data, ipAddress: req.ip })
  res.json({ lead })
})
