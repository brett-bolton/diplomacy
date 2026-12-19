import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Db } from "./db"
import { LIMITS, callerKey, countFor, hit, type Limit } from "./ratelimit"
import * as schema from "./schema"
import { setNowForTests } from "./tokens"

let db: Db

beforeEach(async () => {
  const d = drizzle(new PGlite(), { schema })
  await migrate(d, { migrationsFolder: "./drizzle" })
  db = d as unknown as Db
  setNowForTests(new Date("2026-12-17T20:00:30Z"))
})

afterEach(() => setNowForTests(undefined))

const three: Limit = { bucket: "test", max: 3, windowSeconds: 60 }

describe("rate limit", () => {
  it("lets a caller make `max` requests, then stops them", async () => {
    for (let i = 0; i < 3; i++) expect((await hit(db, three, "a")).limited).toBe(false)
    expect((await hit(db, three, "a")).limited).toBe(true)
    expect((await hit(db, three, "a")).limited).toBe(true)
  })

  it("counts each caller and each bucket on its own", async () => {
    for (let i = 0; i < 4; i++) await hit(db, three, "a")
    expect((await hit(db, three, "b")).limited).toBe(false)
    expect((await hit(db, { ...three, bucket: "other" }, "a")).limited).toBe(false)
  })

  it("tells the caller how long until the window ends", async () => {
    expect((await hit(db, three, "a")).retryAfter).toBe(30)
  })

  it("starts fresh when the window is over", async () => {
    for (let i = 0; i < 4; i++) await hit(db, three, "a")
    expect((await hit(db, three, "a")).limited).toBe(true)
    setNowForTests(new Date("2026-12-17T20:01:00Z"))
    expect((await hit(db, three, "a")).limited).toBe(false)
    expect(await countFor(db, three, "a")).toBe(1)
  })

  it("counts requests that arrive together without losing any", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => hit(db, three, "a")))
    expect(results.filter((r) => !r.limited)).toHaveLength(3)
    expect(await countFor(db, three, "a")).toBe(6)
  })

  it("is strictest where a token could be guessed or games made", () => {
    expect(LIMITS.link.max).toBeLessThan(LIMITS.write.max)
    expect(LIMITS.create.windowSeconds).toBeGreaterThan(LIMITS.write.windowSeconds)
  })
})

describe("who is calling", () => {
  const req = (headers: Record<string, string>) => new Request("https://game.example/api/games", { method: "POST", headers })

  it("uses the platform's address header, or the first forwarded address", () => {
    expect(callerKey(req({ "x-real-ip": "1.2.3.4" }))).toBe(callerKey(req({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" })))
    expect(callerKey(req({ "x-real-ip": "1.2.3.4" }))).not.toBe(callerKey(req({ "x-real-ip": "1.2.3.5" })))
  })

  it("never keeps the address itself", () => {
    expect(callerKey(req({ "x-real-ip": "1.2.3.4" }))).not.toContain("1.2.3.4")
  })

  it("puts callers with no address together instead of letting them skip the limit", () => {
    expect(callerKey(req({}))).toBe(callerKey(req({})))
  })
})
