import { randomInt } from 'node:crypto'
import { Router } from 'express'
import { sql } from 'kysely'
import { z } from 'zod'
import { db } from '../../db/index.js'
import { env } from '../../config/env.js'
import { hashPassword } from '../../auth/passwords.js'
import { recordAuditLog } from '../../lib/auditLog.js'
import { logger } from '../../lib/logger.js'
import { sendMail } from '../../lib/mailer.js'
import { invalidateSubscription } from '../../lib/subscription.js'
import { isValidPhoneDigits, normalizePhoneDigits } from '../../lib/phone.js'
import { contactRateLimit, signupRateLimit } from '../../middleware/publicRateLimit.js'
import { commandGuideEmail, contactAckEmail, contactAlertEmail, signupAlertEmail, welcomeEmail } from '../../emails/templates.js'

// Unauthenticated endpoints called by the marketing site (taskchat.in): the
// free-trial signup and the contact form. Both are saved as leads. Mounted in
// app.ts under /api/public with its own CORS policy (PUBLIC_SITE_ORIGINS),
// before the portal's auth middleware.
export const publicRouter = Router()

const TRIAL_PLAN_ID = 'trial'

const signupSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(120),
  business: z.string().trim().min(2, 'Enter your business name.').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
  phone: z.string().trim().min(8, 'Enter your WhatsApp number.').max(32),
  teamSize: z.string().trim().max(20).default(''),
  password: z
    .string()
    .min(8, 'Use at least 8 characters for your password.')
    .max(200)
    .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Use at least one letter and one number in your password.'),
  plan: z.enum(['starter', 'growth', 'business', 'enterprise']).nullable().optional(),
  acceptTerms: z.literal(true, { message: 'Please accept the terms to continue.' }),
  // Honeypot — real people never see this field.
  company_website: z.string().optional()
})

// Indian numbers are typed without the country code most of the time; anything
// else must include its own country code.
function normalizePublicPhone(input: string): string | null {
  let digits = normalizePhoneDigits(input)
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10 && /^[6-9]/.test(digits)) digits = `91${digits}`
  return digits.length >= 11 && isValidPhoneDigits(digits) ? digits : null
}

// Prefer the email itself as the username (users can sign in with either);
// fall back to a short unique handle when it's too long or already taken.
async function pickUsername(email: string): Promise<string> {
  const candidates = [email.length <= 64 ? email : null]
  const base = email.split('@')[0]!.replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'user'
  for (let i = 0; i < 5; i++) candidates.push(`${base}${randomInt(1000, 10000)}`)

  for (const candidate of candidates) {
    if (!candidate) continue
    const taken = await db.selectFrom('users').select('id').where('username', '=', candidate).executeTakeFirst()
    if (!taken) return candidate
  }
  return `${base}${Date.now()}`
}

const ALREADY_EXISTS =
  'An account already exists for this email or WhatsApp number. Log in, or use "Forgot password" to get back in.'

