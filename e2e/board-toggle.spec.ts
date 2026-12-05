import { expect, test, type Page } from "@playwright/test"
import { openPhase } from "./api"

// Board features on/off: the choice on /new, the last-turn summary that replaces
// the checklist in app-only games, and the game master switching it back on.

const PLAYERS = ["Austria", "England", "France", "Germany", "Italy", "Russia", "Turkey"]

test("new game: app only by default, then switch board features on from setup", async ({ page }) => {
  await page.goto("/new")
  await expect(page.getByRole("button", { name: "App only" })).toHaveAttribute("aria-pressed", "true")
  // Choosing first also proves the page has hydrated before we type names.
  await page.getByRole("button", { name: "Playing on a board" }).click()
  await expect(page.getByRole("button", { name: "Playing on a board" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "App only" }).click()
  await expect(page.getByRole("button", { name: "App only" })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText(/The map in the app is the board/)).toBeVisible()
  const nameInputs = page.getByPlaceholder("Player name")
  for (let i = 0; i < 7; i++) await nameInputs.nth(i).fill(PLAYERS[i])
  await page.getByRole("button", { name: "Create game" }).click()
  await expect(page).toHaveURL(/\/g\/[A-Z0-9]{6}\/admin$/)

  const toggle = page.getByRole("switch", { name: "Playing on a physical board" })
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-checked", "true")
  await expect(page.getByText(/lists what to change on the board/)).toBeVisible()
})

/**
 * App-only game from a custom Spring 1901 position where only England has a
 * unit, so England (also the game master) is the only one who needs to order.
 */
async function englandMovesAppOnly(page: Page): Promise<string> {
  const created = await page.request.post("/api/games", {
    data: {
      name: "App only",
      playerCount: 7,
      physicalBoard: false,
      participants: PLAYERS.map((name, seat) => ({ name, seat, isGameMaster: name === "England" })),
      custom: { year: 1901, season: "spring", units: [{ power: "ENG", type: "F", location: { province: "nth" } }], owners: { lon: "ENG" } },
    },
  })
  expect(created.ok()).toBe(true)
  const { code } = await created.json()

  const view = await (await page.request.get(`/api/games/${code}`)).json()
  const england = view.participants.find((p: { name: string }) => p.name === "England")
  const { url } = await (await page.request.post(`/api/games/${code}/participants/${england.id}/link`, { data: {} })).json()
  await page.goto(url)
  await expect(page).toHaveURL(new RegExp(`/g/${code}$`))
  const draft = await page.request.put(`/api/games/${code}/orders`, { data: { phaseId: await openPhase(page.request, code), power: "ENG", orders: [{ kind: "move", unit: "nth", to: { province: "hel" } }] } })
  expect(draft.ok()).toBe(true)
  expect((await page.request.post(`/api/games/${code}/submit`, { data: { phaseId: await openPhase(page.request, code), requestId: "spring" } })).ok()).toBe(true)
  await page.reload()
  await expect(page.getByText("Fall 1901 · Orders").first()).toBeVisible()
  return code
}

test("app only: last-turn summary instead of the checklist, until the game master turns the board on", async ({ page }) => {
  const code = await englandMovesAppOnly(page)

  // The summary replaces the checklist and links to History.
  await expect(page.getByText("Last turn", { exact: true })).toBeVisible()
  await expect(page.getByText("Spring 1901 · Orders · 1 change")).toBeVisible()
  await expect(page.getByText("F Nth → Hel", { exact: true })).toBeVisible()
  await expect(page.getByText("Update the board")).toHaveCount(0)
  await page.getByRole("button", { name: /See every order and why in History/ }).click()
  await expect(page.getByRole("button", { name: "Result" })).toBeVisible()

  // The table view shows the same summary.
  const tv = await page.context().newPage()
  await tv.goto(`/g/${code}/tv`)
  await expect(tv.getByText("F Nth → Hel", { exact: true })).toBeVisible()
  await tv.close()

  // The game master turns board features on: the checklist for that turn appears instead.
  await page.getByRole("button", { name: "GM", exact: true }).click()
  const toggle = page.getByRole("switch", { name: "Playing on a physical board" })
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-checked", "true")
  await expect(page.getByText("Update the board")).toBeVisible()
  await expect(page.getByText("Move F Nth → Hel")).toBeVisible()
  await expect(page.getByText("Last turn", { exact: true })).toHaveCount(0)
})
