import { expect, test, type Page } from "@playwright/test"
import { openPhase } from "./api"

// Sandbox: the adjudicator inside a game. It starts from the game's
// position with the player's own drafts, keeps its state across tabs, and never
// touches the real orders.

const PLAYERS = ["Austria", "England", "France", "Germany", "Italy", "Russia", "Turkey"]

type Unit = { power: string; type: "A" | "F"; location: { province: string; coast?: string } }

/** Create a 7-player game from a custom position and join it as England on this page. */
async function joinAsEngland(page: Page, name: string, season: "spring" | "fall", units: Unit[], owners: Record<string, string>): Promise<string> {
  const created = await page.request.post("/api/games", {
    data: { name, playerCount: 7, participants: PLAYERS.map((n, seat) => ({ name: n, seat, isGameMaster: seat === 0 })), custom: { year: 1901, season, units, owners } },
  })
  expect(created.ok()).toBe(true)
  const { code } = await created.json()
  const view = await (await page.request.get(`/api/games/${code}`)).json()
  const england = view.participants.find((p: { name: string }) => p.name === "England")
  const { url } = await (await page.request.post(`/api/games/${code}/participants/${england.id}/link`, { data: {} })).json()
  await page.goto(url)
  await expect(page).toHaveURL(new RegExp(`/g/${code}$`))
  return code
}

/** Units in the sandbox, e.g. "f nwy", from each unit's button ("F Norway (Nwy): holds"). */
async function sandboxUnits(page: Page): Promise<string[]> {
  const labels = await page.getByTestId("sandbox").getByRole("button", { name: /^[AF] .+ \(\S+\): / }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""))
  return labels.map((l) => l.replace(/^([AF]) .* \((\S+)\): .*$/, "$1 $2").toLowerCase()).sort()
}

/** Units on the game's board right now, in the same form. */
async function gameUnits(page: Page, code: string): Promise<string[]> {
  const v = await (await page.request.get(`/api/games/${code}`)).json()
  return (v.state.units as Unit[]).map((u) => `${u.type} ${u.location.province}${u.location.coast ? "/" + u.location.coast : ""}`.toLowerCase()).sort()
}

