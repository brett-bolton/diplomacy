"use client"

// Season/year header with the turn timer, and the supply-center counter.

import { useEffect, useRef } from "react"
import type { GameView } from "@/server/games"
import { gameClockText, gameClockTone, useGameClock } from "./GameLimit"
import { formatClock, useCountdown } from "./hooks"
import { powerName } from "./text"

export function PhaseHeader({
  view,
  serverNow,
  onExpire,
  viewing,
}: {
  view: GameView
  serverNow: () => number
  onExpire?: () => void
  /** History: the label of the phase being viewed. */
  viewing?: string
}) {
  const left = useCountdown(view.phase.deadlineAt, serverNow, onExpire)
  // A game with a time limit: how long until it ends.
  const gameLeft = useGameClock(view, serverNow, onExpire)
  const ref = useRef<HTMLDivElement>(null)
  const label = view.phase.label
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.classList.remove("flash")
    void el.offsetWidth
    el.classList.add("flash")
  }, [label])

  // The phase title is its own 24px step (text-2xl), not the 26px title step: at 26px "Spring 1901 · Orders" no longer fits beside a running timer on a 375px phone.
  const tone = left === null ? "" : left === 0 || left < 60 ? "text-danger" : left < 300 ? "text-warning" : "text-text"
  const who = view.me.powers.map(powerName).join(" & ")

  return (
    <div ref={ref} className="flex items-end justify-between gap-3 px-1 py-1">
      <div className="min-w-0">
        {viewing ? (
          <>
            <p className="eyebrow truncate">Current: {label}</p>
            <p className="truncate font-display text-2xl font-semibold leading-tight">Viewing {viewing}</p>
          </>
        ) : (
          <>
            <p className="eyebrow truncate">
              {who ? `${who} · ` : ""}
              {view.game.name} · {view.game.code}
            </p>
            <p className="truncate font-display text-2xl font-semibold leading-tight">{view.game.status === "finished" ? "Game over" : label}</p>
          </>
        )}
        {gameLeft !== null ? <p className={`truncate text-xs italic tabular-nums ${gameClockTone(gameLeft)}`}>{gameClockText(gameLeft)}</p> : null}
      </div>
      {left !== null && !viewing ? (
        <div className={`shrink-0 text-right tabular-nums ${tone}`} aria-live="polite">
          {left === 0 ? (
            <span className="text-sm italic">Time&apos;s up. Adjudicating…</span>
          ) : (
            <>
              <span className="block font-display text-[26px] leading-none">{formatClock(left)}</span>
              <span className="block text-xs italic text-text-2">until orders close</span>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
