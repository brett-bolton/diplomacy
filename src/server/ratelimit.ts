// Rate limiting for the routes that change something. A fixed window counted
// per caller in the database, so every serverless instance shares one count.
// Reads are not limited here: the app polls them, and a flood of reads is for
// the platform firewall to stop.

import { eq, lt, sql } from "drizzle-orm"
import type { Db } from "./db"
import { rateLimits } from "./schema"
import { hashToken, now } from "./tokens"

export interface Limit {
  /** Counted apart from every other bucket. */
  bucket: string
  /** Requests allowed per caller in one window. */
  max: number
  windowSeconds: number
}

export const LIMITS = {
  /** Making a game. A household sharing one address can still set up a few. */
  create: { bucket: "create", max: 10, windowSeconds: 60 * 60 },
  /** Opening a join or manage link: the routes where someone could guess a token. */
  link: { bucket: "link", max: 30, windowSeconds: 10 * 60 },
  /** Everything else that changes a game: draft saves, submits, lobby and timer changes. */
  write: { bucket: "write", max: 300, windowSeconds: 60 },
} as const satisfies Record<string, Limit>

/**
 * A hash of who is calling. On Vercel the platform sets these headers from the
 * connection, so a client can't choose its own; behind another proxy, make
 * sure it does the same before trusting them.
 */
export function callerKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  return hashToken(req.headers.get("x-real-ip")?.trim() || forwarded || "unknown")
}

export interface Hit {
  limited: boolean
  /** Seconds until this caller's window ends. */
  retryAfter: number
}

/** Count one request from `caller` against `limit`. */
export async function hit(db: Db, limit: Limit, caller: string): Promise<Hit> {
  const windowMs = limit.windowSeconds * 1000
  const t = now().getTime()
  const start = Math.floor(t / windowMs) * windowMs
  const end = start + windowMs
  const [row] = await db
    .insert(rateLimits)
    .values({ key: `${limit.bucket}:${caller}:${start}`, count: 1, expiresAt: new Date(end) })
    .onConflictDoUpdate({ target: rateLimits.key, set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count })
  // Now and then, clear out the windows that are over.
  if (Math.random() < 0.02) await db.delete(rateLimits).where(lt(rateLimits.expiresAt, new Date(t)))
  return { limited: row.count > limit.max, retryAfter: Math.max(1, Math.ceil((end - t) / 1000)) }
}

/** Tests only: how many requests a caller has made in the current window. */
export async function countFor(db: Db, limit: Limit, caller: string): Promise<number> {
  const windowMs = limit.windowSeconds * 1000
  const start = Math.floor(now().getTime() / windowMs) * windowMs
  const [row] = await db
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(eq(rateLimits.key, `${limit.bucket}:${caller}:${start}`))
  return row?.count ?? 0
}
