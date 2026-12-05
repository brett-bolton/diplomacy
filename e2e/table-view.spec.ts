import { expect, test, type Page } from "@playwright/test"
import { openPhase } from "./api"

// The table view: the game on a TV in the living room while everyone plays on
// their phones. Who's still ordering, every territory named, and each turn's
// orders revealed on the map once it's adjudicated.

const PLAYERS = ["Austria", "England", "France", "Germany", "Italy", "Russia", "Turkey"]

/** Spring 1901 with only an English fleet and a French army, so England and France are the only ones ordering. */
async function twoPlayerTurn(page: Page) {
  const created = await page.request.post("/api/games", {
    data: {
      name: "Living room",
      playerCount: 7,
      participants: PLAYERS.map((name, seat) => ({ name, seat, isGameMaster: seat === 0 })),
      custom: {
        year: 1901,
        season: "spring",
        units: [
          { power: "ENG", type: "F", location: { province: "nth" } },
          { power: "FRA", type: "A", location: { province: "par" } },
        ],
        owners: { lon: "ENG", par: "FRA" },
      },
    },
  })
  expect(created.ok()).toBe(true)
  const { code } = await created.json()
  const view = await (await page.request.get(`/api/games/${code}`)).json()
  const link = async (name: string) => {
    const p = view.participants.find((x: { name: string }) => x.name === name)
    return (await (await page.request.post(`/api/games/${code}/participants/${p.id}/link`, { data: {} })).json()).url as string
  }
  return { code, englandUrl: await link("England"), franceUrl: await link("France") }
}

