import { describe, expect, it } from "vitest"
import { isSameOrigin } from "./http"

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
