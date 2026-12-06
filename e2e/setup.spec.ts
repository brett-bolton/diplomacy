import { expect, type Page } from "@playwright/test"
import { openPhase } from "./api"
import { test } from "./fixtures"

// Running a game after it's created: taking it off the games list, opening the
// setup on another device with a manage link, the game master's share of the
// setup, and stopping a timer.

const PLAYERS = ["Austria", "England", "France", "Germany", "Italy", "Russia", "Turkey"]

/** A listed 7-player game where England (the game master) and France each have one unit. `page` is the creator. */
async function newGame(page: Page): Promise<{ code: string; englandUrl: string }> {
  const created = await page.request.post("/api/games", {
    data: {
      name: "Setup",
      playerCount: 7,
      participants: PLAYERS.map((name, seat) => ({ name, seat, isGameMaster: name === "England" })),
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
  const england = view.participants.find((p: { name: string }) => p.name === "England")
  const { url } = await (await page.request.post(`/api/games/${code}/participants/${england.id}/link`, { data: {} })).json()
  return { code, englandUrl: url }
}

const listed = async (page: Page, code: string) => ((await (await page.request.get("/api/games")).json()).games as { code: string }[]).some((g) => g.code === code)

test("the creator unlists the game and opens the setup on another device with a one-time link", async ({ page, openContext }, info) => {
  const { code } = await newGame(page)
  await page.goto(`/g/${code}/admin`)
  await expect(page.getByRole("link", { name: "‹ Home" })).toBeVisible()

  // Listed by default; the switch takes it off the home page's list.
  const listing = page.getByRole("switch", { name: "Listed on the home page" })
  await expect(listing).toHaveAttribute("aria-checked", "true")
  expect(await listed(page, code)).toBe(true)
  await listing.click()
  await expect(listing).toHaveAttribute("aria-checked", "false")
  await expect(page.getByText(/Left out of the games list/)).toBeVisible()
  expect(await listed(page, code)).toBe(false)

  // Another device can't see the setup until it opens a manage link.
  const laptop = await (await openContext(info.project.use)).newPage()
  await laptop.goto(`/g/${code}/admin`)
  await expect(laptop.getByText("Only the game's creator and its game master can see this page.")).toBeVisible()

  await page.getByRole("button", { name: "Make a link" }).click()
  const sheet = page.getByRole("dialog", { name: "Manage from another device" })
  await expect(sheet.getByText(/Only give it to someone you trust/)).toBeVisible()
  const link = (await sheet.getByTestId("join-url").textContent())!.trim()
  expect(link).toContain(`/j/${code}#manage.`)
  // The sheet takes the keyboard, and Escape closes it.
  await expect(sheet).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText("A link is out and hasn't been opened yet.")).toBeVisible({ timeout: 10_000 })

  await laptop.goto(link)
  await expect(laptop).toHaveURL(new RegExp(`/g/${code}/admin$`))
  await expect(laptop.getByRole("heading", { name: "Players" })).toBeVisible()
  await expect(laptop.getByRole("button", { name: "Invite Austria" })).toBeVisible()

  // The link worked once.
  const other = await (await openContext(info.project.use)).newPage()
  await other.goto(link)
  await expect(other.getByRole("heading", { name: "This link can't be used" })).toBeVisible()
  await expect(other.getByText(/already been used or replaced/)).toBeVisible()
})

test("the game master's phone runs the setup too, and can stop a timer; sealed orders stay on the map", async ({ page, openContext }, info) => {
  const { code, englandUrl } = await newGame(page)
  const england = await (await openContext(info.project.use)).newPage()
  await england.goto(englandUrl)
  await expect(england).toHaveURL(new RegExp(`/g/${code}$`))

  // The game master gets the link to the setup, and the page opens for them.
  await england.getByRole("link", { name: "Game setup and QR codes ›" }).click()
  await expect(england).toHaveURL(new RegExp(`/g/${code}/admin$`))
  await expect(england.getByRole("button", { name: "Invite France" })).toBeVisible()
  await england.getByRole("link", { name: "Open game" }).click()

  // Start a timer, then stop it: the phase stays open with no deadline.
  await england.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "GM", exact: true }).click()
  await england.getByRole("group", { name: "Start a timer" }).getByRole("button", { name: /^5 min/ }).click()
  await expect(england.getByText("until orders close")).toBeVisible()
  await england.getByRole("button", { name: "Stop the timer" }).click()
  await expect(england.getByText("until orders close")).toHaveCount(0)
  await expect(england.getByRole("group", { name: "Start a timer" })).toBeVisible()

  // England locks in a move; the Orders tab keeps the map, with the sealed move drawn on it.
  const phaseId = await openPhase(england.request, code)
  expect((await england.request.put(`/api/games/${code}/orders`, { data: { phaseId, power: "ENG", orders: [{ kind: "move", unit: "nth", to: { province: "hel" } }] } })).ok()).toBe(true)
  expect((await england.request.post(`/api/games/${code}/submit`, { data: { phaseId, requestId: "eng" } })).ok()).toBe(true)
  await england.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Orders", exact: true }).click()
  await expect(england.getByText("Orders locked in")).toBeVisible({ timeout: 10_000 })
  await expect(england.locator('svg[aria-label="Game board"]')).toBeVisible()
  await expect(england.getByText("F Nth - Hel", { exact: true })).toBeVisible()
  await expect(england.getByRole("link", { name: "‹ Home" })).toBeVisible()
})
