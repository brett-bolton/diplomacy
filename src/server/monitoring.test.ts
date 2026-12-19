import type { ErrorEvent } from "@sentry/nextjs"
import { describe, expect, it } from "vitest"
import { scrubEvent } from "./monitoring"

describe("what is sent to Sentry", () => {
  it("drops cookies, addresses, request bodies and the user, and keeps the rest", () => {
    const event = {
      type: undefined,
      message: "boom",
      user: { ip_address: "1.2.3.4" },
      request: {
        url: "https://game.example/api/games/K7QF2M/orders",
        method: "PUT",
        cookies: { dip_d_K7QF2M: "secret" },
        data: { orders: [] },
        query_string: "x=1",
        headers: { Cookie: "dip_c_K7QF2M=secret", "X-Forwarded-For": "1.2.3.4", "x-real-ip": "1.2.3.4", Authorization: "Bearer x", "user-agent": "test" },
      },
    } as ErrorEvent
    const out = scrubEvent(event)
    expect(out.user).toBeUndefined()
    expect(out.request).toEqual({ url: "https://game.example/api/games/K7QF2M/orders", method: "PUT", headers: { "user-agent": "test" } })
    expect(out.message).toBe("boom")
  })

  it("removes the values of a failed query from the error text, and drops breadcrumbs", () => {
    const out = scrubEvent({
      type: undefined,
      message: "Failed query: update games set invite_token = $1\nparams: SECRETTOKEN,K7QF2M",
      breadcrumbs: [{ message: "Failed query ... params: SECRETTOKEN" }],
      exception: { values: [{ type: "Error", value: "Failed query: insert into games (id) values ($1)\nparams: SECRETTOKEN" }] },
    } as ErrorEvent)
    expect(JSON.stringify(out)).not.toContain("SECRETTOKEN")
    expect(out.message).toContain("Failed query: update games set invite_token = $1")
    expect(out.exception?.values?.[0].value).toContain("insert into games")
    expect(out.breadcrumbs).toBeUndefined()
  })

  it("copes with an event that has no request", () => {
    expect(scrubEvent({ type: undefined, message: "boom" } as ErrorEvent)).toEqual({ type: undefined, message: "boom" })
  })
})
