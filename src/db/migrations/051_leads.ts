import { Kysely, sql } from 'kysely'

// Sales leads from the marketing site (taskchat.in): contact-form enquiries
// and free-trial signups, in one list the super admin works through.
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('leads')
    .addColumn('id', 'serial', (col) => col.primaryKey())
    // 'contact_form' | 'trial_signup'
    .addColumn('source', 'varchar(20)', (col) => col.notNull())
    // 'new' | 'contacted' | 'converted' | 'closed'
    .addColumn('status', 'varchar(20)', (col) => col.notNull().defaultTo('new'))
    .addColumn('name', 'varchar(120)', (col) => col.notNull())
    .addColumn('business', 'varchar(120)', (col) => col.notNull())
    .addColumn('email', 'varchar(254)', (col) => col.notNull())
    // Digits with country code, e.g. 919876543210.
    .addColumn('phone', 'varchar(20)', (col) => col.notNull())
    .addColumn('team_size', 'varchar(20)')
    .addColumn('message', 'text')
    // Context from the page the form was on, e.g. topic=enterprise, plan=growth.
    .addColumn('topic', 'varchar(40)')
    .addColumn('plan', 'varchar(32)')
    .addColumn('billing', 'varchar(10)')
    // Set for trial signups — the account that was created.
    .addColumn('organization_id', 'integer', (col) => col.references('organizations.id').onDelete('set null'))
    .addColumn('notes', 'text')
    .addColumn('ip_address', 'varchar(64)')
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
    .execute()

  await db.schema.createIndex('idx_leads_created_at').on('leads').column('created_at').execute()
  await db.schema.createIndex('idx_leads_status').on('leads').column('status').execute()
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('leads').execute()
}
