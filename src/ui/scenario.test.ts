import { describe, expect, it } from "vitest"
import { STANDARD_START, homeCenters } from "@/engine/map/standard"
import { POWERS, type Power, type ProvinceId } from "@/engine/types"
import { decodeScenario, encodeScenario, ownersFromUnits, validAdjustments, type Scenario } from "./scenario"

const HOME: Record<ProvinceId, Power> = Object.fromEntries(POWERS.flatMap((p) => homeCenters(p).map((sc) => [sc, p])))

describe("scenario links", () => {
  it("round-trips a scenario through the URL", () => {
    const s: Scenario = {
      year: 1905,
      season: "fall",
      powers: ["FRA", "GER"],
      units: [
        { power: "FRA", type: "A", location: { province: "par" } },
        { power: "GER", type: "F", location: { province: "kie" } },
        { power: "FRA", type: "F", location: { province: "spa", coast: "sc" } },
      ],
      owners: { par: "FRA", kie: "GER", bel: "FRA" },
      orders: [{ kind: "move", unit: "par", to: { province: "bur" } }],
      adjustments: {},
    }
    expect(decodeScenario("#" + encodeScenario(s))).toEqual(s)
  })

  it("round-trips a Winter scenario with builds and disbands", () => {
    const s: Scenario = {
      year: 1903,
      season: "winter",
      powers: ["RUS", "TUR"],
      units: [
        { power: "TUR", type: "A", location: { province: "con" } },
        { power: "TUR", type: "A", location: { province: "bul" } },
        { power: "RUS", type: "A", location: { province: "mos" } },
      ],
      owners: { con: "TUR", stp: "RUS", mos: "RUS" },
      orders: [],
      adjustments: { RUS: [{ kind: "build", unitType: "F", at: { province: "stp", coast: "nc" } }], TUR: [{ kind: "remove", unit: "bul" }] },
    }
    expect(decodeScenario("#" + encodeScenario(s))).toEqual(s)
  })

  it("keeps a neutral center neutral even with a unit on it", () => {
    const s: Scenario = { year: 1901, season: "fall", powers: ["FRA"], units: [{ power: "FRA", type: "A", location: { province: "bel" } }], owners: {}, orders: [], adjustments: {} }
    expect(decodeScenario("#" + encodeScenario(s))?.owners).toEqual({})
  })

  it("keeps the standard opening compact, with home centers implied by the units", () => {
    const s: Scenario = { year: 1901, season: "spring", powers: [...POWERS], units: STANDARD_START, owners: HOME, orders: [], adjustments: {} }
    expect(ownersFromUnits(STANDARD_START)).toEqual(HOME)
    expect(encodeScenario(s).length).toBeLessThan(600)
    expect(decodeScenario("#" + encodeScenario(s))?.owners).toEqual(HOME)
  })

  it("opens links made before supply-center ownership: centers go to the units on them", () => {
    // A Fall 1903 link from the first version of the adjudicator.
    const old =
      "#eyJ5IjoxOTAzLCJzIjoiZiIsInAiOlsiRlJBIiwiR0VSIl0sInUiOlsiRlJBOkE6cGFyIiwiRlJBOkE6bWFyIiwiR0VSOkE6YnVyIl0sIm8iOlt7ImtpbmQiOiJtb3ZlIiwidW5pdCI6InBhciIsInRvIjp7InByb3ZpbmNlIjoiYnVyIn19LHsia2luZCI6InN1cHBvcnQtbW92ZSIsInVuaXQiOiJtYXIiLCJmcm9tIjoicGFyIiwidG8iOiJidXIifV19"
    expect(decodeScenario(old)).toEqual({
      year: 1903,
      season: "fall",
      powers: ["FRA", "GER"],
      units: [
        { power: "FRA", type: "A", location: { province: "par" } },
        { power: "FRA", type: "A", location: { province: "mar" } },
        { power: "GER", type: "A", location: { province: "bur" } },
      ],
      owners: { par: "FRA", mar: "FRA" },
      orders: [
        { kind: "move", unit: "par", to: { province: "bur" } },
        { kind: "support-move", unit: "mar", from: "par", to: "bur" },
      ],
      adjustments: {},
    })
  })

  it("adds a power that only owns centers", () => {
    const s: Scenario = { year: 1902, season: "winter", powers: [], units: [], owners: { vie: "AUS" }, orders: [], adjustments: {} }
    expect(decodeScenario("#" + encodeScenario(s))?.powers).toEqual(["AUS"])
  })

  it("ignores garbage and impossible units instead of throwing", () => {
    expect(decodeScenario("#not-base64!!")).toBeNull()
    const bad = btoa(
      JSON.stringify({
        y: 3000,
        s: "x",
        p: ["XYZ"],
        u: ["FRA:A:nth", "FRA:F:par", "FRA:A:par", "FRA:A:par"],
        o: [{ kind: "hold", unit: "zzz" }],
        w: { FRA: "par nth zzz", XYZ: "mun" },
        a: ["FRA:build:A:bre"],
      }),
    )
    expect(decodeScenario("#" + bad)).toEqual({
      year: 1901,
      season: "spring",
      powers: ["FRA"],
      units: [{ power: "FRA", type: "A", location: { province: "par" } }],
      owners: { par: "FRA" },
      orders: [],
      adjustments: {},
    })
  })
})

describe("Winter orders", () => {
  const base = { units: [{ power: "FRA" as const, type: "A" as const, location: { province: "par" } }], owners: { par: "FRA", bre: "FRA", mar: "FRA" } as Record<ProvinceId, Power> }

  it("keeps builds in free owned home centers, up to the number allowed", () => {
    const adjustments: Scenario["adjustments"] = {
      FRA: [
        { kind: "build", unitType: "F", at: { province: "bre" } },
        { kind: "build", unitType: "A", at: { province: "par" } }, // occupied
        { kind: "build", unitType: "F", at: { province: "bre" } }, // twice
        { kind: "build", unitType: "A", at: { province: "mar" } },
        { kind: "remove", unit: "par" }, // France builds this Winter
      ],
    }
    expect(validAdjustments({ ...base, adjustments })).toEqual({
      FRA: [
        { kind: "build", unitType: "F", at: { province: "bre" } },
        { kind: "build", unitType: "A", at: { province: "mar" } },
      ],
    })
  })

  it("drops orders the position no longer allows", () => {
    const adjustments: Scenario["adjustments"] = { FRA: [{ kind: "build", unitType: "F", at: { province: "bre" } }] }
    expect(validAdjustments({ ...base, owners: { par: "FRA" }, adjustments })).toEqual({})
    expect(validAdjustments({ ...base, owners: {}, adjustments: { FRA: [{ kind: "remove", unit: "mar" }, { kind: "remove", unit: "par" }] } })).toEqual({
      FRA: [{ kind: "remove", unit: "par" }],
    })
  })
})