test("the TV shows who's still ordering, then reveals the turn on the map", async ({ page, browser }) => {
  const { code, englandUrl, franceUrl } = await twoPlayerTurn(page)
  await page.goto(englandUrl)
  await expect(page).toHaveURL(new RegExp(`/g/${code}$`))
  const franceCtx = await browser.newContext()
  const france = await franceCtx.newPage()
  await france.goto(franceUrl)
  await expect(france).toHaveURL(new RegExp(`/g/${code}$`))

  // Players' phones have no Board tab any more.
  const nav = page.getByRole("navigation", { name: "Sections" })
  await expect(nav.getByRole("button", { name: "Orders", exact: true })).toBeVisible()
  await expect(nav.getByRole("button", { name: "Board", exact: true })).toHaveCount(0)

  // The TV: a separate screen with no player signed in.
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  const tv = await tvCtx.newPage()
  await tv.goto(`/g/${code}/tv`)
  await expect(tv.getByText("Spring 1901 · Orders").filter({ visible: true })).toBeVisible()
  await expect(tv.getByText(`game ${code}`).filter({ visible: true })).toBeVisible()
  await expect(tv.getByText("Waiting on 2 of 2")).toBeVisible()
  await expect(tv.getByText("as they stand now")).toHaveCount(0)
  // Fullscreen is offered wherever the browser allows it (not iPhone Safari).
  const canFullscreen = await tv.evaluate(() => !!document.fullscreenEnabled)
  await expect(tv.getByRole("button", { name: "Fullscreen" })).toHaveCount(canFullscreen ? 1 : 0)

  // The whole view fits the TV without scrolling: the map with supply-center counts
  // under it, and the map credit in the page footer.
  expect(await tv.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(1080)
  await expect(tv.getByLabel(/^Supply centers: Austria 0, England 1, France 1/)).toBeVisible()
  await expect(tv.locator("footer")).toHaveText("Map: Martin Asal, CC BY-SA 3.0 (Wikimedia Commons), adapted")

  // Every territory is named, with its shorthand.
  const map = tv.locator('svg[aria-label="Game board"]')
  // (The name and the shorthand are separate lines, so they run together in the text.)
  await expect(map.locator("text", { hasText: "(Nth)" })).toHaveText("North Sea(Nth)")
  await expect(map.locator("text", { hasText: "(Hel)" })).toHaveText("Helgoland Bight(Hel)")
  await expect(map.locator("text", { hasText: "(StP)" })).toHaveText("St Petersburg(StP)")

  // England locks in: the TV shows England ready, never what it ordered.
  expect((await page.request.put(`/api/games/${code}/orders`, { data: { phaseId: await openPhase(page.request, code), power: "ENG", orders: [{ kind: "move", unit: "nth", to: { province: "nwy" } }] } })).ok()).toBe(true)
  expect((await page.request.post(`/api/games/${code}/submit`, { data: { phaseId: await openPhase(page.request, code), requestId: "eng" } })).ok()).toBe(true)
  await expect(tv.getByText("Waiting on 1 of 2")).toBeVisible({ timeout: 10_000 })
  await expect(tv.getByRole("status")).toHaveCount(0) // no reveal yet

  // The turns carousel starts with just the turn in progress.
  const turns = tv.getByRole("group", { name: "Turns" })
  await expect(turns.getByRole("button")).toHaveText(["Spring 1901 in progress"])

  // France locks in, the turn is adjudicated, and the TV shows its orders by itself.
  expect((await france.request.post(`/api/games/${code}/submit`, { data: { phaseId: await openPhase(france.request, code), requestId: "fra" } })).ok()).toBe(true)
  await expect(tv.getByRole("status")).toHaveText("Spring 1901 · the orders", { timeout: 10_000 })
  await expect(turns.getByRole("button")).toHaveText(["Spring 1901 orders", "Fall 1901 in progress"])
  await expect(turns.getByRole("button", { name: "Spring 1901 orders" })).toHaveAttribute("aria-pressed", "true")
  // The supply-centre count is always today's, and says so while an earlier turn is on the map.
  await expect(tv.getByText("as they stand now · 18 to win").filter({ visible: true })).toBeVisible()

  // The turn in progress (greyed out) is the live board.
  await turns.getByRole("button", { name: "Fall 1901 in progress" }).click()
  await expect(tv.getByRole("status")).toHaveCount(0)
  await expect(tv.getByText("Fall 1901 · Orders").filter({ visible: true })).toBeVisible()
  await expect(tv.getByText("Waiting on 2 of 2")).toBeVisible()
  await expect(tv.getByText("as they stand now")).toHaveCount(0)

  // Any past turn can be picked again, by tapping it or with the arrow keys.
  await tv.keyboard.press("ArrowLeft")
  await expect(tv.getByRole("status")).toHaveText("Spring 1901 · the orders")
  await tv.getByRole("button", { name: "Later turn" }).click()
  await expect(tv.getByRole("status")).toHaveCount(0)
  await turns.getByRole("button", { name: "Spring 1901 orders" }).click()
  await expect(tv.getByRole("status")).toHaveText("Spring 1901 · the orders")

  await tvCtx.close()
  await franceCtx.close()
})

test("spectators get the same view on their Board tab", async ({ page, browser }) => {
  const { code } = await twoPlayerTurn(page)
  const ctx = await browser.newContext()
  const spectator = await ctx.newPage()
  await spectator.goto(`/g/${code}`)
  await expect(spectator.getByText("You're watching.")).toBeVisible()
  await expect(spectator.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Board", exact: true })).toHaveAttribute("aria-current", "page")
  await expect(spectator.getByText("Waiting on 2 of 2")).toBeVisible()
  await expect(spectator.getByLabel(/^Supply centers: Austria 0, England 1, France 1/)).toBeVisible()
  // A phone opens the map with shorthand labels, the largest that fit. Zoomed in, it names every territory like the TV.
  const map = spectator.locator('svg[aria-label="Game board"]')
  await expect(map.locator("text", { hasText: /^Nth$/ })).toHaveCount(1)
  await expect(map.locator("text", { hasText: "(Nth)" })).toHaveCount(0)
  await spectator.getByRole("button", { name: "Zoom in" }).click()
  await spectator.getByRole("button", { name: "Zoom in" }).click()
  await expect(map.locator("text", { hasText: "(Nth)" })).toHaveText("North Sea(Nth)")
  await ctx.close()
})
