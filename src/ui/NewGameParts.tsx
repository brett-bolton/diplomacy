"use client"

// Pieces shared by the two ways to set up a game on /new.

import { useRouter } from "next/navigation"
import { useState, type ReactNode } from "react"
import type { CreateGameInput } from "@/server/games"
import { api } from "./api"
import { BOARD_OFF_HINT, BOARD_ON_HINT } from "./BoardSetting"
import { Button, Card, ErrorText } from "./kit"

export const inputCls = "min-h-11 w-full rounded-xl border border-line bg-surface px-3 aria-[invalid=true]:border-danger"

/** After a failed Create: put the cursor in the first field that still needs filling in (it scrolls into view). */
export function focusFirstInvalid() {
  // After React has drawn the marks. (A timeout, not an animation frame: those don't run in a background tab.)
  setTimeout(() => document.querySelector<HTMLElement>('input[aria-invalid="true"]')?.focus(), 0)
}

/** The note under a field that still needs filling in. */
export function FieldError({ children }: { children: ReactNode }) {
  return <span className="mt-1 block text-sm text-danger">{children}</span>
}

/** What every game asks for, whichever way players get in. */
export interface CommonFields {
  name: string
  /** Left out of the games list on the home page. */
  isPrivate: boolean
}

/** Side-by-side boxed choices (two or three across). */
export function Segmented<T extends string | number | boolean>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode }[]
  value: T
  onChange: (v: T) => void
  label?: string
}) {
  return (
    <div className={`grid gap-2 ${options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`min-h-11 rounded-xl border px-2 text-[15px] leading-tight ${value === o.value ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function countHint(count: number): string {
  return count === 7
    ? "Standard game: one empire each."
    : count === 6
      ? "Italy is left out; its units hold in place."
      : count === 5
        ? "Italy and Germany are left out; their units hold in place."
        : count === 2
          ? "World War I scenario: starts 1914, Italy is neutral and closed until a coin flip gives it to one player in 1915. First to 24 centers wins."
          : "Some players control more than one empire. Centers and builds are counted per empire."
}

export function CountPicker({ count, onChange }: { count: number; onChange: (n: number) => void }) {
  return (
    <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Number of players">
      {[2, 3, 4, 5, 6, 7].map((n) => (
        <button
          key={n}
          onClick={() => onChange(n)}
          aria-pressed={n === count}
          className={`min-h-11 rounded-xl border text-[15px] ${n === count ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-surface"}`}
        >
          {n}
        </button>
      ))}
    </div>
  )
}

export function BoardChoice({ value, onChange }: { value: boolean; onChange: (b: boolean) => void }) {
  return (
    <Card className="space-y-3 p-4">
      <span className="text-sm font-medium">Physical board</span>
      <Segmented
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
