import { describe, expect, it } from "vitest"
import { u } from "./map/standard"
import type { MovementOrder } from "./orders"
import {
  checkVictory,
  closedProvinces,
  customGame,
  newGame,
  phaseLabel,
  powersToOrder,
  resolveLastPhase,
  resolvePhase,
  seatPowers,
  timeLimitResult,
  unplayedPowers,
  type GameState,
  type PhaseOrders,
} from "./phase"
import type { Power } from "./types"
import { VARIANTS } from "./variants"

const mv = (unit: string, to: string): MovementOrder => ({ kind: "move", unit, to: { province: to } })
const orders = (entries: [Power, MovementOrder[]][]): PhaseOrders => new Map(entries)
const units = (s: GameState, power: Power) => s.units.filter((x) => x.power === power).map((x) => x.location.province).sort()

describe("new games", () => {
  it("starts Spring 1901 with 22 units and 22 owned home centers", () => {
    const g = newGame(7)
    expect(phaseLabel(g)).toBe("Spring 1901 · Orders")
    expect(g.units).toHaveLength(22)
    expect(Object.keys(g.owners)).toHaveLength(22)
    expect(powersToOrder(g)).toHaveLength(7)
  })

  it("has a setup for every player count from 2 to 7", () => {
    for (let n = 2; n <= 7; n++) {
      const v = VARIANTS[n]
      expect(v.seats).toHaveLength(n)
      const all = [...v.seats.flat(), ...v.unplayed].sort()
      expect(all, `${n} players`).toEqual(n === 2 ? ["AUS", "ENG", "FRA", "GER", "RUS", "TUR"] : ["AUS", "ENG", "FRA", "GER", "ITA", "RUS", "TUR"])
    }
  })

  it("leaves Italy (and Germany) unplayed in 6- and 5-player games", () => {
    expect(unplayedPowers(newGame(6))).toEqual(["ITA"])
    expect(unplayedPowers(newGame(5)).sort()).toEqual(["GER", "ITA"])
    expect(powersToOrder(newGame(6))).not.toContain("ITA")
  })
})

