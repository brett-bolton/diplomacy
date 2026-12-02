// Helpers for the table view (the TV screen): the game's history grouped into
// turns, and what the board looked like before and after each.

import type { Power, ProvinceId, Unit } from "@/engine/types"
import type { HistoryEntry } from "@/server/games"

export interface Position {
  units: Unit[]
  owners: Record<ProvinceId, Power>
  dislodged: Unit[]
}

export interface Turn {
  /** The phase that took orders, then any phases resolved automatically after it. */
  entries: HistoryEntry[]
  /** The last phase's id: changes whenever a new turn is adjudicated. */
  id: number
  /** "Spring 1901", "Winter 1901". */
  when: string
  kind: "orders" | "retreats" | "builds"
  before: Position
  after: Position
}

const position = (s: HistoryEntry["state"]): Position => ({ units: s.units, owners: s.owners, dislodged: s.dislodged.map((d) => d.unit) })

const KIND: Record<string, Turn["kind"]> = { movement: "orders", retreat: "retreats", adjustment: "builds" }

/** Every adjudicated turn in a game's history, oldest first. */
export function turnsFrom(history: HistoryEntry[]): Turn[] {
  const turns: Turn[] = []
  for (let i = 0; i < history.length; i++) {
    const e = history[i]
    if (!e.record) continue
    const prev = turns[turns.length - 1]
    // Phases resolved automatically belong to the turn that led to them.
    if (e.trigger === "auto" && prev && history[i - 1]?.record && prev.entries.at(-1)!.id === history[i - 1].id) {
      prev.entries.push(e)
      prev.id = e.id
      continue
    }
    turns.push({ entries: [e], id: e.id, when: e.label.split(" · ")[0], kind: KIND[e.record.phase] ?? "orders", before: position(e.state), after: position(e.state) })
  }
  // After a turn: the position the next phase starts from.
  for (const t of turns) {
    const lastIndex = history.findIndex((h) => h.id === t.id)
    const next = history[lastIndex + 1]
    if (next) t.after = position(next.state)
    else {
      // The game ended on this turn, so no later phase holds the final position: rebuild it.
      const end = history[lastIndex]
      const owners = { ...end.state.owners }
      for (const c of end.record?.captured ?? []) owners[c.province] = c.to
      t.after = { units: end.record?.movement?.units ?? end.state.units, owners, dislodged: [] }
    }
  }
  return turns
}

/** The latest adjudicated turn, or null before the first one. */
export function latestTurn(history: HistoryEntry[]): Turn | null {
  return turnsFrom(history).at(-1) ?? null
}
