import 'dotenv/config'
import { z } from 'zod'

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  FRONTEND_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  S3_ACCESS_KEY_ID: z.string().min(1, 'S3_ACCESS_KEY_ID is required'),
  S3_SECRET_ACCESS_KEY: z.string().min(1, 'S3_SECRET_ACCESS_KEY is required'),
  S3_ENDPOINT: z.string().min(1, 'S3_ENDPOINT is required'),
  S3_REGION: z.string().min(1, 'S3_REGION is required'),
  S3_BUCKET: z.string().min(1, 'S3_BUCKET is required'),
  // The "@ai" WhatsApp assistant (src/ai/). Optional — without a key the
  // assistant just replies that it isn't configured; nothing else changes.
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z.string().min(1).default('gpt-6-luna'),
  OPENAI_REASONING_EFFORT: z.enum(['none', 'minimal', 'low', 'medium', 'high']).default('low'),
  // Per-organization cap on @ai requests, to bound API cost.
  AI_MAX_REQUESTS_PER_HOUR: z.coerce.number().int().positive().default(60),
  // Outgoing email (welcome, command guide, password-reset codes). Optional —
  // without SMTP_HOST/SMTP_PASSWORD emails are logged instead of sent.
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USE_SSL: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SMTP_USERNAME: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM_EMAIL: z.string().email().default('sales@taskchat.in'),
  SMTP_FROM_NAME: z.string().min(1).default('TaskChat'),
  // Marketing-site endpoints (modules/signup) — the portal URL put in emails,
  // the site origins allowed to call the public API, and the support contact
  // details shown to customers.
  APP_URL: z.string().url().default('https://app.taskchat.in'),
  PUBLIC_SITE_ORIGINS: z.string().default('https://taskchat.in,http://localhost:3000'),
  SUPPORT_EMAIL: z.string().email().default('sales@taskchat.in'),
  SUPPORT_WHATSAPP: z.string().default('+91 62678 77058'),
  // Gets an alert for every new trial signup and contact-form enquiry.
  SALES_NOTIFY_EMAIL: z.string().email().optional()
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('Invalid environment configuration:')
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`)
  }
  process.exit(1)
}

export const env = parsed.data
export const isProduction = env.NODE_ENV === 'production'