publicRouter.post('/signup', signupRateLimit, async (req, res) => {
  // Bots fill hidden fields — pretend it worked and do nothing.
  if (typeof req.body?.company_website === 'string' && req.body.company_website.trim()) {
    res.status(201).json({ ok: true })
    return
  }

  const parsed = signupSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Please check the form and try again.' })
    return
  }
  const input = parsed.data

  const phone = normalizePublicPhone(input.phone)
  if (!phone) {
    res.status(400).json({ error: 'Enter a valid WhatsApp number, e.g. 98765 43210 or +91 98765 43210.' })
    return
  }

  // One trial per email and per WhatsApp number — including numbers already
  // used by an existing (super-admin-created) organization.
  const conflict = await db
    .selectFrom('organizations')
    .select('id')
    .where((eb) =>
      eb.or([
        eb(sql`lower(signup_email)`, '=', input.email),
        eb('signup_phone', '=', phone),
        eb(sql`regexp_replace(coalesce(admin_wa_number, ''), '[^0-9]', '', 'g')`, '=', phone)
      ])
    )
    .executeTakeFirst()
  const emailTaken = await db.selectFrom('users').select('id').where(sql`lower(email)`, '=', input.email).executeTakeFirst()
  if (conflict || emailTaken) {
    res.status(409).json({ error: ALREADY_EXISTS })
    return
  }

  const plan = await db.selectFrom('plans').selectAll().where('id', '=', TRIAL_PLAN_ID).executeTakeFirst()
  if (!plan) {
    logger.error('trial plan missing — has migration 050 run?')
    res.status(503).json({ error: 'Signups are temporarily unavailable. Please contact us on WhatsApp.' })
    return
  }

  const now = new Date()
  const trialEndsAt = new Date(now.getTime() + (plan.duration_days ?? 7) * 86_400_000)
  const [passwordHash, username] = await Promise.all([hashPassword(input.password), pickUsername(input.email)])

  let created: { organizationId: number; userId: number }
  try {
    created = await db.transaction().execute(async (trx) => {
      const organization = await trx
        .insertInto('organizations')
        .values({
          name: input.business,
          admin_wa_number: phone,
          max_sessions: plan.max_sessions,
          plan_id: plan.id,
          subscription_ends_at: trialEndsAt,
          trial_started_at: now,
          max_users: plan.max_users,
          max_delegates: plan.max_delegates,
          signup_source: 'website',
          signup_email: input.email,
          signup_phone: phone
        })
        .returning('id')
        .executeTakeFirstOrThrow()

      const user = await trx
        .insertInto('users')
        .values({
          username,
          email: input.email,
          password_hash: passwordHash,
          display_name: input.name,
          organization_id: organization.id,
          is_super_admin: false
        })
        .returning('id')
        .executeTakeFirstOrThrow()

      // Same per-organization rows the super admin's "create organization" makes.
      await trx.insertInto('rate_limit_config').values({ organization_id: organization.id }).execute()
      await trx.insertInto('task_settings').values({ organization_id: organization.id }).execute()

      await trx
        .insertInto('leads')
        .values({
          source: 'trial_signup',
          status: 'converted',
          name: input.name,
          business: input.business,
          email: input.email,
          phone,
          team_size: input.teamSize || null,
          plan: input.plan ?? null,
          organization_id: organization.id,
          ip_address: req.ip ?? null
        })
        .execute()

      return { organizationId: organization.id, userId: user.id }
    })
  } catch (err) {
    // Two signups racing for the same email/number hit the unique indexes.
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: ALREADY_EXISTS })
      return
    }
    throw err
  }

  await invalidateSubscription(created.organizationId)
  await recordAuditLog({
    userId: created.userId,
    action: 'self_signup',
    entityType: 'organization',
    entityId: created.organizationId,
    metadata: { source: 'website', email: input.email, phone, teamSize: input.teamSize, planInterest: input.plan ?? null, trialEndsAt },
    ipAddress: req.ip
  })

  res.status(201).json({
    ok: true,
    email: input.email,
    username,
    loginUrl: `${env.APP_URL}/login`,
    trialEndsAt: trialEndsAt.toISOString()
  })

  // Emails go out after the response — a slow or failing mail server must
  // never fail or delay the signup itself (sendMail logs and never throws).
  const welcome = welcomeEmail({
    name: input.name,
    business: input.business,
    email: input.email,
    username,
    trialEndsAt,
    maxUsers: plan.max_users,
    maxDelegates: plan.max_delegates
  })
  void (async () => {
    const welcomeSent = await sendMail({ to: input.email, ...welcome })
    const guideSent = await sendMail({ to: input.email, ...commandGuideEmail(input.name) })
    if (env.SALES_NOTIFY_EMAIL) {
      await sendMail({
        to: env.SALES_NOTIFY_EMAIL,
        replyTo: input.email,
        ...signupAlertEmail({
          name: input.name,
          business: input.business,
          email: input.email,
          phone,
          teamSize: input.teamSize || '—',
          planInterest: input.plan ?? null,
          organizationId: created.organizationId,
          trialEndsAt,
          ip: req.ip ?? null
        })
      })
    }
    if (!welcomeSent || !guideSent) {
      await recordAuditLog({
        userId: created.userId,
        action: 'signup_email_failed',
        entityType: 'organization',
        entityId: created.organizationId,
        metadata: { welcomeSent, guideSent }
      })
    }
  })().catch((err) => logger.error({ err }, 'post-signup email task failed'))
})

// ---------------------------------------------------------------------------
// Contact form — saved as a lead; the sender gets a "we'll be in touch" email
// and sales gets an alert they can reply to directly.

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(120),
  business: z.string().trim().min(2, 'Enter your business name.').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
  phone: z.string().trim().min(8, 'Enter your WhatsApp number.').max(32),
  teamSize: z.string().trim().max(20).optional(),
  message: z.string().trim().max(2000, 'Please keep your message under 2,000 characters.').optional(),
  topic: z.string().trim().max(40).optional(),
  plan: z.string().trim().max(32).optional(),
  billing: z.enum(['monthly', 'yearly']).optional(),
  company_website: z.string().optional()
})

publicRouter.post('/contact', contactRateLimit, async (req, res) => {
  if (typeof req.body?.company_website === 'string' && req.body.company_website.trim()) {
    res.status(201).json({ ok: true })
    return
  }

  const parsed = contactSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Please check the form and try again.' })
    return
  }
  const input = parsed.data

  const phone = normalizePublicPhone(input.phone)
  if (!phone) {
    res.status(400).json({ error: 'Enter a valid WhatsApp number, e.g. 98765 43210 or +91 98765 43210.' })
    return
  }

  const lead = await db
    .insertInto('leads')
    .values({
      source: 'contact_form',
      name: input.name,
      business: input.business,
      email: input.email,
      phone,
      team_size: input.teamSize || null,
      message: input.message || null,
      topic: input.topic || null,
      plan: input.plan || null,
      billing: input.billing ?? null,
      ip_address: req.ip ?? null
    })
    .returning('id')
    .executeTakeFirstOrThrow()

  res.status(201).json({ ok: true })

  void (async () => {
    await sendMail({ to: input.email, ...contactAckEmail(input.name, input.message || null) })
    if (env.SALES_NOTIFY_EMAIL) {
      await sendMail({
        to: env.SALES_NOTIFY_EMAIL,
        replyTo: input.email,
        ...contactAlertEmail({
          leadId: lead.id,
          name: input.name,
          business: input.business,
          email: input.email,
          phone,
          teamSize: input.teamSize || null,
          message: input.message || null,
          topic: input.topic || null,
          plan: input.plan || null,
          ip: req.ip ?? null
        })
      })
    }
  })().catch((err) => logger.error({ err }, 'post-contact email task failed'))
})
