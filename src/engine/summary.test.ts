import { describe, expect, it } from "vitest"
import { u } from "./map/standard"
import { customGame, newGame, resolveLastPhase, resolvePhase } from "./phase"
import { turnSummary } from "./summary"

describe("last-turn summary", () => {
  it("lists moves, failed moves, a dislodgement and the automatic disband that follows", () => {
    // England takes Helgoland Bight; the German fleet has nowhere to retreat.
    // France and Germany both try for Ruhr and bounce.
    const g = customGame(7, {
      year: 1901,
      season: "spring",
      units: [u("ENG", "F", "nth"), u("ENG", "F", "den"), u("GER", "F", "hel"), u("GER", "A", "kie"), u("FRA", "A", "hol"), u("GER", "A", "mun"), u("FRA", "A", "bur")],
      owners: {},
    })
    const r = resolvePhase(
      g,
      new Map([
        ["ENG", [{ kind: "move", unit: "nth", to: { province: "hel" } }, { kind: "support-move", unit: "den", from: "nth", to: "hel" }]],
        ["GER", [{ kind: "move", unit: "mun", to: { province: "ruh" } }]],
        ["FRA", [{ kind: "move", unit: "bur", to: { province: "ruh" } }]],
      ]),
    )
    expect(r.records.map((x) => x.phase)).toEqual(["movement", "retreat"])
    const s = turnSummary(r.records)
    expect(s.items).toEqual([
      { power: "ENG", kind: "move", text: "F Nth → Hel" },
      { power: "GER", kind: "failed", text: "A Mun → Ruh failed" },
      { power: "FRA", kind: "failed", text: "A Bur → Ruh failed" },
      { power: "GER", kind: "dislodged", text: "F Hel dislodged by F Nth" },
      { power: "GER", kind: "disband", text: "F Hel disbanded (nowhere to retreat)" },
    ])
    expect(s.captured).toEqual([])
  })

  it("lists builds and centers that changed hands", () => {
    let g = newGame(7)
    g = resolvePhase(g, new Map([["FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }]]])).state
    const fall = resolvePhase(g, new Map([["FRA", [{ kind: "move", unit: "bur", to: { province: "bel" } }]]]))
    expect(turnSummary(fall.records).captured).toEqual([{ province: "bel", to: "FRA" }])
    const winter = resolvePhase(fall.state, new Map([["FRA", [{ kind: "build", unitType: "A", at: { province: "par" } }]]]))
    expect(turnSummary(winter.records).items).toEqual([{ power: "FRA", kind: "build", text: "Built A Par" }])
  })

  it("marks civil-disorder removals", () => {
    let g = customGame(7, {
      year: 1901,
      season: "fall",
      units: [u("RUS", "A", "war"), u("RUS", "F", "sev"), u("RUS", "F", "bot"), u("RUS", "A", "ukr"), u("RUS", "A", "lvn")],
      owners: { mos: "RUS", stp: "RUS", war: "RUS", sev: "RUS" },
    })
    g = resolvePhase(g, new Map()).state
    const winter = resolvePhase(g, new Map()).records
    expect(turnSummary(winter).items).toEqual([{ power: "RUS", kind: "remove", text: "Removed F Bot (civil disorder)" }])
  })

  it("says a unit had no time to retreat when the game's time limit closed its Fall", () => {
    const g = customGame(7, { year: 1901, season: "fall", units: [u("GER", "A", "pru"), u("GER", "A", "sil"), u("RUS", "A", "war")], owners: newGame(7).owners })
    const last = resolveLastPhase(g, new Map([["GER", [{ kind: "move", unit: "pru", to: { province: "war" } }, { kind: "support-move", unit: "sil", from: "pru", to: "war" }]]]))
    const s = turnSummary(last.records)
    expect(s.items).toEqual([
      { power: "GER", kind: "move", text: "A Pru → War" },
      { power: "RUS", kind: "dislodged", text: "A War dislodged by A Pru" },
      { power: "RUS", kind: "disband", text: "A War disbanded (no time left to retreat)" },
    ])
    expect(s.captured).toEqual([{ province: "war", from: "RUS", to: "GER" }])
  })

  it("is empty when every unit held", () => {
    const r = resolvePhase(newGame(7), new Map())
    expect(turnSummary(r.records)).toEqual({ items: [], captured: [] })
  })
})
