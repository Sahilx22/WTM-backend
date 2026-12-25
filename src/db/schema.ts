import type { Generated, Insertable, Selectable, Updateable } from 'kysely'

export type RecipientType = 'user' | 'group'
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'document'
export type MessageStatus =
  | 'scheduled'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'cancelled'
export type CampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'sending'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
export type ConnectionStatus = 'disconnected' | 'connecting' | 'qr_pending' | 'connected'
export type ContactSource = 'manual' | 'csv' | 'whatsapp'
export type AttemptStatus = 'success' | 'failure'
export type CsvRowValidity = 'valid' | 'duplicate' | 'invalid'
export type UserRole = 'admin' | 'restricted'
export type ChatMessageDirection = 'inbound' | 'outbound'

export interface OrganizationsTable {
  id: Generated<number>
  name: string
  logo_url: string | null
  admin_wa_number: string | null
  is_active: Generated<boolean>
  // How many concurrent WhatsApp sessions (see WhatsappSessionsTable) this
  // org's admin can connect at once. Set by the super admin.
  max_sessions: Generated<number>
  created_at: Generated<Date>
  updated_at: Generated<Date>
  // Subscription (migration 050, see lib/subscription.ts). plan_id null +
  // subscription_ends_at null = a legacy / manually managed organization
  // with no expiry and no user/delegate caps.
  plan_id: string | null
  subscription_ends_at: Date | null
  trial_started_at: Date | null
  // Copied from the plan when one is assigned; null = unlimited.
  max_users: number | null
  max_delegates: number | null
  signup_source: string | null
  signup_email: string | null
  signup_phone: string | null
}

export interface PlansTable {
  id: string
  name: string
  max_users: number | null
  max_delegates: number | null
  max_sessions: Generated<number>
  price_inr_monthly: number | null
  is_trial: Generated<boolean>
  duration_days: number | null
  sort_order: Generated<number>
  created_at: Generated<Date>
}

export interface PasswordResetOtpsTable {
  id: Generated<number>
  user_id: number
  code_hash: string
  expires_at: Date
  attempts: Generated<number>
  consumed_at: Date | null
  request_ip: string | null
  created_at: Generated<Date>
}

export type LeadSource = 'contact_form' | 'trial_signup'
export type LeadStatus = 'new' | 'contacted' | 'converted' | 'closed'

export interface LeadsTable {
  id: Generated<number>
  source: LeadSource
  status: Generated<LeadStatus>
  name: string
  business: string
  email: string
  phone: string
  team_size: string | null
  message: string | null
  topic: string | null
  plan: string | null
  billing: string | null
  organization_id: number | null
  notes: string | null
  ip_address: string | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
}

export interface WhatsappSessionsTable {
  id: Generated<number>
  organization_id: number
  label: string | null
  status: Generated<ConnectionStatus>
  phone_number: string | null
  wa_jid: string | null
  // The org's first-ever connected session; reminders/auto-reports always
  // send through whichever session has this set, regardless of which
  // session created the underlying task.
  is_primary: Generated<boolean>
  connected_at: Date | null
  last_disconnect_reason: string | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
}

export interface UsersTable {
  id: Generated<number>
  username: string
  password_hash: string
  display_name: string
  is_active: Generated<boolean>
  last_login_at: Date | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
  // Null for the super-admin account only — every regular org user has this set.
  organization_id: number | null
  is_super_admin: Generated<boolean>
  // 'restricted' users only get whatever contact_access_grants gives them
  // access to (see the Chat feature) — everyone else created before this
  // was added, and every org's original admin login, defaults to 'admin'.
  role: Generated<UserRole>
  // Sign-in alternative to username, and where password-reset codes go
  // (migration 050). Set for self-serve signups; optional otherwise.
  email: Generated<string | null>
}

export interface SessionTable {
  sid: string
  sess: object
  expire: Date
}

export interface WhatsappConnectionTable {
  id: Generated<number>
  status: Generated<ConnectionStatus>
  phone_number: string | null
  wa_jid: string | null
  connected_at: Date | null
  last_disconnect_reason: string | null
  updated_at: Generated<Date>
}

