"use client"

// Pieces shared by the two ways to set up a game on /new.

import { useRouter } from "next/navigation"
import { useState } from "react"
import type { CreateGameInput } from "@/server/games"
import { api } from "./api"
import { BOARD_OFF_HINT, BOARD_ON_HINT } from "./BoardSetting"
import { Button, Card, ErrorText, Segmented } from "./kit"

/** What every game asks for, whichever way players get in. */
export interface CommonFields {
  name: string
  /** Left out of the games list on the home page. */
  isPrivate: boolean
}

export function countHint(count: number): string {
  return count === 7
    ? "Standard game: one power each."
    : count === 6
      ? "Italy is left out; its units hold in place."
      : count === 5
        ? "Italy and Germany are left out; their units hold in place."
        : count === 2
          ? "World War I scenario: starts 1914, Italy is neutral and closed until a coin flip gives it to one player in 1915. First to 24 centers wins."
          : "Some players control more than one power. Centers and builds are counted per power."
}

export function CountPicker({ count, onChange }: { count: number; onChange: (n: number) => void }) {
  return <Segmented label="Number of players" options={[2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: n }))} value={count} onChange={onChange} />
}

export function BoardChoice({ value, onChange }: { value: boolean; onChange: (b: boolean) => void }) {
  return (
    <Card className="space-y-3 p-4">
      <span className="text-sm font-medium">Physical board</span>
      <Segmented
        label="Physical board"
        options={[
          { value: true, label: "Playing on a board" },
          { value: false, label: "App only" },
        ]}
        value={value}
        onChange={onChange}
      />
      <p className="text-xs text-text-3">{value ? BOARD_ON_HINT : BOARD_OFF_HINT} You can change this later.</p>
    </Card>
  )
}

/**
 * Create the game and go to `next(code)`. `check` returns what's still missing,
 * or null. After a first try it is shown live, so it goes away (or moves on to
 * the next thing) as the form is filled in; `onProblem` lets the form point at
 * the field.
 */
export function CreateButton({ input, check, next, onProblem }: { input: () => CreateGameInput; check: () => string | null; next: (code: string) => string; onProblem?: () => void }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const missing = tried ? check() : null

  async function create() {
    setError(null)
    if (check()) {
      setTried(true)
      onProblem?.()
      return
    }
    setBusy(true)
    try {
      const { code } = await api.create(input())
      router.push(next(code))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <>
      <ErrorText>{missing ?? error}</ErrorText>
      <Button variant="primary" className="w-full" disabled={busy} onClick={create}>
        {busy ? "Creating…" : "Create game"}
      </Button>
    </>
  )
}
