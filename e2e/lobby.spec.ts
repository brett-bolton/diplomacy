import { expect, type BrowserContext, type Page } from "@playwright/test"
import { test, type OpenContext } from "./fixtures"

// Join first: the game starts empty, everyone joins with one invite link and
// enters their name, players pick powers, the creator deals the rest and starts.

async function newPhone(openContext: OpenContext, contextOptions: Parameters<OpenContext>[0]): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await openContext(contextOptions)
  return { ctx, page: await ctx.newPage() }
}

test("people join with one invite link, pick powers, and the creator starts the game", async ({ openContext }, info) => {
  const device = info.project.use
  const cara = (await newPhone(openContext, device)).page

  // Create: players join with a link, the count is decided when we start, players pick, Cara plays.
  await cara.goto("/new")
  await expect(cara.getByRole("button", { name: "App only" })).toHaveAttribute("aria-pressed", "true")
  await cara.getByPlaceholder("Friday night").fill("E2E lobby")
  await cara.getByRole("button", { name: "Players join with a link" }).click()
  await expect(cara.getByRole("button", { name: "Decide when we start" })).toHaveAttribute("aria-pressed", "true")
  await expect(cara.getByRole("button", { name: "Players pick" })).toHaveAttribute("aria-pressed", "true")
  await cara.getByLabel("Your name").fill("Cara")
  await cara.getByRole("button", { name: "Create game" }).click()
  await expect(cara).toHaveURL(/\/g\/[A-Z0-9]{6}$/)
  const code = cara.url().split("/g/")[1]
  await expect(cara.getByRole("heading", { name: "Invite players" })).toBeVisible()
  const invite = (await cara.getByTestId("join-url").textContent())!.trim()
  expect(decodeURIComponent((await cara.getByRole("link", { name: "Text" }).getAttribute("href"))!)).toContain(invite)

  // Three phones open the same link and enter their names.
  const phones: Record<string, Page> = {}
  for (const name of ["Ben", "Dee", "Eve"]) {
    const phone = (await newPhone(openContext, device)).page
    await phone.goto(invite)
    await expect(phone.getByText("You're invited to a game of Diplomacy")).toBeVisible()
    await phone.getByLabel("Your name, as the others know you").fill(name)
    await phone.getByRole("button", { name: "Join game" }).click()
    await expect(phone).toHaveURL(new RegExp(`/g/${code}$`))
    await expect(phone.getByText("You can pick once everyone's in")).toBeVisible()
    phones[name] = phone
  }
  await expect(cara.getByText("4 joined")).toBeVisible({ timeout: 10_000 })

  // Close joining: a 4-player game (England, Austria + France, Germany + Turkey, Russia + Italy).
  await cara.getByRole("button", { name: "Close joining: 4 players" }).click()
  await expect(cara.getByText("Joining is closed: a 4-player game.")).toBeVisible()

  // Two players pick; a taken power can't be picked again.
  await phones.Ben.getByRole("button", { name: /^Austria \+ France/ }).click({ timeout: 10_000 })
  await expect(phones.Ben.getByRole("button", { name: /^Austria \+ France/ })).toHaveAttribute("aria-pressed", "true")
  await phones.Dee.getByRole("button", { name: /^England/ }).click({ timeout: 10_000 })
  await expect(phones.Dee.getByRole("button", { name: /^England/ })).toHaveAttribute("aria-pressed", "true")
  await expect(phones.Dee.getByRole("button", { name: /^Austria \+ France/ })).toContainText("Ben")

  // The creator deals the rest at random, then starts (Cara is the game master).
  await cara.getByRole("button", { name: "Deal the open powers at random" }).click()
  await expect(cara.getByRole("button", { name: "Start game" })).toBeEnabled({ timeout: 10_000 })
  await cara.getByRole("button", { name: "Start game" }).click()

  // Everyone lands on their orders with the powers from the lobby.
  await expect(cara.getByText("Your units")).toBeVisible({ timeout: 15_000 })
  await expect(cara.getByRole("button", { name: "GM", exact: true })).toBeVisible()
  for (const phone of Object.values(phones)) await expect(phone.getByText("Your units")).toBeVisible({ timeout: 15_000 })
  await expect(phones.Ben.getByText(/^Austria & France ·/i).first()).toBeVisible()
  await expect(phones.Dee.getByText(/^England ·/i).first()).toBeVisible()

  // The invite link stops working once the game has started.
  const late = (await newPhone(openContext, device)).page
  await late.goto(invite)
  await expect(late.getByText("Can't join with this link")).toBeVisible()
})