export interface ContactsTable {
  id: Generated<number>
  phone_number: string
  wa_jid: string | null
  display_name: string | null
  notes: string | null
  is_valid_on_whatsapp: boolean | null
  source: Generated<ContactSource>
  created_by: number | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
  // Which organization this contact belongs to — the same real phone number
  // can be a separate contact (own name) in more than one organization.
  // Null only for contacts a super admin created outside any organization.
  organization_id: number | null
}

export interface GroupsTable {
  id: Generated<number>
  wa_jid: string
  subject: string
  participant_count: Generated<number>
  is_admin: Generated<boolean>
  last_synced_at: Date | null
  created_at: Generated<Date>
  // Which organization synced this group — the same real WhatsApp group can
  // be a separate row per organization if more than one org's session is a
  // participant. Null only for groups synced before this was added.
  organization_id: number | null
}

export interface BatchesTable {
  id: Generated<number>
  name: string
  description: string | null
  contact_count: Generated<number>
  created_by: number | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
  // Which organization owns this batch — every batch query filters by it so
  // one organization never sees or edits another's batch. Null only for
  // batches created before this was added.
  organization_id: number | null
}

export interface BatchMembersTable {
  id: Generated<number>
  batch_id: number
  contact_id: number
  added_at: Generated<Date>
}

export interface MessageTemplatesTable {
  id: Generated<number>
  name: string
  body_text: string | null
  message_type: MessageType
  media_path: string | null
  media_mimetype: string | null
  created_by: number | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
  // Which organization owns this template — null only for templates created
  // before this was added.
  organization_id: number | null
}

export interface CampaignsTable {
  id: Generated<number>
  name: string
  batch_id: number | null
  template_id: number | null
  message_type: MessageType
  message_text: string | null
  media_path: string | null
  status: Generated<CampaignStatus>
  scheduled_at: Date | null
  rate_limit_override: object | null
  total_recipients: Generated<number>
  processed_count: Generated<number>
  success_count: Generated<number>
  failed_count: Generated<number>
  created_by: number | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
  started_at: Date | null
  completed_at: Date | null
  // Which organization owns this campaign — null only for campaigns created
  // before this was added.
  organization_id: number | null
  // Which linked WhatsApp session sends this campaign — null means the
  // organization's primary session (campaigns created before this existed).
  whatsapp_session_id: number | null
}

export interface MessagesTable {
  id: Generated<number>
  campaign_id: number | null
  recipient_type: RecipientType
  recipient_contact_id: number | null
  recipient_group_id: number | null
  recipient_jid: string
  message_type: MessageType
  message_text: string | null
  media_path: string | null
  media_mimetype: string | null
  template_id: number | null
  status: Generated<MessageStatus>
  wa_message_id: string | null
  failure_reason: string | null
  retry_count: Generated<number>
  scheduled_at: Date | null
  sent_at: Date | null
  delivered_at: Date | null
  read_at: Date | null
  pg_boss_job_id: string | null
  created_by: number | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
  // Which organization this message belongs to — every history/dashboard/
  // rate-limit query filters by it. Null only for messages created before
  // this was added.
  organization_id: number | null
  // Where this send originated — 'chat' for the per-contact Chat composer,
  // 'bulk' (the default) for everything else (Send/Schedule/Campaigns).
  source: Generated<string>
  // Which linked WhatsApp session sends this message — null means the
  // organization's primary session (every message created before this
  // existed, and campaign messages, which resolve their session through
  // their own campaign row instead).
  whatsapp_session_id: number | null
}

export interface ContactAccessGrantsTable {
  id: Generated<number>
  organization_id: number
  user_id: number
  contact_id: number
  granted_by: number | null
  created_at: Generated<Date>
}

export interface ChatMessagesTable {
  id: Generated<number>
  organization_id: number
  contact_id: number
  direction: ChatMessageDirection
  message_type: MessageType
  message_text: string | null
  media_path: string | null
  media_mimetype: string | null
  wa_message_id: string | null
  created_at: Generated<Date>
}

export interface MessageAttemptsTable {
  id: Generated<number>
  message_id: number
  attempt_number: number
  status: AttemptStatus
  error_message: string | null
  attempted_at: Generated<Date>
}

export interface RateLimitConfigTable {
  id: Generated<number>
  // One row per organization (see migration 036) — every org has its own
  // independent send-rate limits and pause state.
  organization_id: number
  max_per_minute: Generated<number>
  max_per_hour: Generated<number>
  min_delay_ms: Generated<number>
  max_delay_ms: Generated<number>
  concurrency: Generated<number>
  pause_after_consecutive_failures: Generated<number>
  is_paused: Generated<boolean>
  updated_at: Generated<Date>
  updated_by: number | null
}

