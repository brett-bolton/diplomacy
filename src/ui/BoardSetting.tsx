"use client"

import { useState } from "react"
import type { GameView } from "@/server/games"
import { api } from "./api"
import { Card, ErrorText } from "./kit"

export const BOARD_ON_HINT = "After each turn, the app lists what to change on the board, and everyone can tick steps off."
export const BOARD_OFF_HINT = "The map in the app is the board. After each turn, everyone sees a summary of what changed."

/** Creator / game master: turn board features (the "Update the board" checklist) on or off. */
export function BoardSetting({ view, code, onChanged }: { view: GameView; code: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const on = view.game.physicalBoard

  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      await api.setPhysicalBoard(code, !on)
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-2 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="board-setting" className="font-display text-lg font-semibold">
          Playing on a physical board
        </h2>
        <button
          role="switch"
          aria-checked={on}
          aria-labelledby="board-setting"
          disabled={busy}
          onClick={toggle}
          className={`relative h-7 w-12 shrink-0 rounded-full border transition disabled:opacity-50 ${on ? "border-accent bg-accent" : "border-line-strong bg-surface-2"}`}
        >
          <span className={`absolute top-0.5 h-5.5 w-5.5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </div>
      <p className="text-sm text-text-2">{on ? BOARD_ON_HINT : BOARD_OFF_HINT}</p>
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}
