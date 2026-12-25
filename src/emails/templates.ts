import { env } from '../config/env.js'

// Transactional email content. Every template returns { subject, html, text }:
// HTML uses tables + inline styles only (what Gmail/Outlook reliably render),
// and the plain-text part is a full equivalent, not an afterthought.
// Anything a user typed (name, business) goes through esc() before reaching HTML.

export interface EmailContent {
  subject: string
  html: string
  text: string
}

const BRAND = '#0B4F45'
const ACCENT = '#128C7E'
const INK = '#1f2a27'
const MUTED = '#5b6b66'

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function formatEmailDate(date: Date): string {
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f6f5;font-family:Arial,Helvetica,sans-serif;color:${INK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:${BRAND};padding:20px 28px;color:#ffffff;font-size:20px;font-weight:bold;">TaskChat</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6;">${bodyHtml}</td></tr>
<tr><td style="padding:18px 28px;background:#f8faf9;color:${MUTED};font-size:12px;line-height:1.5;">
Questions? Reply to this email, write to <a href="mailto:${env.SUPPORT_EMAIL}" style="color:${ACCENT};">${env.SUPPORT_EMAIL}</a>
or WhatsApp us on ${esc(env.SUPPORT_WHATSAPP)}.<br>
TaskChat is an independent product and is not affiliated with WhatsApp or Meta.
</td></tr>
</table>
</td></tr>
</table>
</body></html>`
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr><td style="background:${ACCENT};border-radius:8px;">
<a href="${href}" style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:bold;">${esc(label)}</a></td></tr></table>`
}

function code(text: string): string {
  return `<code style="background:#eef3f1;border-radius:4px;padding:2px 6px;font-family:Consolas,Menlo,monospace;font-size:13px;">${esc(text)}</code>`
}

const loginUrl = () => `${env.APP_URL}/login`
const forgotUrl = () => `${env.APP_URL}/forgot-password`

// ---------------------------------------------------------------------------

export interface WelcomeEmailInput {
  name: string
  business: string
  email: string
  username: string
  trialEndsAt: Date
  maxUsers: number | null
  maxDelegates: number | null
}

export function welcomeEmail(input: WelcomeEmailInput): EmailContent {
  const ends = formatEmailDate(input.trialEndsAt)
  const altLogin = input.username.toLowerCase() !== input.email.toLowerCase() ? input.username : null
  const limits = [
    input.maxUsers !== null ? `${input.maxUsers} team members` : 'unlimited team members',
    input.maxDelegates !== null ? `${input.maxDelegates} manager (delegate) logins` : 'unlimited manager logins',
    '1 WhatsApp number'
  ].join(', ')

  const html = layout(
    'Welcome to TaskChat',
    `<h1 style="font-size:22px;margin:0 0 12px;">Welcome to TaskChat, ${esc(input.name)}!</h1>
<p>Your account for <b>${esc(input.business)}</b> is ready and your <b>7-day free trial</b> is active until <b>${ends}</b>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f8f6;border:1px solid #d6e7e2;border-radius:10px;margin:18px 0;">
<tr><td style="padding:16px 18px;font-size:14px;line-height:1.8;">
<b>Your login details</b><br>
App: <a href="${loginUrl()}" style="color:${ACCENT};">${loginUrl()}</a><br>
Login ID: <b>${esc(input.email)}</b>${altLogin ? ` (or username <b>${esc(altLogin)}</b>)` : ''}<br>
Password: the password you chose when you signed up<br>
Forgot it? <a href="${forgotUrl()}" style="color:${ACCENT};">Reset your password</a> with a code sent to this email.
</td></tr></table>
${button(loginUrl(), 'Log in to TaskChat')}
<p style="margin:0 0 8px;"><b>Get started in 5 minutes</b></p>
<ol style="margin:0 0 16px;padding-left:20px;">
<li>Log in and open <b>Connection</b>, then scan the QR code with your WhatsApp (Linked devices), just like WhatsApp Web.</li>
<li>In an employee's chat, send a task: ${code('#task Send the GST invoice @acc P1 2TAD until 30-11-26')}</li>
<li>Your employee replies <b>done</b> when it's finished. Reminders go out automatically until then.</li>
<li>Message yourself ${code('/help')} on WhatsApp any time for the full command list.</li>
</ol>
<p>Your trial includes every feature, with ${limits}. We're sending your full command guide in a separate email.</p>
<p>Happy managing,<br>The TaskChat team</p>`
  )

  const text = `Welcome to TaskChat, ${input.name}!

Your account for ${input.business} is ready and your 7-day free trial is active until ${ends}.

YOUR LOGIN DETAILS
App: ${loginUrl()}
Login ID: ${input.email}${altLogin ? ` (or username ${altLogin})` : ''}
Password: the password you chose when you signed up
Forgot it? Reset it here: ${forgotUrl()}

GET STARTED IN 5 MINUTES
1. Log in and open Connection, then scan the QR code with your WhatsApp (Linked devices).
2. In an employee's chat, send a task: #task Send the GST invoice @acc P1 2TAD until 30-11-26
3. Your employee replies "done" when it's finished. Reminders go out automatically until then.
4. Message yourself /help on WhatsApp any time for the full command list.

Your trial includes every feature, with ${limits}.
We're sending your full command guide in a separate email.

The TaskChat team
Questions? Reply to this email or WhatsApp us on ${env.SUPPORT_WHATSAPP}.`

  return { subject: `Welcome to TaskChat — your free trial is active until ${ends}`, html, text }
}

// ---------------------------------------------------------------------------
// Command guide. Mirrors HELP_TEXT in whatsapp/commandEngine.ts plus the
// #task / #sced / #report syntax — keep the two in step when commands change.

interface GuideRow {
  cmd: string
  what: string
}

const GUIDE: { title: string; intro?: string; rows: GuideRow[] }[] = [
  {
    title: '1. Create tasks — type in an employee’s chat or a group',
    intro: 'Start any message with #task. Only #task and the job are required; add the rest in any order.',
    rows: [
      { cmd: '#task Update the rate calculator', what: 'Creates a task for the person (or group) you’re chatting with.' },
      { cmd: '@acc', what: 'Category — any word after @, e.g. @acc (accounts), @pur (purchase).' },
      { cmd: 'P1 / P2 / P3 / P4', what: 'Priority — P1 is critical, P4 is low. Default P3.' },
      { cmd: '2TAD', what: 'Remind 2 times a day (any number) until it’s done.' },
      { cmd: '1IN3D', what: 'Remind once every 3 days (any number of days).' },
      { cmd: 'until 30-11-26', what: 'Due date (dd-mm-yy).' },
      { cmd: 'rec (as the last word)', what: 'A standing task that never closes — reminders keep going.' },
      { cmd: '#task Send site photos @ops P2 1IN2D until 15-12-26', what: 'Everything together. In a group, @mention people to give each their own task.' }
    ]
  },
  {
    title: '2. What your team does — nothing to install',
    rows: [
      { cmd: 'Reply "done" to the task or a reminder', what: 'Marks the task completed.' },
      { cmd: 'React 👍', what: 'Sends the task to you for review.' },
      { cmd: 'Reply with any other text', what: 'Saved as an update on that task.' },
      { cmd: '#report Weekly Sales Report', what: 'Submits a recurring report (text, photo or PDF) you set up in Report Tracker.' }
    ]
  },
  {
    title: '3. Your commands — send these in your own chat ("Message yourself")',
    rows: [
      { cmd: '/help', what: 'The full command list on WhatsApp.' },
      { cmd: '/status Priya', what: 'Tasks matching a name or task. Add pending | completed | review, @category, or from dd-mm-yy to dd-mm-yy.' },
      { cmd: '/report weekly', what: 'PDF report. Also daily | monthly, a status, @category, a name, or from dd-mm-yy to dd-mm-yy.' },
      { cmd: '/complete 42', what: 'Mark task #42 completed.' },
      { cmd: '/remind 42 2TAD until 30-11-26', what: 'Change reminders: N TAD, 1IN N D, or /remind 42 stop.' },
      { cmd: '/recur 42 every 7 days at 09:00', what: 'Recreate the task automatically after it’s completed. /recur 42 off to stop.' },
      { cmd: '/priority 42 P1', what: 'Change a task’s priority.' },
      { cmd: '/category 42 @acc', what: 'Change a task’s category.' },
      { cmd: '/chat 42', what: 'Everything said about task #42.' },
      { cmd: '/summary 42 [dd-mm-yy]', what: 'Chat log by task id or name, optionally for one day.' }
    ]
  },
  {
    title: '4. Repeating messages',
    rows: [
      { cmd: 'Team standup at 10 sharp #sced', what: 'Sends this message every day.' },
      { cmd: 'Pay rent #sced 1IN30D till 31-12-26', what: 'Every 30 days, until a date. Manage them under Recurring Reminders.' }
    ]
  },
  {
    title: '5. AI assistant — start a message with @ai',
    intro: 'In your own chat, ask in plain language. In an employee’s chat or group, @ai turns your sentence into a task.',
    rows: [
      { cmd: '@ai how many tasks are waiting for review?', what: 'Answers from your live task data.' },
      { cmd: '@ai who has the most overdue tasks this week?', what: 'Performance and overdue analysis.' },
      { cmd: '@ai assign Priya "send the GST invoice" P1 due Monday, remind twice a day', what: 'Creates and sends the task for you.' },
      { cmd: '@ai push #42 to next Friday and make it P2', what: 'Updates an existing task.' }
    ]
  }
]

export function commandGuideEmail(name: string): EmailContent {
  const sectionsHtml = GUIDE.map(
    (section) => `<h2 style="font-size:17px;margin:26px 0 6px;color:${BRAND};">${esc(section.title)}</h2>
${section.intro ? `<p style="margin:0 0 10px;color:${MUTED};">${esc(section.intro)}</p>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3ebe8;border-radius:8px;border-collapse:separate;">
${section.rows
  .map(
    (r, i) => `<tr><td style="padding:10px 12px;${i ? 'border-top:1px solid #e3ebe8;' : ''}vertical-align:top;width:46%;">${code(r.cmd)}</td>
<td style="padding:10px 12px;${i ? 'border-top:1px solid #e3ebe8;' : ''}vertical-align:top;font-size:14px;">${esc(r.what)}</td></tr>`
  )
  .join('')}
</table>`
  ).join('')

  const html = layout(
    'Your TaskChat command guide',
    `<h1 style="font-size:22px;margin:0 0 12px;">Your TaskChat command guide</h1>
<p>Hi ${esc(name)}, here’s everything you can do from WhatsApp. Keep this email handy — and message yourself ${code('/help')} any time for the same list on your phone.</p>
${sectionsHtml}
<p style="margin-top:24px;"><b>Tips</b></p>
<ul style="margin:0;padding-left:20px;">
<li>Get a task’s #id from ${code('/status')} — every task command uses it.</li>
<li>Dates are always dd-mm-yy, e.g. 30-11-26.</li>
<li>Prefer clicking? Everything here is also in the web app: <a href="${loginUrl()}" style="color:${ACCENT};">${loginUrl()}</a></li>
</ul>`
  )

  const text = `YOUR TASKCHAT COMMAND GUIDE

Hi ${name}, here's everything you can do from WhatsApp. Message yourself /help any time for the same list.

${GUIDE.map((s) => `${s.title.toUpperCase()}\n${s.intro ? `${s.intro}\n` : ''}${s.rows.map((r) => `  ${r.cmd}\n      ${r.what}`).join('\n')}`).join('\n\n')}

TIPS
- Get a task's #id from /status — every task command uses it.
- Dates are always dd-mm-yy, e.g. 30-11-26.
- Everything is also in the web app: ${loginUrl()}`

  return { subject: 'Your TaskChat command guide', html, text }
}

// ---------------------------------------------------------------------------

export function passwordOtpEmail(name: string, otp: string, validMinutes: number): EmailContent {
  const html = layout(
    'Your password reset code',
    `<h1 style="font-size:22px;margin:0 0 12px;">Reset your password</h1>
<p>Hi ${esc(name)}, use this code to reset your TaskChat password:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:8px;margin:18px 0;color:${BRAND};">${otp}</p>
<p>The code expires in ${validMinutes} minutes and can only be used once. Enter it on the
<a href="${forgotUrl()}" style="color:${ACCENT};">reset password page</a>.</p>
<p style="color:${MUTED};font-size:13px;">Didn’t ask for this? You can ignore this email — your password stays the same. Never share this code with anyone, including TaskChat staff.</p>`
  )
  const text = `Reset your TaskChat password

Hi ${name}, your password reset code is: ${otp}

It expires in ${validMinutes} minutes and can only be used once. Enter it at ${forgotUrl()}

Didn't ask for this? Ignore this email — your password stays the same. Never share this code with anyone.`
  return { subject: `${otp} is your TaskChat password reset code`, html, text }
}

export function passwordChangedEmail(name: string): EmailContent {
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
  const html = layout(
    'Your password was changed',
    `<h1 style="font-size:22px;margin:0 0 12px;">Your password was changed</h1>
<p>Hi ${esc(name)}, the password for your TaskChat account was changed on ${when} (IST).</p>
${button(loginUrl(), 'Log in to TaskChat')}
<p style="color:${MUTED};font-size:13px;">If this wasn’t you, reset your password right away at <a href="${forgotUrl()}" style="color:${ACCENT};">${forgotUrl()}</a> and contact us.</p>`
  )
  const text = `Your TaskChat password was changed on ${when} (IST).

Log in: ${loginUrl()}
If this wasn't you, reset your password at ${forgotUrl()} and contact us right away.`
  return { subject: 'Your TaskChat password was changed', html, text }
}

// ---------------------------------------------------------------------------

export interface SignupAlertInput {
  name: string
  business: string
  email: string
  phone: string
  teamSize: string
  planInterest: string | null
  organizationId: number
  trialEndsAt: Date
  ip: string | null
}

export function signupAlertEmail(input: SignupAlertInput): EmailContent {
  const rows: [string, string][] = [
    ['Name', input.name],
    ['Business', input.business],
    ['Email', input.email],
    ['WhatsApp', `+${input.phone}`],
    ['Team size', input.teamSize],
    ['Plan interest', input.planInterest ?? '—'],
    ['Trial ends', formatEmailDate(input.trialEndsAt)],
    ['Organization ID', String(input.organizationId)],
    ['Source', 'taskchat.in signup'],
    ['IP', input.ip ?? '—']
  ]
  const html = layout(
    'New trial signup',
    `<h1 style="font-size:20px;margin:0 0 12px;">New free-trial signup</h1>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;">
${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:${MUTED};">${k}</td><td style="padding:4px 0;"><b>${esc(v)}</b></td></tr>`).join('')}
</table>
<p style="margin-top:16px;"><a href="https://wa.me/${input.phone}" style="color:${ACCENT};">Message them on WhatsApp</a></p>`
  )
  const text = `New free-trial signup\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nWhatsApp: https://wa.me/${input.phone}`
  return { subject: `New trial: ${input.business} (${input.teamSize})`, html, text }
}

// ---------------------------------------------------------------------------
// Contact form (modules/signup → POST /public/contact)

export function contactAckEmail(name: string, message: string | null): EmailContent {
  const signupUrl = 'https://taskchat.in/signup'
  const quoted = message
    ? `<p style="margin:16px 0 4px;color:${MUTED};font-size:13px;">Your message:</p>
<blockquote style="margin:0;padding:10px 14px;border-left:3px solid #d6e7e2;background:#f8faf9;color:${INK};white-space:pre-wrap;">${esc(message)}</blockquote>`
    : ''
  const html = layout(
    'Thanks for getting in touch',
    `<h1 style="font-size:22px;margin:0 0 12px;">Thanks for your interest, ${esc(name)}!</h1>
<p>We’ve received your message and someone from the TaskChat team will get back to you shortly — usually within one working day, on WhatsApp or by email.</p>
${quoted}
<p style="margin-top:20px;">Want to see it in action right away? You can start a <b>7-day free trial</b> — no card needed, and you can send your first task on WhatsApp in about 5 minutes.</p>
${button(signupUrl, 'Start a free trial')}
<p>Talk soon,<br>The TaskChat team</p>`
  )
  const text = `Thanks for your interest, ${name}!

We've received your message and someone from the TaskChat team will get back to you shortly — usually within one working day, on WhatsApp or by email.
${message ? `\nYour message:\n${message}\n` : ''}
Want to see it in action right away? Start a 7-day free trial (no card needed): ${signupUrl}

The TaskChat team
Questions? Reply to this email or WhatsApp us on ${env.SUPPORT_WHATSAPP}.`
  return { subject: 'Thanks for contacting TaskChat — we’ll be in touch soon', html, text }
}

export interface ContactAlertInput {
  leadId: number
  name: string
  business: string
  email: string
  phone: string
  teamSize: string | null
  message: string | null
  topic: string | null
  plan: string | null
  ip: string | null
}

export function contactAlertEmail(input: ContactAlertInput): EmailContent {
  const rows: [string, string][] = [
    ['Name', input.name],
    ['Business', input.business],
    ['Email', input.email],
    ['WhatsApp', `+${input.phone}`],
    ['Team size', input.teamSize ?? '—'],
    ['Topic', input.topic ?? '—'],
    ['Plan', input.plan ?? '—'],
    ['Lead #', String(input.leadId)],
    ['IP', input.ip ?? '—']
  ]
  const html = layout(
    'New contact-form enquiry',
    `<h1 style="font-size:20px;margin:0 0 12px;">New enquiry from the website</h1>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;">
${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:${MUTED};">${k}</td><td style="padding:4px 0;"><b>${esc(v)}</b></td></tr>`).join('')}
</table>
${input.message ? `<p style="margin:16px 0 4px;color:${MUTED};">Message</p><blockquote style="margin:0;padding:10px 14px;border-left:3px solid #d6e7e2;background:#f8faf9;white-space:pre-wrap;">${esc(input.message)}</blockquote>` : ''}
<p style="margin-top:16px;"><a href="https://wa.me/${input.phone}" style="color:${ACCENT};">Message them on WhatsApp</a> · reply to this email to answer them directly.</p>`
  )
  const text = `New enquiry from the website\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}${input.message ? `\n\nMessage:\n${input.message}` : ''}\n\nWhatsApp: https://wa.me/${input.phone}`
  return { subject: `New enquiry: ${input.business}${input.topic === 'enterprise' ? ' (Enterprise)' : ''}`, html, text }
}
