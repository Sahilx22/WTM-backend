import { Kysely, sql } from 'kysely'

// Self-serve signup from the marketing site (taskchat.in/signup): a 7-day
// free trial that's then managed by plan, plus OTP-based password reset.
//
// Purely additive — every existing organization keeps plan_id = null and
// subscription_ends_at = null, which lib/subscription.ts treats as "legacy /
// manually managed": no expiry and no user/delegate caps, exactly as before.
export async function up(db: Kysely<any>): Promise<void> {
  // Plan catalogue. Limits are copied onto the organization when a plan is
  // assigned (organizations.max_users/max_delegates/max_sessions), so the
  // super admin can still override one organization without touching the plan.
  await db.schema
    .createTable('plans')
    .addColumn('id', 'varchar(32)', (col) => col.primaryKey())
    .addColumn('name', 'varchar(60)', (col) => col.notNull())
    // Distinct employees tasks can be assigned to — null = unlimited.
    .addColumn('max_users', 'integer')
    // Restricted manager logins (Shared Access) — null = unlimited.
    .addColumn('max_delegates', 'integer')
    // Linked WhatsApp numbers (organizations.max_sessions).
    .addColumn('max_sessions', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('price_inr_monthly', 'integer')
    .addColumn('is_trial', 'boolean', (col) => col.notNull().defaultTo(false))
    // How long a fresh signup on this plan lasts — trial plans only.
    .addColumn('duration_days', 'integer')
    .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .execute()

  // Mirrors the public pricing page (marketing site src/config/plans.ts).
  // The trial gets the Growth plan's limits.
  await db
    .insertInto('plans')
    .values([
      { id: 'trial', name: 'Free trial', max_users: 20, max_delegates: 3, max_sessions: 1, price_inr_monthly: null, is_trial: true, duration_days: 7, sort_order: 0 },
      { id: 'starter', name: 'Starter', max_users: 10, max_delegates: 2, max_sessions: 1, price_inr_monthly: 1299, is_trial: false, duration_days: null, sort_order: 1 },
      { id: 'growth', name: 'Growth', max_users: 20, max_delegates: 3, max_sessions: 1, price_inr_monthly: 1699, is_trial: false, duration_days: null, sort_order: 2 },
      { id: 'business', name: 'Business', max_users: 30, max_delegates: 3, max_sessions: 1, price_inr_monthly: 2299, is_trial: false, duration_days: null, sort_order: 3 },
      { id: 'enterprise', name: 'Enterprise', max_users: null, max_delegates: null, max_sessions: 5, price_inr_monthly: null, is_trial: false, duration_days: null, sort_order: 4 }
    ])
    .execute()

  await db.schema
    .alterTable('organizations')
    .addColumn('plan_id', 'varchar(32)', (col) => col.references('plans.id').onDelete('set null'))
    // When the current trial/paid period ends. Null = never expires.
    .addColumn('subscription_ends_at', 'timestamptz')
    .addColumn('trial_started_at', 'timestamptz')
    .addColumn('max_users', 'integer')
    .addColumn('max_delegates', 'integer')
    // 'website' for self-serve signups; null for super-admin-created orgs.
    .addColumn('signup_source', 'varchar(20)')
    .addColumn('signup_email', 'varchar(254)')
    .addColumn('signup_phone', 'varchar(20)')
    .execute()

  // One free trial per email and per WhatsApp number.
  await sql`create unique index uq_organizations_signup_email on organizations (lower(signup_email)) where signup_email is not null`.execute(db)
  await sql`create unique index uq_organizations_signup_phone on organizations (signup_phone) where signup_phone is not null`.execute(db)

  // Lets users sign in with their email and receive password-reset codes.
  await db.schema.alterTable('users').addColumn('email', 'varchar(254)').execute()
  await sql`create unique index uq_users_email on users (lower(email)) where email is not null`.execute(db)

  await db.schema
    .createTable('password_reset_otps')
    .addColumn('id', 'serial', (col) => col.primaryKey())
    .addColumn('user_id', 'integer', (col) => col.notNull().references('users.id').onDelete('cascade'))
    // HMAC of the 6-digit code — the code itself is never stored.
    .addColumn('code_hash', 'varchar(128)', (col) => col.notNull())
    .addColumn('expires_at', 'timestamptz', (col) => col.notNull())
    .addColumn('attempts', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('consumed_at', 'timestamptz')
    .addColumn('request_ip', 'varchar(64)')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .execute()

  await db.schema.createIndex('idx_password_reset_otps_user_created').on('password_reset_otps').columns(['user_id', 'created_at']).execute()
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('password_reset_otps').execute()
  await sql`drop index if exists uq_users_email`.execute(db)
  await db.schema.alterTable('users').dropColumn('email').execute()
  await sql`drop index if exists uq_organizations_signup_phone`.execute(db)
  await sql`drop index if exists uq_organizations_signup_email`.execute(db)
  await db.schema
    .alterTable('organizations')
    .dropColumn('plan_id')
    .dropColumn('subscription_ends_at')
    .dropColumn('trial_started_at')
    .dropColumn('max_users')
    .dropColumn('max_delegates')
    .dropColumn('signup_source')
    .dropColumn('signup_email')
    .dropColumn('signup_phone')
    .execute()
  await db.schema.dropTable('plans').execute()
}