export interface AuditLogsTable {
  id: Generated<number>
  user_id: number | null
  action: string
  entity_type: string | null
  entity_id: string | null
  metadata: object | null
  ip_address: string | null
  created_at: Generated<Date>
}

export interface CsvImportRowsTable {
  id: Generated<number>
  import_id: string
  raw_row: object
  phone_number: string | null
  display_name: string | null
  validity: CsvRowValidity
  reason: string | null
  created_by: number | null
  created_at: Generated<Date>
}

export interface WaMessageCacheTable {
  id: Generated<number>
  remote_jid: string
  message_id: string
  message_json: object
  created_at: Generated<Date>
}

export type TaskStatus = 'pending' | 'needs_review' | 'completed'
export type TaskPriority = 'P1' | 'P2' | 'P3' | 'P4'
export type TaskMessageKind = 'original' | 'reminder'
export type TaskMessageStatus = 'sent' | 'failed'
export type RecurrenceUnit = 'days' | 'weeks'

export interface TasksTable {
  id: Generated<number>
  recipient_jid: string
  contact_id: number | null
  name: string
  category: string | null
  priority: Generated<TaskPriority>
  // Mutually exclusive reminder modes: N times a day (1TAD/2TAD/3TAD, spread
  // across working hours), or once every N days (1IN2D/1IN3D). Neither set
  // means no repeating reminder.
  reminder_times_per_day: number | null
  reminder_interval_days: number | null
  target_date: Date | null
  status: Generated<TaskStatus>
  reminders_enabled: Generated<boolean>
  last_reminder_sent_at: Date | null
  next_reminder_at: Date | null
  next_reminder_job_id: string | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
  completed_at: Date | null
  is_recurring: Generated<boolean>
  recurrence_interval_value: number | null
  recurrence_interval_unit: RecurrenceUnit | null
  recurrence_time: string | null
  recurrence_parent_id: number | null
  next_recurrence_job_id: string | null
  // Which session's #task message created this task — null for tasks
  // created before multi-session support, or if that session was deleted.
  created_by_session_id: number | null
  // Which organization this task belongs to — every task query filters by
  // it so one organization's sessions never see another's tasks. Null only
  // for pre-multi-tenant tasks that couldn't be backfilled.
  organization_id: number | null
  // The specific employee @mentioned in a group #task message this task
  // was created for — null for a 1:1 chat task, or a group task with no
  // mention (both address recipient_jid directly, as always). Lets several
  // tasks created from one shared group message (multiple mentions) each
  // resolve their own contact name and be completed independently.
  assigned_jid: string | null
  // A "standing" task (the "rec" tag on #task) — reminders keep firing on
  // its own reminder_times_per_day/reminder_interval_days, but the task
  // itself never leaves "pending": completeTask() and markNeedsReview()
  // (lib/taskCompletion.ts) both no-op for it. Distinct from is_recurring
  // above, which recreates a brand-new task some time after this one IS
  // completed — this is one task that simply never completes at all.
  never_completes: Generated<boolean>
}

export interface TaskMessagesTable {
  id: Generated<number>
  task_id: number
  wa_message_id: string | null
  kind: TaskMessageKind
  status: Generated<TaskMessageStatus>
  error_message: string | null
  sent_at: Generated<Date>
}

export interface TaskNotesTable {
  id: Generated<number>
  task_id: number
  wa_message_id: string
  from_admin: boolean
  body: string
  created_at: Generated<Date>
}

export type WeekDay = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday'

