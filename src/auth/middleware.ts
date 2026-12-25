import type { NextFunction, Request, Response } from 'express'
import { verifyToken, type AuthTokenPayload } from './jwt.js'
import { env } from '../config/env.js'
import { getOrganizationState } from '../lib/subscription.js'

declare global {
  namespace Express {
    interface Request {
      user?: AuthTokenPayload
    }
  }
}

// SSE endpoints use a native browser EventSource, which cannot attach an
// Authorization header — those routes pass the token as `?token=` instead.
function extractToken(req: Request): string | null {
  const header = req.get('authorization')
  if (header?.startsWith('Bearer ')) {
    return header.slice('Bearer '.length)
  }
  if (typeof req.query.token === 'string') {
    return req.query.token
  }
  return null
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// Reachable even when the subscription has ended, so the app can show who's
// signed in, explain why, and let them sign out.
const ALWAYS_ALLOWED_PATHS = new Set(['/auth/me', '/auth/logout', '/subscription'])

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractToken(req)
  const payload = token ? verifyToken(token) : null

  if (!payload) {
    res.status(401).json({ error: 'Authentication required.' })
    return
  }

  req.user = payload

  // Subscription gate (lib/subscription.ts): after the trial/plan ends the
  // portal is read-only for the grace period, then closed entirely.
  if (payload.organizationId && !payload.isSuperAdmin && !ALWAYS_ALLOWED_PATHS.has(req.path)) {
    const state = await getOrganizationState(payload.organizationId)
    const contact = `Contact ${env.SUPPORT_EMAIL} or WhatsApp ${env.SUPPORT_WHATSAPP} to choose a plan.`
    if (state === 'locked') {
      res.status(402).json({ error: `Your TaskChat subscription has ended. ${contact}`, code: 'subscription_locked' })
      return
    }
    if (state === 'grace' && !SAFE_METHODS.has(req.method)) {
      res.status(402).json({ error: `Your free trial or plan has ended, so your account is read-only for now. ${contact}`, code: 'subscription_read_only' })
      return
    }
  }

  next()
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user?.isSuperAdmin) {
    res.status(403).json({ error: 'Super admin access required.' })
    return
  }

  next()
}

// Gates the Shared Access module (managing restricted employees and their
// contact grants) — a restricted user must never reach it, regardless of
// which organization they belong to.
export function requireOrgAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user?.organizationId || req.user.role === 'restricted') {
    res.status(403).json({ error: 'Admin access required.' })
    return
  }

  next()
}
