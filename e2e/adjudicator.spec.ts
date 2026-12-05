import { expect, test, type Page } from "@playwright/test"

async function addPower(page: Page, name: string) {
  await page.getByRole("button", { name: "+ Add power" }).click()
  await page.getByRole("dialog", { name: "Add a power" }).getByRole("button", { name }).click()
}

async function addUnit(page: Page, power: string, provinceId: string, kind: string) {
  await page.getByRole("button", { name: `Add a ${power} unit` }).click()
  const sheet = page.getByRole("dialog", { name: `Add a ${power} unit` })
  await sheet.getByRole("combobox", { name: "Province" }).selectOption(provinceId)
  await sheet.getByRole("button", { name: new RegExp(`^${kind}`) }).click()
}

test("adjudicates a standalone position and explains the result", async ({ page }) => {
  await page.goto("/adjudicate")
  await expect(page.getByRole("heading", { name: "Adjudicator" })).toBeVisible()

  // Year and season.
  await page.getByRole("textbox", { name: "Year" }).fill("1903")
  await page.getByRole("button", { name: "Fall" }).click()

  // Powers and units.
  await addPower(page, "France")
  await addUnit(page, "France", "par", "Army")
  await addUnit(page, "France", "mar", "Army")
  await addPower(page, "Germany")
  await addUnit(page, "Germany", "bur", "Army")
  await expect(page.getByRole("button", { name: /^A Burgundy \(Bur\): holds/ })).toBeVisible()

  // Orders: Paris attacks Burgundy, supported by Marseilles. Germany holds.
  await page.getByRole("button", { name: /^A Paris \(Par\):/ }).click()
  await page.getByRole("button", { name: /^Move/ }).click()
  await page.getByRole("button", { name: /^Burgundy/ }).click()
  await expect(page.getByRole("button", { name: /^A Paris \(Par\): Move to Burgundy/ })).toBeVisible()
  await page.getByRole("button", { name: /^A Marseilles \(Mar\):/ }).click()
  await page.getByRole("button", { name: /^Support/ }).click()
  await page.getByRole("button", { name: "Army in Paris (France)" }).click()
  await page.getByRole("button", { name: /^Move to Burgundy/ }).click()
  await expect(page.getByRole("button", { name: /^A Marseilles \(Mar\): Support the army in Paris into Burgundy/ })).toBeVisible()

  // The link holds the scenario: reload and everything is still there.
  expect(new URL(page.url()).hash.length).toBeGreaterThan(10)
  await page.reload()
  await expect(page.getByRole("button", { name: /^A Paris \(Par\): Move to Burgundy/ })).toBeVisible()
  await expect(page.getByRole("textbox", { name: "Year" })).toHaveValue("1903")

  // Adjudicate.
  await page.getByRole("button", { name: "Adjudicate Fall 1903" }).click()
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible()
  await expect(page.getByText(/Germany's A Burgundy \(Bur\): retreat to/)).toBeVisible()
  await page.getByText("A Par - Bur", { exact: true }).click()
  await expect(page.getByText(/Attack strength 2 \(A Par \+ support from A Mar\)/)).toBeVisible()
  await expect(page.getByText(/A Bur is dislodged/)).toBeVisible()

  // Germany's army must retreat: continue to the retreats and send it to Ruhr.
  await page.getByRole("button", { name: "Continue to Fall 1903 retreats" }).click()
  await expect(page.getByRole("heading", { name: "Retreats" })).toBeVisible()
  await page.getByRole("button", { name: /^Retreat to Ruhr/ }).click()
  await page.getByRole("button", { name: "Adjudicate Fall 1903 retreats" }).click()
  await expect(page.getByText("A Bur R Ruhr")).toBeVisible()

  // France keeps Paris and Marseilles; Germany ends the year with no centers, so it disbands in Winter.
  await page.getByRole("button", { name: "Continue to Winter 1903" }).click()
  await expect(page.getByRole("list", { name: /^Supply centers: .*France 2, Germany 0/ })).toBeVisible()
  await expect(page.getByText("Germany must disband 1 unit")).toBeVisible()
  await page.getByRole("button", { name: /^Army in Ruhr/ }).click()
  await page.getByRole("button", { name: "Adjudicate Winter 1903" }).click()
  await expect(page.getByText("Disband A Ruh")).toBeVisible()

  // Spring 1904: France in Burgundy, the German army gone.
  await page.getByRole("button", { name: "Continue to Spring 1904" }).click()
  await expect(page.getByRole("button", { name: "Adjudicate Spring 1904" })).toBeVisible()
  await expect(page.getByRole("button", { name: /^A Burgundy \(Bur\): holds/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /^A Paris \(Par\):/ })).toHaveCount(0)
  await expect(page.getByText("No units yet.")).toBeVisible() // Germany's card is now empty
})

test("starts at Winter to try builds, with supply-center owners in the link", async ({ page }) => {
  await page.goto("/adjudicate")
  await page.getByRole("textbox", { name: "Year" }).fill("1902")
  await page.getByRole("button", { name: "Winter" }).click()
  await addPower(page, "France")
  await addUnit(page, "France", "par", "Army") // a unit on an unowned center claims it
  await expect(page.getByText("nobody builds or disbands")).toBeVisible()

  // Give France Brest and Marseilles as well: two builds, as Paris is occupied.
  await page.getByRole("button", { name: "Supply center owners" }).click()
  const owners = page.getByRole("dialog", { name: "Supply center owners" })
  await expect(owners.getByRole("combobox", { name: "Owner of Paris" })).toHaveValue("FRA")
  await owners.getByRole("combobox", { name: "Owner of Brest" }).selectOption("FRA")
  await owners.getByRole("combobox", { name: "Owner of Marseilles" }).selectOption("FRA")
  await owners.getByRole("button", { name: "Done" }).click()
  await expect(page.getByText("France may build 2 units")).toBeVisible()
  await page.getByRole("group", { name: "Build in Brest" }).getByRole("button", { name: "Fleet" }).click()
  await page.getByRole("group", { name: "Build in Marseilles" }).getByRole("button", { name: "Army" }).click()
  await expect(page.getByText("2 of 2 chosen")).toBeVisible()

  // The link holds the owners and the builds.
  await page.reload()
  await expect(page.getByRole("list", { name: /^Supply centers: .*France 3,/ })).toBeVisible()
  await expect(page.getByText("2 of 2 chosen")).toBeVisible()

  await page.getByRole("button", { name: "Adjudicate Winter 1902" }).click()
  await expect(page.getByText("Build F Bre")).toBeVisible()
  await expect(page.getByText("Build A Mar")).toBeVisible()
  await page.getByRole("button", { name: "Continue to Spring 1903" }).click()
  await expect(page.getByRole("button", { name: /^F Brest \(Bre\): holds/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /^A Marseilles \(Mar\): holds/ })).toBeVisible()
})

test("opens a link made before supply-center ownership", async ({ page }) => {
  // France attacks Burgundy in Fall 1903, from the first version of the adjudicator.
  const old =
    "eyJ5IjoxOTAzLCJzIjoiZiIsInAiOlsiRlJBIiwiR0VSIl0sInUiOlsiRlJBOkE6cGFyIiwiRlJBOkE6bWFyIiwiR0VSOkE6YnVyIl0sIm8iOlt7ImtpbmQiOiJtb3ZlIiwidW5pdCI6InBhciIsInRvIjp7InByb3ZpbmNlIjoiYnVyIn19LHsia2luZCI6InN1cHBvcnQtbW92ZSIsInVuaXQiOiJtYXIiLCJmcm9tIjoicGFyIiwidG8iOiJidXIifV19"
  await page.goto("/adjudicate#" + old)
  await expect(page.getByRole("button", { name: /^A Paris \(Par\): Move to Burgundy/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /^A Marseilles \(Mar\): Support the army in Paris into Burgundy/ })).toBeVisible()
  // Centers go to the units standing on them.
  await expect(page.getByRole("list", { name: /^Supply centers: .*France 2, Germany 0/ })).toBeVisible()
  await expect(page.getByRole("button", { name: "Adjudicate Fall 1903" })).toBeEnabled()
})