describe("phase cycle", () => {
  it("goes Spring → Fall → (no Winter) → Spring when everyone holds", () => {
    let g = newGame(7)
    g = resolvePhase(g, new Map()).state
    expect(phaseLabel(g)).toBe("Fall 1901 · Orders")
    g = resolvePhase(g, new Map()).state
    expect(phaseLabel(g)).toBe("Spring 1902 · Orders")
  })

  it("captures a center in Fall, builds in Winter", () => {
    let g = newGame(7)
    g = resolvePhase(g, orders([["FRA", [mv("par", "bur")]]])).state
    expect(units(g, "FRA")).toEqual(["bre", "bur", "mar"])
    const fall = resolvePhase(g, orders([["FRA", [mv("bur", "bel")]]]))
    g = fall.state
    expect(fall.records.at(-1)?.captured).toEqual([{ province: "bel", from: undefined, to: "FRA" }])
    expect(phaseLabel(g)).toBe("Winter 1901 · Builds")
    expect(powersToOrder(g)).toEqual(["FRA"])
    g = resolvePhase(g, new Map([["FRA", [{ kind: "build", unitType: "A", at: { province: "par" } }]]])).state
    expect(phaseLabel(g)).toBe("Spring 1902 · Orders")
    expect(units(g, "FRA")).toEqual(["bel", "bre", "mar", "par"])
  })

  it("does not change ownership in Spring", () => {
    let g = newGame(7)
    g = resolvePhase(g, orders([["FRA", [mv("par", "bur")]], ["GER", [mv("mun", "ruh")]]])).state
    g = resolvePhase(g, orders([["FRA", [mv("bur", "mun")]]])).state
    // Spring: no changes. Fall: France takes Munich.
    expect(g.owners.mun).toBe("FRA")
  })

  it("runs a retreat phase and lets the dislodged unit retreat", () => {
    const g0 = customGame(7, {
      year: 1902,
      season: "spring",
      units: [u("FRA", "A", "bur"), u("FRA", "A", "pic"), u("GER", "A", "bel")],
      owners: { par: "FRA" },
    })
    const r = resolvePhase(
      g0,
      orders([["FRA", [mv("pic", "bel"), { kind: "support-move", unit: "bur", from: "pic", to: "bel" }]]]),
    )
    expect(phaseLabel(r.state)).toBe("Spring 1902 · Retreats")
    expect(powersToOrder(r.state)).toEqual(["GER"])
    const opts = r.state.dislodged[0].retreatOptions.map((l) => l.province).sort()
    expect(opts).toEqual(["hol", "ruh"])
    const after = resolvePhase(r.state, new Map([["GER", [{ kind: "retreat", unit: "bel", to: { province: "hol" } }]]]))
    expect(phaseLabel(after.state)).toBe("Fall 1902 · Orders")
    expect(units(after.state, "GER")).toEqual(["hol"])
  })

  it("disbands dislodged units of a power that gave no retreat order (missed timer)", () => {
    const g0 = customGame(7, {
      year: 1902,
      season: "spring",
      units: [u("FRA", "A", "bur"), u("FRA", "A", "pic"), u("GER", "A", "bel")],
      owners: {},
    })
    const r = resolvePhase(g0, orders([["FRA", [mv("pic", "bel"), { kind: "support-move", unit: "bur", from: "pic", to: "bel" }]]]))
    const after = resolvePhase(r.state, new Map())
    expect(units(after.state, "GER")).toEqual([])
    expect(after.records[0].retreats?.[0].result).toEqual({ kind: "disbanded", reason: "no-order" })
  })

  it("starts a custom position at Winter and resolves its builds into Spring", () => {
    const g0 = customGame(7, { year: 1903, season: "winter", units: [u("FRA", "A", "par")], owners: { par: "FRA", bre: "FRA" } })
    expect(phaseLabel(g0)).toBe("Winter 1903 · Builds")
    expect(powersToOrder(g0)).toEqual(["FRA"])
    const r = resolvePhase(g0, new Map([["FRA", [{ kind: "build", unitType: "F", at: { province: "bre" } }]]]))
    expect(phaseLabel(r.state)).toBe("Spring 1904 · Orders")
    expect(units(r.state, "FRA").sort()).toEqual(["bre", "par"])
  })

  it("lets a power that missed a phase order normally in the next one", () => {
    let g = newGame(7)
    g = resolvePhase(g, new Map()).state // nobody ordered in Spring
    const r = resolvePhase(g, orders([["FRA", [mv("par", "bur")]]]))
    expect(r.records[0].movement?.outcomes.find((o) => o.unit.location.province === "par")?.success).toBe(true)
  })

  it("rejects orders that fail validation (other power's unit)", () => {
    const g = newGame(7)
    const r = resolvePhase(g, orders([["ENG", [mv("par", "bur")]]]))
    expect(units(r.state, "FRA")).toContain("par")
  })
})

describe("unplayed powers", () => {
  it("never builds and is never asked for orders", () => {
    const g0 = customGame(6, {
      year: 1905,
      season: "fall",
      units: [u("ITA", "A", "ven")],
      owners: { ven: "ITA", rom: "ITA", nap: "ITA" },
    })
    const r = resolvePhase(g0, new Map())
    // Italy could build two but is unplayed, so the Winter phase is skipped or yields no builds.
    expect(r.state.units.filter((x) => x.power === "ITA")).toHaveLength(1)
  })
})

