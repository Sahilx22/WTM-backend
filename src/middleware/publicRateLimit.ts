import rateLimit from 'express-rate-limit'

// Per-IP limits for the unauthenticated account endpoints. Per-email limits
// (OTP resend cooldown, codes per hour, wrong-code attempts) are enforced in
// the database on top of these — see auth/passwordReset.ts.

// Counts every attempt (not just successful ones) so the endpoint can't be
// used to probe which emails/numbers already have accounts; 10/hour leaves
// room for someone correcting typos on the form.
export const signupRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many signups from this network. Please try again in an hour, or contact us on WhatsApp.' }
})

export const contactRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many messages from this network. Please try again in a few minutes, or contact us on WhatsApp.' }
})

export const forgotPasswordRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many reset requests. Try again in a few minutes.' }
})

export const resetPasswordRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in a few minutes.' }
})
