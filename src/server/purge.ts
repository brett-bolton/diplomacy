// Deleting games nobody is using any more, so the database doesn't grow
// without end and abandoned games don't stay on the home page's list.

import { and, eq, lt, sql } from "drizzle-orm"
import type { Db } from "./db"
import { games, rateLimits } from "./schema"
import { now } from "./tokens"

const DAY = 24 * 60 * 60 * 1000

/** A lobby nobody started. */
export const LOBBY_DAYS = 14
/** A started game, finished or not, with no orders or adjudication in all that time. */
export const IDLE_GAME_DAYS = 90

export interface PurgeResult {
  lobbies: number
  idleGames: number
  rateLimits: number
}

/**
 * Delete stale games, with their players, phases and orders (those follow by
 * cascade), and counters whose window is over.
 */
export async function purgeStale(db: Db): Promise<PurgeResult> {
  const t = now().getTime()

  const lobbies = await db
    .delete(games)
    .where(and(eq(games.status, "lobby"), lt(games.createdAt, new Date(t - LOBBY_DAYS * DAY))))
    .returning({ id: games.id })

  // The last time anything happened: the game was made, a phase was adjudicated, or orders were saved.
  const lastActivity = sql`greatest(
    ${games.createdAt},
    coalesce((select max(p.adjudicated_at) from phases p where p.game_id = ${games.id}), ${games.createdAt}),
    coalesce((select max(o.updated_at) from order_sets o join phases p on p.id = o.phase_id where p.game_id = ${games.id}), ${games.createdAt})
  )`
  const idleGames = await db
    .delete(games)
    .where(and(sql`${games.status} <> 'lobby'`, sql`${lastActivity} < ${new Date(t - IDLE_GAME_DAYS * DAY).toISOString()}::timestamptz`))
    .returning({ id: games.id })

  const counters = await db.delete(rateLimits).where(lt(rateLimits.expiresAt, new Date(t))).returning({ key: rateLimits.key })

  return { lobbies: lobbies.length, idleGames: idleGames.length, rateLimits: counters.length }
}
