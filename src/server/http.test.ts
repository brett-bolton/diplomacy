import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setDbForTests, type Db } from "./db"
import { GameError } from "./games"
import { change, isSameOrigin } from "./http"
import { reportError } from "./monitoring"
import * as schema from "./schema"

vi.mock("./monitoring", () => ({ reportError: vi.fn() }))

const post = (headers: Record<string, string>) => new Request("https://game.example/api/games", { method: "POST", headers })

describe("requests from another site", () => {
  it("lets the app's own pages through", () => {
    expect(isSameOrigin(post({ "sec-fetch-site": "same-origin", origin: "https://game.example" }))).toBe(true)
    expect(isSameOrigin(post({ origin: "https://game.example" }))).toBe(true)
  })

  it("refuses a page on another site, whatever it says its origin is", () => {
    expect(isSameOrigin(post({ "sec-fetch-site": "cross-site", origin: "https://evil.example" }))).toBe(false)
    expect(isSameOrigin(post({ "sec-fetch-site": "same-site", origin: "https://other.game.example" }))).toBe(false)
    expect(isSameOrigin(post({ "sec-fetch-site": "cross-site", origin: "https://game.example" }))).toBe(false)
    expect(isSameOrigin(post({ origin: "https://evil.example" }))).toBe(false)
    expect(isSameOrigin(post({ origin: "null" }))).toBe(false)
  })

  it("lets a client that isn't a browser through: it carries no one's cookies", () => {
    expect(isSameOrigin(post({}))).toBe(true)
  })
})

describe("too many requests", () => {
  afterEach(() => setDbForTests(undefined))
  const call = (limit: { bucket: string; max: number; windowSeconds: number }, ip = "1.2.3.4") =>
    change(post({ "x-real-ip": ip }), async () => ({ done: true }), limit)

  async function useDatabase() {
    const d = drizzle(new PGlite(), { schema })
    await migrate(d, { migrationsFolder: "./drizzle" })
    setDbForTests(d as unknown as Db)
  }

  it("answers 429 with a wait once a caller is over the limit, and leaves others alone", async () => {
    await useDatabase()
    const limit = { bucket: "http-test", max: 2, windowSeconds: 3600 }
    expect((await call(limit)).status).toBe(200)
    expect((await call(limit)).status).toBe(200)
    const refused = await call(limit)
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0)
    expect(await refused.json()).toEqual({ error: "Too many requests in a short time. Wait a bit, then try again." })
    expect((await call(limit, "9.9.9.9")).status).toBe(200)
  })

  it("lets requests through when the counter can't be reached", async () => {
    setDbForTests({
      insert: () => {
        throw new Error("database down")
      },
    } as unknown as Db)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    expect((await call({ bucket: "http-test", max: 1, windowSeconds: 60 })).status).toBe(200)
    warn.mockRestore()
  })
})

describe("reporting errors", () => {
  const run = (fn: () => Promise<unknown>) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    return change(post({}), fn, { bucket: "report-test", max: 1000, windowSeconds: 60 }).finally(() => log.mockRestore())
  }

  it("reports an unexpected failure and answers with a plain 500", async () => {
    const boom = new Error("boom")
    const res = await run(async () => {
      throw boom
    })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Something went wrong. Try again." })
    expect(reportError).toHaveBeenCalledWith(boom, "route")
  })

  it("does not report the app refusing a request", async () => {
    vi.mocked(reportError).mockClear()
    const res = await run(async () => {
      throw new GameError(409, "This game is full.")
    })
    expect(res.status).toBe(409)
    expect(reportError).not.toHaveBeenCalled()
  })
})
