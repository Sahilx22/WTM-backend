import nodemailer, { type Transporter } from 'nodemailer'
import { env } from '../config/env.js'
import { logger } from './logger.js'

export interface MailMessage {
  to: string
  subject: string
  html: string
  text: string
  replyTo?: string
}

let transporter: Transporter | null = null

function getTransporter(): Transporter | null {
  if (!env.SMTP_HOST || !env.SMTP_PASSWORD) return null
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_USE_SSL,
    auth: { user: env.SMTP_USERNAME ?? env.SMTP_FROM_EMAIL, pass: env.SMTP_PASSWORD },
    connectionTimeout: 15_000,
    socketTimeout: 30_000
  })
  return transporter
}

// Sends one email, retrying transient SMTP failures. Never throws — callers
// (signup, password reset) must not fail because email is down; returns
// whether it was actually handed to the SMTP server.
export async function sendMail(message: MailMessage): Promise<boolean> {
  const transport = getTransporter()
  if (!transport) {
    logger.warn({ to: message.to, subject: message.subject }, 'SMTP not configured — email not sent')
    return false
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await transport.sendMail({
        from: { name: env.SMTP_FROM_NAME, address: env.SMTP_FROM_EMAIL },
        to: message.to,
        replyTo: message.replyTo ?? env.SUPPORT_EMAIL,
        subject: message.subject,
        html: message.html,
        text: message.text
      })
      logger.info({ to: message.to, subject: message.subject }, 'email sent')
      return true
    } catch (err) {
      logger.warn({ err, to: message.to, subject: message.subject, attempt }, 'email send failed')
      if (attempt < 3) await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
  return false
}
