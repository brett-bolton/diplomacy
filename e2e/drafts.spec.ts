import { expect, test } from "@playwright/test"

// A draft is the player's own until they lock it in. The Orders tab is rebuilt
// each time it's opened, and the polled game can be a few seconds behind a draft
// that was only just saved: a glance at another tab must not lose an order.

const PLAYERS = ["Austria", "England", "France", "Germany", "Italy", "Russia", "Turkey"]

test("an order written just before a look at another tab is still there, and in the sandbox", async ({ page }) => {
  const created = await page.request.post("/api/games", {
    data: { name: "Drafts", playerCount: 7, participants: PLAYERS.map((n, seat) => ({ name: n, seat, isGameMaster: seat === 0 })) },
  })
  expect(created.ok()).toBe(true)
  const { code } = await created.json()
  const view = await (await page.request.get(`/api/games/${code}`)).json()
  const england = view.participants.find((p: { name: string }) => p.name === "England")
  const { url } = await (await page.request.post(`/api/games/${code}/participants/${england.id}/link`, { data: {} })).json()
  await page.goto(url)
  await expect(page).toHaveURL(new RegExp(`/g/${code}$`))

  const tab = (name: string) => page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name, exact: true })
  const move = async (unit: RegExp, to: RegExp) => {
    await page.getByRole("button", { name: unit }).click()
    await page.getByRole("button", { name: /^Move/ }).click()
    await page.getByRole("button", { name: to }).click()
  }
  const saved = async () => {
    const v = await (await page.request.get(`/api/games/${code}`)).json()
    return (v.myOrders[0]?.orders ?? []).map((o: { unit: string }) => o.unit).sort()
  }

  // Write an order and look at History straight away, before the next poll.
  await move(/^F London \(Lon\):/, /North Sea/)
  await tab("History").click()
  await tab("Orders").click()
  await expect(page.getByRole("button", { name: /^F London \(Lon\): Move to North Sea/ })).toBeVisible()
  await expect.poll(saved, { timeout: 15_000 }).toEqual(["lon"])

  // The next order is saved with the first, not in place of it.
  await move(/^A Liverpool \(Lvp\):/, /Yorkshire/)
  await expect(page.getByRole("button", { name: /^F London \(Lon\): Move to North Sea/ })).toBeVisible()
  await expect.poll(saved, { timeout: 15_000 }).toEqual(["lon", "lvp"])

  // The sandbox opens with every drafted order, the one just written included.
  await move(/^F Edinburgh \(Edi\):/, /Norwegian Sea/)
  await tab("Sandbox").click()
  await expect(page.getByText(/with your drafted orders/)).toBeVisible()
  const sandbox = page.getByTestId("sandbox")
  await expect(sandbox.getByRole("button", { name: /^F Edinburgh \(Edi\): Move to Norwegian Sea/ })).toBeVisible()
  await expect(sandbox.getByRole("button", { name: /^F London \(Lon\): Move to North Sea/ })).toBeVisible()

  // Back on Orders, all three are still there, and that is what the server has.
  await tab("Orders").click()
  await expect(page.getByText("3 of 3 ordered")).toBeVisible()
  await expect.poll(saved, { timeout: 15_000 }).toEqual(["edi", "lon", "lvp"])
})
