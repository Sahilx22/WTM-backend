import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import { sql } from 'kysely'
import { z } from 'zod'
import { db } from '../db/index.js'
import { env } from '../config/env.js'
import { hashPassword } from './passwords.js'
import { recordAuditLog } from '../lib/auditLog.js'
import { sendMail } from '../lib/mailer.js'
import { forgotPasswordRateLimit, resetPasswordRateLimit } from '../middleware/publicRateLimit.js'
import { passwordChangedEmail, passwordOtpEmail } from '../emails/templates.js'

// Forgot-password via a 6-digit code emailed to the account's address.
//
// Abuse limits, on top of the per-IP limits in publicRateLimit.ts:
//   - one new code per email per 60 s, at most 5 per hour
//   - a code dies after 10 minutes, after 5 wrong guesses, or once used
//   - requesting a new code kills every earlier unused one
// /forgot-password answers the same way whether or not the email exists, so
// it can't be used to discover who has an account.
export const passwordResetRouter = Router()

const OTP_VALID_MINUTES = 10
const OTP_RESEND_COOLDOWN_MS = 60_000
const OTP_MAX_PER_HOUR = 5
const OTP_MAX_ATTEMPTS = 5

const GENERIC_SENT = 'If an account exists for that email, we’ve sent a 6-digit code to it. It expires in 10 minutes.'
const INVALID_CODE = 'That code is invalid or has expired. Request a new one.'

function hashOtp(userId: number, otp: string): string {
  return createHmac('sha256', env.JWT_SECRET).update(`${userId}:${otp}`).digest('hex')
}

function findUserByEmail(email: string) {
  return db
    .selectFrom('users')
    .select(['id', 'display_name', 'email', 'password_hash'])
    .where(sql`lower(email)`, '=', email)
    .where('is_active', '=', true)
    .where('is_super_admin', '=', false)
    .executeTakeFirst()
}

const emailSchema = z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254) })

passwordResetRouter.post('/auth/forgot-password', forgotPasswordRateLimit, async (req, res) => {
  const parsed = emailSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Enter a valid email address.' })
    return
  }

  const user = await findUserByEmail(parsed.data.email)
  if (user?.email) {
    const recent = await db
      .selectFrom('password_reset_otps')
      .select(['created_at'])
      .where('user_id', '=', user.id)
      .where('created_at', '>', new Date(Date.now() - 60 * 60_000))
      .orderBy('created_at', 'desc')
      .execute()

    const lastSentAt = recent[0] ? new Date(recent[0].created_at).getTime() : 0
    const allowed = recent.length < OTP_MAX_PER_HOUR && Date.now() - lastSentAt >= OTP_RESEND_COOLDOWN_MS

    if (allowed) {
      const otp = String(randomInt(0, 1_000_000)).padStart(6, '0')
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable('password_reset_otps')
          .set({ consumed_at: new Date() })
          .where('user_id', '=', user.id)
          .where('consumed_at', 'is', null)
          .execute()
        await trx
          .insertInto('password_reset_otps')
          .values({
            user_id: user.id,
            code_hash: hashOtp(user.id, otp),
            expires_at: new Date(Date.now() + OTP_VALID_MINUTES * 60_000),
            request_ip: req.ip ?? null
          })
          .execute()
      })
      await recordAuditLog({ userId: user.id, action: 'password_reset_requested', entityType: 'user', entityId: user.id, ipAddress: req.ip })
      await sendMail({ to: user.email, ...passwordOtpEmail(user.display_name, otp, OTP_VALID_MINUTES) })
    }
  }

  res.json({ ok: true, message: GENERIC_SENT })
})

const resetSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from the email.'),
  password: z
    .string()
    .min(8, 'Use at least 8 characters for your password.')
    .max(200)
    .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Use at least one letter and one number in your password.')
})

passwordResetRouter.post('/auth/reset-password', resetPasswordRateLimit, async (req, res) => {
  const parsed = resetSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Please check the form and try again.' })
    return
  }
  const { email, otp, password } = parsed.data

  const user = await findUserByEmail(email)
  const record = user
    ? await db
        .selectFrom('password_reset_otps')
        .selectAll()
        .where('user_id', '=', user.id)
        .where('consumed_at', 'is', null)
        .where('expires_at', '>', new Date())
        .orderBy('created_at', 'desc')
        .executeTakeFirst()
    : undefined

  if (!user || !record) {
    res.status(400).json({ error: INVALID_CODE })
    return
  }

  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    await db.updateTable('password_reset_otps').set({ consumed_at: new Date() }).where('id', '=', record.id).execute()
    res.status(400).json({ error: 'Too many wrong codes. Request a new one.' })
    return
  }

  const expected = Buffer.from(record.code_hash, 'hex')
  const actual = Buffer.from(hashOtp(user.id, otp), 'hex')
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    await db
      .updateTable('password_reset_otps')
      .set((eb) => ({ attempts: eb('attempts', '+', 1) }))
      .where('id', '=', record.id)
      .execute()
    const left = OTP_MAX_ATTEMPTS - record.attempts - 1
    res.status(400).json({ error: left > 0 ? `That code isn’t right. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong codes. Request a new one.' })
    return
  }

  const passwordHash = await hashPassword(password)
  await db.transaction().execute(async (trx) => {
    await trx.updateTable('users').set({ password_hash: passwordHash, updated_at: new Date() }).where('id', '=', user.id).execute()
    await trx
      .updateTable('password_reset_otps')
      .set({ consumed_at: new Date() })
      .where('user_id', '=', user.id)
      .where('consumed_at', 'is', null)
      .execute()
  })

  await recordAuditLog({ userId: user.id, action: 'password_reset_completed', entityType: 'user', entityId: user.id, ipAddress: req.ip })
  void sendMail({ to: user.email!, ...passwordChangedEmail(user.display_name) })

  res.json({ ok: true, message: 'Your password has been changed. You can now log in.' })
})