export interface TaskSettingsTable {
  id: Generated<number>
  // One row per organization (see migration 037) — every org has its own
  // independent working hours, reminder timing, and auto-report/digest
  // schedule.
  organization_id: number
  working_hours_start: Generated<string>
  working_hours_end: Generated<string>
  auto_report_daily_enabled: Generated<boolean>
  auto_report_daily_time: Generated<string>
  auto_report_weekly_enabled: Generated<boolean>
  auto_report_weekly_day: Generated<WeekDay>
  auto_report_weekly_time: Generated<string>
  auto_report_monthly_enabled: Generated<boolean>
  auto_report_monthly_day: Generated<number>
  auto_report_monthly_time: Generated<string>
  reminder_daily_time: Generated<string>
  daily_overview_enabled: Generated<boolean>
  daily_overview_time: Generated<string>
  // When each digest last actually went out — the send-time idempotency
  // guard in queue/scheduledDigests.ts (compares this to "today" before
  // sending) so a re-applied schedule (e.g. after a WhatsApp reconnect)
  // can never result in the same digest going out twice in one day.
  daily_overview_last_sent_at: Date | null
  weekly_report_enabled: Generated<boolean>
  weekly_report_day: Generated<WeekDay>
  weekly_report_time: Generated<string>
  weekly_report_last_sent_at: Date | null
  review_digest_enabled: Generated<boolean>
  review_digest_time: Generated<string>
  review_digest_last_sent_at: Date | null
  updated_at: Generated<Date>
  updated_by: number | null
}

export interface RecurringRemindersTable {
  id: Generated<number>
  organization_id: number | null
  recipient_jid: string
  contact_id: number | null
  message_text: string
  // "HH:MM" — fixed at creation time, never separately configurable.
  scheduled_time: string
  // Null means "repeat forever until turned off".
  end_date: Date | null
  enabled: Generated<boolean>
  last_sent_at: Date | null
  next_send_job_id: string | null
  next_send_at: Date | null
  wa_message_id: string | null
  created_by_session_id: number | null
  // Which linked WhatsApp sends this reminder daily — null means the
  // organization's primary session. Set from created_by_session_id for a
  // reminder created by typing "#sced" (send back through the same number
  // it was typed into), or chosen explicitly when created from the portal.
  whatsapp_session_id: number | null
  // How many days between sends — 1 (the default) is the original
  // daily-only behavior; "#sced 1IN15D" (or the portal's own interval
  // field) sets it higher, the same "once every N days" concept tasks have.
  interval_days: Generated<number>
  created_at: Generated<Date>
  updated_at: Generated<Date>
}

export interface RecurringReminderSendsTable {
  id: Generated<number>
  reminder_id: number
  organization_id: number | null
  status: 'sent' | 'failed'
  error_message: string | null
  wa_message_id: string | null
  sent_at: Generated<Date>
}

export type ReportScheduleType = 'weekly' | 'interval'
export type ReportSubmissionStatus = 'pending' | 'submitted' | 'missed'

export interface ReportDefinitionsTable {
  id: Generated<number>
  organization_id: number | null
  name: string
  description: string | null
  recipient_jid: string
  contact_id: number | null
  // 'weekly' uses day_of_week (0=Sunday..6=Saturday); 'interval' uses
  // interval_days — exactly one of the two is set, enforced at the
  // application layer, same convention as tasks' reminder_times_per_day vs
  // reminder_interval_days.
  schedule_type: ReportScheduleType
  day_of_week: number | null
  interval_days: number | null
  // "HH:MM" — the wall-clock time each occurrence is due by.
  due_time: string
  enabled: Generated<boolean>
  next_due_at: Date | null
  next_due_job_id: string | null
  // Which linked WhatsApp sends the reminder for this report — null means
  // the organization's primary session.
  whatsapp_session_id: number | null
  created_by_session_id: number | null
  created_by: number | null
  created_at: Generated<Date>
  updated_at: Generated<Date>
}

export interface ReportSubmissionsTable {
  id: Generated<number>
  report_definition_id: number
  organization_id: number | null
  due_at: Date
  status: Generated<ReportSubmissionStatus>
  reminder_sent_at: Date | null
  submitted_at: Date | null
  submission_text: string | null
  submission_media_path: string | null
  submission_media_mimetype: string | null
  wa_message_id: string | null
  created_at: Generated<Date>
}

