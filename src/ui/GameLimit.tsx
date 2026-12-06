"use client"

// The game's time limit: the clock every screen shows, and the card that explains it.

import type { GameView } from "@/server/games"
import { formatLongClock, useCountdown } from "./hooks"
import { Card } from "./kit"
import { limitLabel } from "./result"

/** Seconds until the game's time limit runs out. Null when the game has no limit, or is over. */
export function useGameClock(view: GameView, serverNow: () => number, onExpire?: () => void): number | null {
  return useCountdown(view.game.status === "active" ? view.game.endsAt : null, serverNow, onExpire)
}

/** The game clock's ink: a heads-up in the last 15 minutes, urgent in the last 5. `calm` is its color before that. */
export function gameClockTone(left: number, calm = "text-text-2"): string {
  return left <= 5 * 60 ? "text-danger" : left <= 15 * 60 ? "text-warning" : calm
}

/** "Game ends in 1:23:45", for the phase header and the table view. */
export function gameClockText(left: number): string {
  return left === 0 ? "Game time is up. Adjudicating…" : `Game ends in ${formatLongClock(left)}`
}

/** For whoever runs the game: how long is left, and what happens when it runs out. Nothing for a game with no limit. */
export function GameLimitCard({ view, serverNow, className = "" }: { view: GameView; serverNow: () => number; className?: string }) {
  const left = useGameClock(view, serverNow)
  const minutes = view.game.timeLimitMinutes
  if (minutes === null) return null
  return (
    <Card className={`p-4 ${className}`}>
      <h2 className="font-display text-lg font-semibold">Game time limit</h2>
      {left === null ? (
        <p className="mt-1 text-sm text-text-2">This game had a time limit of {limitLabel(minutes)}.</p>
      ) : (
        <>
          <p className={`mt-2 font-display text-[26px] font-semibold leading-tight tabular-nums ${gameClockTone(left, "text-text")}`}>{formatLongClock(left)}</p>
          <p className="text-sm text-text-2">
            Everyone sees this countdown. When it runs out, the open phase is adjudicated with the orders locked in by then, and whoever holds the most supply centers wins. A tie is a shared win. If that phase is a Fall that dislodges units, there is no time for retreats: those units are disbanded.
          </p>
          <p className="mt-1 text-sm text-text-2">Set to {limitLabel(minutes)} when the game was created. It doesn&apos;t pause and can&apos;t be changed.</p>
        </>
      )}
    </Card>
  )
}
