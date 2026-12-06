// Last-turn summary: what changed on the map, for games played without a
// physical board. The checklist (checklist.ts) covers the same ground for games
// with one, worded as things to do to the pieces.

import { locLabel } from "./map/standard"
import type { PhaseRecord } from "./phase"
import type { Location, Power, ProvinceId, Unit } from "./types"

export interface SummaryItem {
  power: Power
  kind: "move" | "failed" | "dislodged" | "retreat" | "disband" | "build" | "remove"
  text: string
}

export interface TurnSummary {
  /** Unit changes in play order. */
  items: SummaryItem[]
  /** Supply centers that changed hands at the end of the year. */
  captured: { province: ProvinceId; from?: Power; to: Power }[]
  coinFlip?: { italyToSeat: number }
}

type StoredRecord = Omit<PhaseRecord, "before">

const RETREAT_FAILED: Record<string, string> = {
  ordered: "",
  "no-order": " (no retreat ordered)",
  illegal: " (retreat not allowed)",
  "no-options": " (nowhere to retreat)",
  bounced: " (retreats clashed)",
}

/** Summarize one turn: the phase that took orders plus any phases resolved automatically after it. */
export function turnSummary(records: StoredRecord[]): TurnSummary {
  const items: SummaryItem[] = []
  const captured: TurnSummary["captured"] = []
  let coinFlip: TurnSummary["coinFlip"]
  const label = (u: Unit) => `${u.type} ${locLabel(u.location)}`

  for (const r of records) {
    if (r.movement) {
      const outcomes = r.movement.outcomes
      for (const o of outcomes) {
        if (o.order.kind !== "move" || o.illegal) continue
        const to = o.order.to as Location
        const dest = o.unit.type === "F" ? to : { province: to.province }
        items.push(
          o.success
            ? { power: o.unit.power, kind: "move", text: `${label(o.unit)} → ${locLabel(dest)}` }
            : { power: o.unit.power, kind: "failed", text: `${label(o.unit)} → ${locLabel(dest)} failed` },
        )
      }
      for (const d of r.movement.dislodged) {
        const attacker = outcomes.find((o) => o.unit.location.province === d.attackerFrom)?.unit
        const by = attacker ? ` by ${label(attacker)}` : ""
        items.push({ power: d.unit.power, kind: "dislodged", text: `${label(d.unit)} dislodged${by}` })
      }
    }
    for (const rr of r.retreats ?? []) {
      items.push(
        rr.result.kind === "retreated"
          ? { power: rr.unit.power, kind: "retreat", text: `${label(rr.unit)} retreated → ${locLabel(rr.result.to)}` }
          : { power: rr.unit.power, kind: "disband", text: `${label(rr.unit)} disbanded${r.outOfTime ? " (no time left to retreat)" : RETREAT_FAILED[rr.result.reason] ?? ""}` },
      )
    }
    if (r.adjustments) {
      for (const u of r.adjustments.built) items.push({ power: u.power, kind: "build", text: `Built ${label(u)}` })
      for (const u of r.adjustments.removed) {
        const civil = r.adjustments.civilDisorder.some((c) => c.location.province === u.location.province)
        items.push({ power: u.power, kind: "remove", text: `Removed ${label(u)}${civil ? " (civil disorder)" : ""}` })
      }
    }
    captured.push(...(r.captured ?? []))
    if (r.coinFlip) coinFlip = r.coinFlip
  }
  return { items, captured, ...(coinFlip ? { coinFlip } : {}) }
}
