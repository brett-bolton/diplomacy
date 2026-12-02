import { describe, expect, it } from "vitest"
import type { HistoryEntry } from "@/server/games"
import { latestTurn, turnsFrom } from "./table"

const unit = (province: string) => ({ power: "FRA" as const, type: "A" as const, location: { province } })

function entry(id: number, trigger: HistoryEntry["trigger"], at: string, adjudicated: boolean, extra: Partial<NonNullable<HistoryEntry["record"]>> = {}): HistoryEntry {
  return {
    id,
    seq: id,
    label: `phase ${id}`,
    trigger,
    imported: false,
    state: { units: [unit(at)], owners: { par: "FRA" }, dislodged: [] } as unknown as HistoryEntry["state"],
    record: adjudicated ? ({ year: 1901, season: "spring", phase: "movement", auto: trigger === "auto", ...extra } as NonNullable<HistoryEntry["record"]>) : null,
    orders: [],
  }
}

describe("latest turn for the table view", () => {
  it("is null before anything is adjudicated", () => {
    expect(latestTurn([entry(1, null, "par", false)])).toBeNull()
  })

  it("is the last phase that took orders, with the positions before and after", () => {
    const t = latestTurn([entry(1, "all_submitted", "par", true), entry(2, "timer_expired", "bur", true), entry(3, null, "mun", false)])!
    expect(t.entries.map((e) => e.id)).toEqual([2])
    expect(t.id).toBe(2)
    expect(t.before.units).toEqual([unit("bur")])
    expect(t.after.units).toEqual([unit("mun")])
  })

  it("includes phases resolved automatically after it", () => {
    const t = latestTurn([entry(1, "all_submitted", "par", true), entry(2, "auto", "bur", true), entry(3, "auto", "pic", true), entry(4, null, "bel", false)])!
    expect(t.entries.map((e) => e.id)).toEqual([1, 2, 3])
    expect(t.id).toBe(3)
    expect(t.before.units).toEqual([unit("par")])
    expect(t.after.units).toEqual([unit("bel")])
  })

  it("rebuilds the final position when the game ended on that turn", () => {
    const won = entry(1, "all_submitted", "par", true, {
      movement: { units: [unit("bel")] } as unknown as NonNullable<HistoryEntry["record"]>["movement"],
      captured: [{ province: "bel", to: "FRA" }],
    })
    const t = latestTurn([won])!
    expect(t.after.units).toEqual([unit("bel")])
    expect(t.after.owners).toEqual({ par: "FRA", bel: "FRA" })
  })

  it("lists every turn, oldest first, with what kind of turn it was", () => {
    const turns = turnsFrom([
      entry(1, "all_submitted", "par", true),
      entry(2, "all_submitted", "bur", true, { phase: "retreat" }),
      entry(3, "auto", "pic", true, { phase: "adjustment" }),
      entry(4, "timer_expired", "bel", true, { phase: "adjustment" }),
      entry(5, null, "hol", false),
    ])
    expect(turns.map((t) => [t.entries.map((e) => e.id), t.kind])).toEqual([
      [[1], "orders"],
      [[2, 3], "retreats"],
      [[4], "builds"],
    ])
    expect(turns.map((t) => t.when)).toEqual(["phase 1", "phase 2", "phase 4"])
    expect(turns[1].after.units).toEqual([unit("bel")])
    expect(turns[2].after.units).toEqual([unit("hol")])
  })
})
