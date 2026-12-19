import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Db } from "./db"
import { createGame } from "./games"
import { IDLE_GAME_DAYS, LOBBY_DAYS, purgeStale } from "./purge"
import { hit, type Limit } from "./ratelimit"
import { games, orderSets, participants, phases, rateLimits } from "./schema"
import { setNowForTests } from "./tokens"

const DAY = 24 * 60 * 60 * 1000
const START = new Date("2026-09-01T12:00:00Z").getTime()
let db: Db

const at = (days: number) => setNowForTests(new Date(START + days * DAY))

beforeEach(async () => {
  const d = drizzle(new PGlite(), { schema: { games, participants, phases, orderSets, rateLimits } })
  await migrate(d, { migrationsFolder: "./drizzle" })
  db = d as unknown as Db
  at(0)
})

afterEach(() => setNowForTests(undefined))

const SEVEN = ["Austria", "England", "France", "Germany", "Italy", "Russia", "Turkey"]
// created_at comes from the database's own clock, so set it to the test's.
async function made(game: Promise<{ code: string }>) {
  const g = await game
  await db.update(games).set({ createdAt: new Date(START) }).where(eq(games.code, g.code))
  return g
}
const started = (name: string) =>
  made(createGame(db, { name, playerCount: 7, participants: SEVEN.map((n, i) => ({ name: n, seat: i, isGameMaster: i === 0 })) }))
const lobby = (name: string) => made(createGame(db, { name, mode: "lobby", playerCount: null }))
const codes = async () => (await db.select({ code: games.code }).from(games)).map((g) => g.code).sort()

describe("purging stale games", () => {
  it("keeps everything that is recent", async () => {
    await started("A")
    await lobby("B")
    at(LOBBY_DAYS - 1)
    expect(await purgeStale(db)).toMatchObject({ lobbies: 0, idleGames: 0 })
    expect(await codes()).toHaveLength(2)
  })

  it("deletes a lobby nobody started, and only after the wait", async () => {
    const { code } = await lobby("Never started")
    const keep = await started("Started")
    at(LOBBY_DAYS + 1)
    expect((await purgeStale(db)).lobbies).toBe(1)
    expect(await codes()).toEqual([keep.code])
    expect(await codes()).not.toContain(code)
  })

  it("deletes an idle started game with its players, phases and orders", async () => {
    const { code } = await started("Idle")
    const [game] = await db.select().from(games).where(eq(games.code, code))
    await db.insert(orderSets).values({ phaseId: game.currentPhaseId!, power: "england", orders: [], updatedAt: new Date(START) })
    at(IDLE_GAME_DAYS + 1)
    expect((await purgeStale(db)).idleGames).toBe(1)
    expect(await codes()).toEqual([])
    expect(await db.select().from(participants)).toHaveLength(0)
    expect(await db.select().from(phases)).toHaveLength(0)
    expect(await db.select().from(orderSets)).toHaveLength(0)
  })

  it("keeps a game that had orders saved recently, however old it is", async () => {
    const { code } = await started("Busy")
    const [game] = await db.select().from(games).where(eq(games.code, code))
    await db.insert(orderSets).values({ phaseId: game.currentPhaseId!, power: "england", orders: [], updatedAt: new Date(START + (IDLE_GAME_DAYS - 5) * DAY) })
    at(IDLE_GAME_DAYS + 1)
    expect((await purgeStale(db)).idleGames).toBe(0)
    expect(await codes()).toEqual([code])
  })

  it("keeps a game whose last phase was adjudicated recently", async () => {
    const { code } = await started("Adjudicated")
    const [game] = await db.select().from(games).where(eq(games.code, code))
    await db.update(phases).set({ adjudicatedAt: new Date(START + (IDLE_GAME_DAYS - 5) * DAY) }).where(eq(phases.id, game.currentPhaseId!))
    at(IDLE_GAME_DAYS + 1)
    expect((await purgeStale(db)).idleGames).toBe(0)
  })

  it("clears counters whose window is over", async () => {
    const limit: Limit = { bucket: "t", max: 5, windowSeconds: 60 }
    await hit(db, limit, "a")
    at(1)
    expect((await purgeStale(db)).rateLimits).toBe(1)
    expect(await db.select().from(rateLimits)).toHaveLength(0)
  })
})