test("a player tries orders in the sandbox without submitting anything", async ({ page }) => {
  const code = await joinAsEngland(
    page,
    "Sandbox",
    "spring",
    [
      { power: "ENG", type: "F", location: { province: "nth" } },
      { power: "GER", type: "F", location: { province: "hel" } },
    ],
    { lon: "ENG", kie: "GER" },
  )
  const draft = [{ kind: "move", unit: "nth", to: { province: "hel" } }]
  expect((await page.request.put(`/api/games/${code}/orders`, { data: { phaseId: await openPhase(page.request, code), power: "ENG", orders: draft } })).ok()).toBe(true)
  await page.reload()
  const tab = (name: string) => page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name, exact: true })

  // Opens on the game position with England's drafted move.
  await tab("Sandbox").click()
  await expect(page.getByRole("heading", { name: "Sandbox" })).toBeVisible()
  await expect(page.getByText(/with your drafted orders/)).toBeVisible()
  await expect(page.getByRole("button", { name: /^F North Sea \(Nth\): Move to Helgoland Bight/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /^F Helgoland Bight \(Hel\): holds/ })).toBeVisible()
  await expect(page.getByText("Can reach: North Sea (Nth), Denmark (Den), Holland (Hol), Kiel (Kie)")).toBeVisible()

  // Units only change through orders, and the season only by adjudicating:
  // no unit or power editing, no year or season controls.
  const sandbox = page.getByTestId("sandbox")
  await expect(sandbox.getByText("Spring 1901", { exact: true })).toBeVisible()
  await expect(sandbox.getByRole("textbox", { name: "Year" })).toHaveCount(0)
  await expect(sandbox.getByRole("group", { name: "Season" })).toHaveCount(0)
  await expect(sandbox.getByRole("button", { name: /Add a .* unit|Add power|^Remove / })).toHaveCount(0)

  // Adjudicate: one fleet can't dislodge another without support, so it bounces.
  await page.getByRole("button", { name: "Adjudicate Sandbox Spring 1901" }).click()
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible()
  await expect(page.getByText("F Nth - Hel")).toBeVisible()

  // Switching tabs keeps the result.
  await tab("Orders").click()
  await expect(page.getByRole("heading", { name: "Results" })).toBeHidden()
  await tab("Sandbox").click()
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible()

  // Continuing from the result is the only way on to the next season.
  await page.getByRole("button", { name: "Continue to Fall 1901" }).click()
  await expect(page.getByRole("button", { name: "Adjudicate Sandbox Fall 1901" })).toBeVisible()
  await expect(sandbox.getByText("Fall 1901", { exact: true })).toBeVisible()

  // Reset board goes back to the game's position, season and drafted orders.
  await page.getByRole("button", { name: "Reset board" }).click()
  await expect(page.getByRole("button", { name: "Adjudicate Sandbox Spring 1901" })).toBeVisible()
  await expect(page.getByRole("button", { name: /^F North Sea \(Nth\): Move to Helgoland Bight/ })).toBeVisible()

  // Clear orders removes the orders but keeps every unit.
  await page.getByRole("button", { name: "Clear orders" }).click()
  await expect(page.getByRole("button", { name: /^F North Sea \(Nth\): holds/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /^F Helgoland Bight \(Hel\): holds/ })).toBeVisible()
  await expect(page.getByRole("button", { name: "Clear orders" })).toBeDisabled()

  // Nothing was submitted and the real draft is unchanged.
  const after = await (await page.request.get(`/api/games/${code}`)).json()
  expect(after.phase.label).toBe("Spring 1901 · Orders")
  expect(after.myOrders).toEqual([{ power: "ENG", status: "draft", orders: draft }])
})

test("the sandbox starts from the game's latest position, and follows it into the next phase", async ({ page }) => {
  const code = await joinAsEngland(
    page,
    "Sandbox follows",
    "spring",
    [
      { power: "ENG", type: "F", location: { province: "nth" } },
      { power: "ENG", type: "F", location: { province: "eng" } },
      { power: "ENG", type: "A", location: { province: "yor" } },
      { power: "ENG", type: "F", location: { province: "stp", coast: "nc" } },
    ],
    { lon: "ENG", edi: "ENG", lvp: "ENG", stp: "ENG" },
  )
  const tab = (name: string) => page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name, exact: true })

  // Open the sandbox: exactly the game's units, including the fleet's coast.
  await tab("Sandbox").click()
  await expect(page.getByRole("button", { name: "Adjudicate Sandbox Spring 1901" })).toBeVisible()
  expect(await sandboxUnits(page)).toEqual(["a yor", "f eng", "f nth", "f stp/nc"])
  expect(await sandboxUnits(page)).toEqual(await gameUnits(page, code))

  // The turn is played (England is the only power with units) while the sandbox is open.
  const orders = [
    { kind: "move", unit: "nth", to: { province: "nwy" } },
    { kind: "move", unit: "eng", to: { province: "bel" } },
    { kind: "move", unit: "yor", to: { province: "wal" } },
  ]
  expect((await page.request.put(`/api/games/${code}/orders`, { data: { phaseId: await openPhase(page.request, code), power: "ENG", orders } })).ok()).toBe(true)
  expect((await page.request.post(`/api/games/${code}/submit`, { data: { phaseId: await openPhase(page.request, code), requestId: "spring" } })).ok()).toBe(true)

  // Without a reload, the sandbox resets to the new position for Fall.
  await expect(page.getByRole("button", { name: "Adjudicate Sandbox Fall 1901" })).toBeVisible({ timeout: 10_000 })
  expect(await sandboxUnits(page)).toEqual(["a wal", "f bel", "f nwy", "f stp/nc"])
  expect(await sandboxUnits(page)).toEqual(await gameUnits(page, code))
})

