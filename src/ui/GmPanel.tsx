"use client"

import { useState, type ReactNode } from "react"
import type { GameView } from "@/server/games"
import { api } from "./api"
import { BoardSetting } from "./BoardSetting"
import { GameLimitCard } from "./GameLimit"
import { formatClock, useCountdown } from "./hooks"
import { Button, Card, ErrorText, inputCls } from "./kit"
import { powerName } from "./text"

const PRESETS = [5, 10, 15, 30]

/**
 * The game master's tab. `notes` (the board checklist, last turn) come first on a
 * phone; on a laptop the timer and board setting are on the left, the notes and
 * who has submitted on the right.
 */
export function GmPanel({ view, code, serverNow, onChanged, notes }: { view: GameView; code: string; serverNow: () => number; onChanged: () => void; notes?: ReactNode }) {
  const left = useCountdown(view.phase.deadlineAt, serverNow)
  const [custom, setCustom] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const firstTurn = view.phase.seq === 0
  const suggested = firstTurn ? 30 : 15
  const open = view.game.status === "active"
  const running = left !== null && left > 0

  async function run(fn: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const required = view.powers.filter((p) => p.required)
  return (
    <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
      <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-3">
        <Card className="order-2 p-4">
          <h2 className="font-display text-lg font-semibold">Turn timer</h2>
          {!open ? (
            <p className="mt-1 text-sm text-text-2">The game is over.</p>
          ) : running ? (
            <>
              <p className="mt-2 font-display text-[26px] font-semibold leading-tight tabular-nums">{formatClock(left!)}</p>
              <p className="text-sm text-text-2">
                Everyone sees this countdown. When it runs out, orders close and unsubmitted drafts are ignored.
                {view.phase.timerExtensions ? ` Extended ${view.phase.timerExtensions}×.` : ""}
              </p>
              <Button className="mt-3 w-full" disabled={busy} onClick={() => run(() => api.extendTimer(code))}>
                +5 minutes
              </Button>
              <Button variant="ghost" className="mt-1 w-full" disabled={busy} onClick={() => run(() => api.cancelTimer(code))}>
                Stop the timer
              </Button>
              <p className="mt-1 text-xs text-text-3">Stopping it leaves the phase open with no deadline. You can start a new one, shorter or longer, straight away.</p>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-text-2">
                Optional. Tap a time and the countdown starts for everyone straight away. The rulebook suggests 30 minutes before the first turn and 15 before each later turn.
              </p>
              <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label="Start a timer">
                {PRESETS.map((m) => (
                  <Button key={m} variant={m === suggested ? "accent" : "secondary"} className="px-1" disabled={busy} onClick={() => run(() => api.setTimer(code, m))}>
                    <span className="flex flex-col items-center leading-tight">
                      <span>{m} min</span>{" "}
                      {m === suggested ? <span className="text-xs font-normal italic">suggested</span> : null}
                    </span>
                  </Button>
                ))}
              </div>
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  const m = Number(custom)
                  if (!Number.isInteger(m) || m < 1 || m > 240) return setError("Enter whole minutes from 1 to 240.")
                  run(() => api.setTimer(code, m))
                }}
              >
                <div className="min-w-0 flex-1">
                  <input
                    inputMode="numeric"
                    placeholder="Custom minutes"
                    aria-label="Custom minutes"
                    value={custom}
                    onChange={(e) => {
                      setCustom(e.target.value)
                      setError(null)
                    }}
                    className={inputCls}
                  />
                </div>
                <Button type="submit" disabled={busy}>
                  Start
                </Button>
              </form>
            </>
          )}
          <div className="mt-2">
            <ErrorText>{error}</ErrorText>
          </div>
        </Card>
        <GameLimitCard view={view} serverNow={serverNow} className="order-2" />
        <div className="order-4">
          <BoardSetting view={view} code={code} onChanged={onChanged} />
        </div>
      </div>
      <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-3">
        <div className="order-1 space-y-3 empty:hidden">{notes}</div>
        <Card className="order-3 p-4">
          <h2 className="font-display text-lg font-semibold">Who has submitted</h2>
          <p className="text-sm text-text-2">You see who&apos;s done, never what they ordered.</p>
          <ul className="mt-3 divide-y divide-line">
            {required.length === 0 ? <li className="py-2 text-sm text-text-2">Nobody needs to order right now.</li> : null}
            {required.map((p) => (
              <li key={p.power} className="flex items-center justify-between py-2 text-sm">
                <span>
                  {powerName(p.power)} <span className="text-text-3">· {p.playerName}</span>
                </span>
                <span className={p.submitted ? "text-success" : "text-text-3"}>{p.submitted ? "Submitted" : "Not yet"}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}
