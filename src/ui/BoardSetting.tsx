"use client"

import { useState } from "react"
import type { GameView } from "@/server/games"
import { api } from "./api"
import { Card, ErrorText, Switch } from "./kit"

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
        <Switch checked={on} onChange={toggle} disabled={busy} labelledBy="board-setting" />
      </div>
      <p className="text-sm text-text-2">{on ? BOARD_ON_HINT : BOARD_OFF_HINT}</p>
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}

export const LISTED_HINT = "Shown in the games list on the home page once it starts, where anyone can open it to watch. Players' names are public."
export const PRIVATE_HINT = "Left out of the games list on the home page. Only people with the game code or a link can open it."

/** Creator / game master: put the game on the home page's games list, or take it off. */
export function ListingSetting({ isPrivate, code, onChanged }: { isPrivate: boolean; code: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle(listed: boolean) {
    setBusy(true)
    setError(null)
    try {
      await api.setPrivate(code, !listed)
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
        <h2 id="listing-setting" className="font-display text-lg font-semibold">
          Listed on the home page
        </h2>
        <Switch checked={!isPrivate} onChange={toggle} disabled={busy} labelledBy="listing-setting" />
      </div>
      <p className="text-sm text-text-2">{isPrivate ? PRIVATE_HINT : LISTED_HINT}</p>
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}
