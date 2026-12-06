import { expect } from "@playwright/test"
import { openPhase } from "./api"
import { test } from "./fixtures"

// A time limit for the whole game: chosen on the new-game form, counted down on
// every screen, and when it runs out the game ends with whoever holds the most
// supply centers as the winner.

const CLOCK = /^Game ends in \d+:\d\d(:\d\d)?$/

test("a game with a time limit counts down everywhere, then ends with the leader as the winner", async ({ openContext }, info) => {
  // The limit is real clock time. 2 minutes, not 1: opening four pages and reading the countdown on each
  // must fit inside it, with room for a cold compile.
  test.setTimeout(300_000)
  const device = info.project.use
  const creator = await (await openContext(device)).newPage()
  const name = `Limit ${Date.now()}`

  // The form: no limit unless you ask for one.
  await creator.goto("/new")
  await expect(creator.getByRole("button", { name: "No limit" })).toHaveAttribute("aria-pressed", "true")
  await expect(creator.getByText("The game runs until someone wins or a draw is recorded.")).toBeVisible()
  await creator.getByRole("button", { name: "Set a limit" }).click()
  await expect(creator.getByRole("button", { name: "3 hours" })).toHaveAttribute("aria-pressed", "true")
  await expect(creator.getByText(/The clock starts when you create the game and doesn't pause\./)).toBeVisible()

  // Any other length is typed in minutes, and the game can't be created without it.
  await creator.getByRole("button", { name: "Other" }).click()
  await creator.getByPlaceholder("Friday night").fill(name)
  await creator.getByRole("group", { name: "Number of players" }).getByRole("button", { name: "2", exact: true }).click()
  await creator.getByPlaceholder("Player name").nth(0).fill("Ann")
  await creator.getByPlaceholder("Player name").nth(1).fill("Bob")
  await creator.getByRole("button", { name: "Create game" }).click()
  // (Said twice: under the field, and beside the Create button.)
  const needed = creator.getByText("Enter the time limit in whole minutes, from 1 to 1440.")
  await expect(needed).toHaveCount(2)
  await expect(creator.getByLabel("Minutes")).toBeFocused()
  await creator.getByLabel("Minutes").fill("2")
  await expect(needed).toHaveCount(0)
  await creator.getByRole("button", { name: "Create game" }).click()
  await expect(creator).toHaveURL(/\/g\/[A-Z0-9]{6}\/admin$/)
  const code = creator.url().split("/g/")[1].split("/")[0]

  // Setup shows the clock, already running.
  const limitCard = creator.locator("div", { has: creator.getByRole("heading", { name: "Game time limit" }) }).last()
  await expect(limitCard.getByText(/^[12]:\d\d$/)).toBeVisible()
  await expect(limitCard.getByText("Set to 2 minutes when the game was created.", { exact: false })).toBeVisible()

  // Ann (England, France and Russia) joins on her phone; a TV and a spectator watch.
  await creator.getByRole("button", { name: "Invite Ann" }).click()
  const annUrl = (await creator.getByTestId("join-url").textContent())!.trim()
  await creator.getByRole("button", { name: "Close" }).click()
  const ann = await (await openContext(device)).newPage()
  await ann.goto(annUrl)
  await expect(ann).toHaveURL(new RegExp(`/g/${code}$`))
  const tv = await (await openContext({ viewport: { width: 1920, height: 1080 } })).newPage()
  await tv.goto(`/g/${code}/tv`)
  const spectator = await (await openContext(device)).newPage()
  await spectator.goto(`/g/${code}`)

  // Every screen counts the game down; the game master's tab explains it.
  await expect(ann.getByText(CLOCK)).toBeVisible()
  await expect(spectator.getByText(CLOCK)).toBeVisible()
  await expect(tv.getByText(CLOCK).filter({ visible: true })).toBeVisible()
  await ann.getByRole("button", { name: "GM", exact: true }).click()
  await expect(ann.getByRole("heading", { name: "Game time limit" })).toBeVisible()
  await expect(ann.getByText("whoever holds the most supply centers wins", { exact: false })).toBeVisible()

  const spring = await openPhase(ann.request, code)

  // Time runs out: the open phase is adjudicated and the game is over. England,
  // France and Russia start with 10 supply centers to Austria, Germany and Turkey's 9.
  const title = "Time's up: Ann wins"
  const detail = "England, France and Russia together held the most supply centers when the time limit ran out: 10."
  await expect(ann.getByText(title)).toBeVisible({ timeout: 150_000 })
  await expect(ann.getByText(detail)).toBeVisible()
  await expect(ann.getByText("Game over")).toBeVisible()
  await expect(ann.getByText(CLOCK)).toHaveCount(0)
  // The Fall that was never played is named nowhere, the browser tab included.
  await expect(ann).toHaveTitle(`Game over · ${name}`)
  await expect(ann.getByText(/Fall 1914/)).toHaveCount(0)
  await expect(spectator.getByText(title)).toBeVisible({ timeout: 15_000 })
  await expect(spectator.getByText(detail)).toBeVisible()
  await expect(tv.getByText(title)).toBeVisible({ timeout: 15_000 })
  await expect(tv.getByText(detail)).toBeVisible()
  await expect(tv.getByRole("heading", { name: "Game over" }).filter({ visible: true })).toBeVisible()
  await expect(tv.getByText(CLOCK)).toHaveCount(0)

  // The game master's tab and History say what happened.
  await expect(ann.getByText("This game had a time limit of 2 minutes.")).toBeVisible()
  await ann.getByRole("button", { name: "History", exact: true }).click()
  await expect(ann.getByText("Game time limit ran out")).toBeVisible()
  await expect(ann.getByText("Spring 1914 · Orders")).toBeVisible()
  await ann.getByRole("button", { name: "Next phase" }).click()
  await expect(ann.getByText("Final position")).toBeVisible()
  await expect(ann.getByText("The game ended on this position when its time limit ran out.")).toBeVisible()
  await expect(ann.getByText(/Fall 1914/)).toHaveCount(0)

  // Orders are closed for good, whether a phone names the phase the limit closed or the one after it.
  for (const phaseId of [spring, await openPhase(ann.request, code)]) {
    const late = await ann.request.post(`/api/games/${code}/submit`, { data: { phaseId, requestId: `late-${phaseId}` } })
    expect(late.status()).toBe(409)
    expect((await late.json()).error).toBe("The game is over.")
  }

  // The home page lists it as finished, with how it ended.
  await creator.goto("/")
  const listed = creator.getByRole("link", { name: new RegExp(name) })
  await expect(listed).toContainText("England + France + Russia won at the time limit · 1914")
})

test("a lobby says what the limit will be, and a game without one shows no game clock", async ({ page }) => {
  // Join first: the clock waits for the creator to start the game.
  const lobby = await page.request.post("/api/games", { data: { name: "Limited lobby", mode: "lobby", private: true, timeLimitMinutes: 150, creator: { name: "Cara", role: "player" } } })
  expect(lobby.ok()).toBe(true)
  await page.goto(`/g/${(await lobby.json()).code}`)
  await expect(page.getByText("This game has a time limit of 2 hours 30 minutes, counted from when it starts.")).toBeVisible()

  // No limit: nothing about a game clock on the game, the game master's tab or setup.
  const plain = await page.request.post("/api/games", {
    data: {
      name: "No limit",
      private: true,
      playerCount: 2,
      participants: [
        { name: "Ann", seat: 0, isGameMaster: true },
        { name: "Bob", seat: 1, isGameMaster: false },
      ],
      creator: { participant: 0 },
    },
  })
  expect(plain.ok()).toBe(true)
  const { code } = await plain.json()
  await page.goto(`/g/${code}`)
  await expect(page.getByText("Spring 1914 · Orders").first()).toBeVisible()
  await expect(page.getByText(/Game ends in/)).toHaveCount(0)
  await page.getByRole("button", { name: "GM", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Turn timer" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Game time limit" })).toHaveCount(0)
  await page.goto(`/g/${code}/admin`)
  await expect(page.getByRole("heading", { name: "Table view" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Game time limit" })).toHaveCount(0)

  // A time limit outside 1 minute to 24 hours is turned down.
  const bad = await page.request.post("/api/games", { data: { name: "Bad", mode: "lobby", timeLimitMinutes: 0 } })
  expect(bad.status()).toBe(400)
  expect((await bad.json()).error).toBe("Enter the time limit in whole minutes, from 1 to 1440.")
})