describe("2-player WWI scenario", () => {
  it("starts in 1914 with Italian territory closed", () => {
    const g = newGame(2)
    expect(g.year).toBe(1914)
    expect([...closedProvinces(g)].sort()).toEqual(["apu", "nap", "pie", "rom", "tus", "ven"])
    expect(powersToOrder(g)).not.toContain("ITA")
  })

  it("ignores orders into Italy in 1914", () => {
    const g = newGame(2)
    const r = resolvePhase(g, orders([["AUS", [mv("vie", "tyr"), mv("tri", "ven")]]]))
    expect(units(r.state, "AUS")).toContain("tri")
  })

  it("flips a coin for Italy before the Fall 1914 adjustments and opens Italy in 1915", () => {
    let g = newGame(2)
    g = resolvePhase(g, new Map()).state
    const fall = resolvePhase(g, new Map(), { random: () => 0.7 })
    expect(fall.records.at(-1)?.coinFlip).toEqual({ italyToSeat: 1 })
    g = fall.state
    expect(g.year).toBe(1915)
    expect(closedProvinces(g).size).toBe(0)
    expect(seatPowers(g)[1]).toContain("ITA")
    expect(powersToOrder(g)).toContain("ITA")
  })

  it("is won by the first player to 24 centers across their powers", () => {
    const g = newGame(2)
    const owners = { ...g.owners }
    const theirs = ["lon", "edi", "lvp", "bre", "par", "mar", "mos", "stp", "war", "sev", "bel", "hol", "den", "nwy", "swe", "spa", "por", "tun", "ber", "kie", "mun", "rum", "ser"]
    for (const sc of theirs) owners[sc] = sc === "ber" || sc === "kie" || sc === "mun" ? "FRA" : "ENG"
    expect(checkVictory({ ...g, owners })).toBeUndefined()
    owners.bul = "RUS"
    expect(checkVictory({ ...g, owners })).toEqual({ kind: "victory", seat: 0, powers: ["ENG", "FRA", "RUS"] })
  })
})

describe("victory", () => {
  it("ends a standard game when one power reaches 18 centers", () => {
    const g = newGame(7)
    const owners: Record<string, Power> = {}
    for (const sc of ["bre", "par", "mar", "bel", "hol", "spa", "por", "lon", "edi", "lvp", "mun", "kie", "ber", "den", "tun", "rom", "nap", "ven"]) owners[sc] = "FRA"
    expect(checkVictory({ ...g, owners })).toEqual({ kind: "victory", seat: 2, powers: ["FRA"] })
  })
})

