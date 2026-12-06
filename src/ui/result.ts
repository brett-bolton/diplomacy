// How the end of a game reads, wherever it is shown, and the words for a game's time limit.

import type { GameResult } from "@/engine/phase"
import { powerName } from "./text"

/** "A", "A and B", "A, B and C". */
function listed(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** A time limit in words: "2 hours", "1 hour 30 minutes", "45 minutes". */
export function limitLabel(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h ? plural(h, "hour") : "", m ? plural(m, "minute") : ""].filter(Boolean).join(" ")
}

export interface Outcome {
  /** The headline: who won, or that it was a draw. */
  title: string
  /** The line under it, or null. */
  detail: string | null
}

/** A finished game's result in words. `participants` gives the winners their names. */
export function outcome(result: GameResult, participants: { seat: number | null; name: string }[]): Outcome {
  const nameOf = (seat: number) => participants.find((p) => p.seat === seat)?.name ?? "A player"
  if (result.kind === "draw") return { title: "The game ended in a draw", detail: null }
  if (result.kind === "victory") return { title: `${nameOf(result.seat)} wins`, detail: result.powers.map(powerName).join(", ") }

  const names = result.winners.map((w) => nameOf(w.seat))
  const powers = result.winners.flatMap((w) => w.powers).map(powerName)
  const title = names.length === 1 ? `Time's up: ${names[0]} wins` : `Time's up: ${listed(names)} share the win`
  const centers = plural(result.centers, "supply center")
  const when = "when the time limit ran out"
  if (result.scope === "player") {
    // The 2-player game: each player's powers are counted together.
    return { title, detail: names.length === 1 ? `${listed(powers)} together held the most supply centers ${when}: ${result.centers}.` : `Each player held ${centers} ${when}.` }
  }
  return { title, detail: powers.length === 1 ? `${powers[0]} held the most supply centers ${when}: ${result.centers}.` : `${listed(powers)} each held ${centers}, the most ${when}.` }
}

/** A finished game in one short line, for the games list: "France won", "Draw". */
export function outcomeBrief(result: GameResult | null): string {
  if (result?.kind === "victory") return `${result.powers.map(powerName).join(" + ")} won`
  if (result?.kind === "draw") return "Draw"
  if (result?.kind === "timeLimit") return result.winners.length === 1 ? `${result.winners[0].powers.map(powerName).join(" + ")} won at the time limit` : "Shared win at the time limit"
  return "Over"
}