export interface Database {
  organizations: OrganizationsTable
  plans: PlansTable
  password_reset_otps: PasswordResetOtpsTable
  leads: LeadsTable
  users: UsersTable
  session: SessionTable
  whatsapp_connection: WhatsappConnectionTable
  whatsapp_sessions: WhatsappSessionsTable
  wa_message_cache: WaMessageCacheTable
  contacts: ContactsTable
  groups: GroupsTable
  batches: BatchesTable
  batch_members: BatchMembersTable
  message_templates: MessageTemplatesTable
  campaigns: CampaignsTable
  messages: MessagesTable
  message_attempts: MessageAttemptsTable
  rate_limit_config: RateLimitConfigTable
  audit_logs: AuditLogsTable
  csv_import_rows: CsvImportRowsTable
  tasks: TasksTable
  task_messages: TaskMessagesTable
  task_notes: TaskNotesTable
  task_settings: TaskSettingsTable
  contact_access_grants: ContactAccessGrantsTable
  chat_messages: ChatMessagesTable
  recurring_reminders: RecurringRemindersTable
  recurring_reminder_sends: RecurringReminderSendsTable
  report_definitions: ReportDefinitionsTable
  report_submissions: ReportSubmissionsTable
}

export type Organization = Selectable<OrganizationsTable>
export type Plan = Selectable<PlansTable>
export type NewOrganization = Insertable<OrganizationsTable>
export type OrganizationUpdate = Updateable<OrganizationsTable>

export type WhatsappSession = Selectable<WhatsappSessionsTable>
export type NewWhatsappSession = Insertable<WhatsappSessionsTable>
export type WhatsappSessionUpdate = Updateable<WhatsappSessionsTable>

export type User = Selectable<UsersTable>
export type NewUser = Insertable<UsersTable>
export type UserUpdate = Updateable<UsersTable>

export type Contact = Selectable<ContactsTable>
export type NewContact = Insertable<ContactsTable>
export type ContactUpdate = Updateable<ContactsTable>

export type Group = Selectable<GroupsTable>
export type NewGroup = Insertable<GroupsTable>

export type Batch = Selectable<BatchesTable>
export type NewBatch = Insertable<BatchesTable>

export type BatchMember = Selectable<BatchMembersTable>

export type MessageTemplate = Selectable<MessageTemplatesTable>
export type NewMessageTemplate = Insertable<MessageTemplatesTable>
export type MessageTemplateUpdate = Updateable<MessageTemplatesTable>

export type Campaign = Selectable<CampaignsTable>
export type NewCampaign = Insertable<CampaignsTable>
export type CampaignUpdate = Updateable<CampaignsTable>

export type Message = Selectable<MessagesTable>
export type NewMessage = Insertable<MessagesTable>
export type MessageUpdate = Updateable<MessagesTable>

export type MessageAttempt = Selectable<MessageAttemptsTable>
export type NewMessageAttempt = Insertable<MessageAttemptsTable>

export type RateLimitConfig = Selectable<RateLimitConfigTable>
export type RateLimitConfigUpdate = Updateable<RateLimitConfigTable>

export type AuditLog = Selectable<AuditLogsTable>
export type NewAuditLog = Insertable<AuditLogsTable>

export type CsvImportRow = Selectable<CsvImportRowsTable>
export type NewCsvImportRow = Insertable<CsvImportRowsTable>
export type WhatsappConnectionRow = Selectable<WhatsappConnectionTable>

export type Task = Selectable<TasksTable>
export type NewTask = Insertable<TasksTable>
export type TaskUpdate = Updateable<TasksTable>

export type TaskMessage = Selectable<TaskMessagesTable>
export type NewTaskMessage = Insertable<TaskMessagesTable>

export type TaskNote = Selectable<TaskNotesTable>
export type NewTaskNote = Insertable<TaskNotesTable>

export type TaskSettings = Selectable<TaskSettingsTable>
export type TaskSettingsUpdate = Updateable<TaskSettingsTable>

export type ContactAccessGrant = Selectable<ContactAccessGrantsTable>
export type NewContactAccessGrant = Insertable<ContactAccessGrantsTable>

export type ChatMessage = Selectable<ChatMessagesTable>
export type NewChatMessage = Insertable<ChatMessagesTable>

export type RecurringReminder = Selectable<RecurringRemindersTable>
export type NewRecurringReminder = Insertable<RecurringRemindersTable>
export type RecurringReminderUpdate = Updateable<RecurringRemindersTable>

export type ReportDefinition = Selectable<ReportDefinitionsTable>
export type NewReportDefinition = Insertable<ReportDefinitionsTable>
export type ReportDefinitionUpdate = Updateable<ReportDefinitionsTable>

export type ReportSubmission = Selectable<ReportSubmissionsTable>
export type NewReportSubmission = Insertable<ReportSubmissionsTable>