describe("the game's time limit", () => {
  /** A game with these centers owned and no others. */
  const withOwners = (playerCount: number, owned: Partial<Record<Power, string[]>>): GameState => {
    const owners: Record<string, Power> = {}
    for (const [power, centers] of Object.entries(owned)) for (const sc of centers) owners[sc] = power as Power
    return { ...newGame(playerCount), owners }
  }

  it("is won by the power holding the most supply centers", () => {
    // A new game: Russia starts with 4 centers, everyone else with 3.
    expect(timeLimitResult(newGame(7))).toEqual({ kind: "timeLimit", scope: "power", centers: 4, winners: [{ seat: 5, powers: ["RUS"] }], year: 1901 })
    const g = withOwners(7, { FRA: ["par", "bre", "mar", "spa", "por"], ENG: ["lon", "edi", "lvp"], RUS: ["mos", "war", "sev", "stp"] })
    expect(timeLimitResult(g)).toEqual({ kind: "timeLimit", scope: "power", centers: 5, winners: [{ seat: 2, powers: ["FRA"] }], year: 1901 })
  })

  it("is shared by everyone tied for the most", () => {
    const g = withOwners(7, { FRA: ["par", "bre", "mar", "spa"], ENG: ["lon", "edi", "lvp"], RUS: ["mos", "war", "sev", "stp"], TUR: ["con", "ank", "smy", "bul"] })
    expect(timeLimitResult(g)).toEqual({
      kind: "timeLimit",
      scope: "power",
      centers: 4,
      year: 1901,
      winners: [
        { seat: 2, powers: ["FRA"] },
        { seat: 5, powers: ["RUS"] },
        { seat: 6, powers: ["TUR"] },
      ],
    })
  })

  it("counts each power on its own when a player holds several, and names one winner for two of theirs tied", () => {
    // 4 players: England | Austria + France | Germany + Turkey | Russia + Italy.
    // Austria + France hold 7 between them, but England's 5 beats either one.
    const split = withOwners(4, { ENG: ["lon", "edi", "lvp", "nwy", "bel"], AUS: ["vie", "bud", "tri"], FRA: ["par", "bre", "mar", "spa"] })
    expect(timeLimitResult(split)).toEqual({ kind: "timeLimit", scope: "power", centers: 5, winners: [{ seat: 0, powers: ["ENG"] }], year: 1901 })
    const tied = withOwners(4, { ENG: ["lon", "edi", "lvp"], AUS: ["vie", "bud", "tri", "ser"], FRA: ["par", "bre", "mar", "spa"] })
    expect(timeLimitResult(tied)).toEqual({ kind: "timeLimit", scope: "power", centers: 4, winners: [{ seat: 1, powers: ["AUS", "FRA"] }], year: 1901 })
  })

  it("never names a power nobody plays", () => {
    // 5 players: Italy and Germany are left out. Germany holds the most centers on the map, and still can't win.
    const g = withOwners(5, { GER: ["ber", "kie", "mun", "hol", "den"], ENG: ["lon", "edi", "lvp"], TUR: ["con", "ank", "smy"] })
    expect(timeLimitResult(g)).toEqual({
      kind: "timeLimit",
      scope: "power",
      centers: 3,
      year: 1901,
      winners: [
        { seat: 1, powers: ["ENG"] },
        { seat: 4, powers: ["TUR"] },
      ],
    })
  })

  it("counts per player in the 2-player game, as its win does", () => {
    // England + France + Russia start with 10 centers, Austria + Germany + Turkey with 9.
    expect(timeLimitResult(newGame(2))).toEqual({ kind: "timeLimit", scope: "player", centers: 10, winners: [{ seat: 0, powers: ["ENG", "FRA", "RUS"] }], year: 1914 })
    // St Petersburg lost to nobody: 9 each.
    const level = { ...newGame(2) }
    level.owners = Object.fromEntries(Object.entries(level.owners).filter(([sc]) => sc !== "stp"))
    expect(timeLimitResult(level)).toEqual({
      kind: "timeLimit",
      scope: "player",
      centers: 9,
      year: 1914,
      winners: [
        { seat: 0, powers: ["ENG", "FRA", "RUS"] },
        { seat: 1, powers: ["AUS", "GER", "TUR"] },
      ],
    })
    // Once the coin flip gives Italy to a player, its centers count for them.
    expect(timeLimitResult({ ...newGame(2), italyControllerSeat: 1 })).toEqual({ kind: "timeLimit", scope: "player", centers: 12, winners: [{ seat: 1, powers: ["AUS", "GER", "TUR", "ITA"] }], year: 1914 })
  })

  describe("the last phase", () => {
    const army = (power: Power, province: string) => ({ power, type: "A" as const, location: { province } })
    const support = (unit: string, from: string, to: string): MovementOrder => ({ kind: "support-move", unit, from, to })
    /** Fall 1901, everyone on their home centers: France beside Belgium, Germany able to dislodge Russia from Warsaw. */
    const fall1901 = () =>
      customGame(7, { year: 1901, season: "fall", units: [army("FRA", "pic"), army("GER", "pru"), army("GER", "sil"), army("RUS", "war")], owners: newGame(7).owners })

    it("ends on the position after the phase, and names the year it was played in", () => {
      const { records, state, result } = resolveLastPhase(fall1901(), orders([["FRA", [mv("pic", "bel")]]]))
      expect(records.map((r) => phaseLabel(r.before))).toEqual(["Fall 1901 · Orders"])
      expect(phaseLabel(state)).toBe("Winter 1901 · Builds")
      expect(state.owners.bel).toBe("FRA")
      expect(result).toEqual({
        kind: "timeLimit",
        scope: "power",
        centers: 4,
        year: 1901,
        winners: [
          { seat: 2, powers: ["FRA"] },
          { seat: 5, powers: ["RUS"] },
        ],
      })
    })

    it("finishes a Fall that dislodged a unit: nobody can retreat, and its captures count", () => {
      const given = orders([
        ["FRA", [mv("pic", "bel")]],
        ["GER", [mv("pru", "war"), support("sil", "pru", "war")]],
      ])
      // Played normally, the Fall stops at Russia's retreat and Belgium and Warsaw have not changed hands yet.
      const paused = resolvePhase(fall1901(), given).state
      expect(phaseLabel(paused)).toBe("Fall 1901 · Retreats")
      expect(paused.owners.bel).toBeUndefined()

      const { records, state, result } = resolveLastPhase(fall1901(), given)
      expect(records.map((r) => phaseLabel(r.before))).toEqual(["Fall 1901 · Orders", "Fall 1901 · Retreats"])
      expect(records[1].outOfTime).toBe(true)
      expect(records[1].retreats).toMatchObject([{ unit: { power: "RUS", location: { province: "war" } }, result: { kind: "disbanded", reason: "no-order" } }])
      expect(records[1].captured).toEqual(
        expect.arrayContaining([
          { province: "bel", from: undefined, to: "FRA" },
          { province: "war", from: "RUS", to: "GER" },
        ]),
      )
      // The final position: no dislodged unit left, and the centers the Fall won are owned.
      expect(phaseLabel(state)).toBe("Winter 1901 · Builds")
      expect(state.dislodged).toEqual([])
      expect(units(state, "RUS")).toEqual([])
      expect(state.owners).toMatchObject({ bel: "FRA", war: "GER" })
      // France and Germany on 4 each; Russia is down to 3.
      expect(result).toEqual({
        kind: "timeLimit",
        scope: "power",
        centers: 4,
        year: 1901,
        winners: [
          { seat: 2, powers: ["FRA"] },
          { seat: 3, powers: ["GER"] },
        ],
      })
    })

    it("leaves a Spring at its retreats: no supply center changes hands in Spring", () => {
      const spring = { ...fall1901(), season: "spring" as const }
      const { records, state, result } = resolveLastPhase(spring, orders([["GER", [mv("pru", "war"), support("sil", "pru", "war")]]]))
      expect(records).toHaveLength(1)
      expect(phaseLabel(state)).toBe("Spring 1901 · Retreats")
      expect(state.dislodged.map((d) => d.unit.location.province)).toEqual(["war"])
      expect(state.owners.war).toBe("RUS")
      expect(result).toEqual({ kind: "timeLimit", scope: "power", centers: 4, year: 1901, winners: [{ seat: 5, powers: ["RUS"] }] })
    })

    it("is still a plain win when the last phase reaches 18 centers, dislodgement or not", () => {
      const seventeen = ["par", "bre", "mar", "spa", "por", "lon", "edi", "lvp", "mun", "kie", "ber", "den", "hol", "tun", "rom", "nap", "ven"]
      const owners: Record<string, Power> = { ...Object.fromEntries(seventeen.map((sc) => [sc, "FRA" as Power])), bel: "GER", mos: "RUS" }
      const close = customGame(7, { year: 1905, season: "fall", units: [army("FRA", "pic"), army("FRA", "bur"), army("GER", "bel"), army("RUS", "mos")], owners })
      const { records, state, result } = resolveLastPhase(close, orders([["FRA", [mv("pic", "bel"), support("bur", "pic", "bel")]]]))
      expect(records.map((r) => phaseLabel(r.before))).toEqual(["Fall 1905 · Orders", "Fall 1905 · Retreats"])
      expect(result).toEqual({ kind: "victory", seat: 2, powers: ["FRA"] })
      expect(state.result).toEqual(result)
    })
  })
})