test("the sandbox plays a full turn through orders: movement, a retreat, then a Winter build", async ({ page }) => {
  // Fall 1901. Germany can dislodge France from Burgundy; France keeps one center
  // (Paris), so after retreating it has nothing to adjust, while Germany (three
  // centers, two units) gets one build. England is the player and has no units.
  const code = await joinAsEngland(
    page,
    "Sandbox turn",
    "fall",
    [
      { power: "GER", type: "A", location: { province: "mun" } },
      { power: "GER", type: "A", location: { province: "ruh" } },
      { power: "FRA", type: "A", location: { province: "bur" } },
    ],
    { kie: "GER", ber: "GER", mun: "GER", par: "FRA" },
  )
  const tab = (name: string) => page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name, exact: true })
  const sheet = page.getByRole("dialog")
  await tab("Sandbox").click()
  await expect(page.getByRole("button", { name: "Adjudicate Sandbox Fall 1901" })).toBeVisible()

  // Movement: any power's units take orders. Munich attacks Burgundy with support from Ruhr.
  await page.getByRole("button", { name: /^A Munich \(Mun\): holds/ }).click()
  await sheet.getByRole("button", { name: /^Move/ }).click()
  await sheet.getByRole("button", { name: /^Burgundy/ }).click()
  await page.getByRole("button", { name: /^A Ruhr \(Ruh\): holds/ }).click()
  await sheet.getByRole("button", { name: /^Support/ }).click()
  await sheet.getByRole("button", { name: /^Army in Munich/ }).click()
  await sheet.getByRole("button", { name: /^Move to Burgundy/ }).click()
  await expect(page.getByRole("button", { name: /^A Ruhr \(Ruh\): Support the army in Munich into Burgundy/ })).toBeVisible()
  await page.getByRole("button", { name: "Adjudicate Sandbox Fall 1901" }).click()
  await expect(page.getByText("A Mun - Bur", { exact: true })).toBeVisible()

  // Retreats: France's dislodged army goes to Paris.
  await page.getByRole("button", { name: "Continue to Fall 1901 retreats" }).click()
  await expect(page.getByText("Choose where it retreats, or disband it.")).toBeVisible()
  await page.getByRole("button", { name: "Retreat to Paris" }).click()
  await page.getByRole("button", { name: "Adjudicate Sandbox Fall 1901 retreats" }).click()
  await expect(page.getByText("A Bur R Paris", { exact: true })).toBeVisible()

  // Winter: Germany builds a fleet in Kiel.
  await page.getByRole("button", { name: "Continue to Winter 1901" }).click()
  await expect(page.getByText("Germany may build 1 unit")).toBeVisible()
  await expect(page.getByText(/France (may build|must disband)/)).toHaveCount(0)
  await page.getByRole("group", { name: "Build in Kiel" }).getByRole("button", { name: "Fleet" }).click()
  await page.getByRole("button", { name: "Adjudicate Sandbox Winter 1901" }).click()
  await expect(page.getByText("Build F Kie", { exact: true })).toBeVisible()

  // Spring 1902: the new fleet is in the sandbox, ready for orders.
  await page.getByRole("button", { name: "Continue to Spring 1902" }).click()
  await expect(page.getByRole("button", { name: "Adjudicate Sandbox Spring 1902" })).toBeVisible()
  expect(await sandboxUnits(page)).toEqual(["a bur", "a par", "a ruh", "f kie"])

  // The real game hasn't moved.
  expect(await gameUnits(page, code)).toEqual(["a bur", "a mun", "a ruh"])
  expect((await (await page.request.get(`/api/games/${code}`)).json()).phase.label).toBe("Fall 1901 · Orders")
})
