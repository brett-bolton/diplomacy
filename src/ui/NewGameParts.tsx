"use client"

// Pieces shared by the two ways to set up a game on /new.

import { useRouter } from "next/navigation"
import { useState, type ReactNode } from "react"
import { TIME_LIMIT_MINUTES } from "@/engine/phase"
import type { CreateGameInput } from "@/server/games"
import { api } from "./api"
import { BOARD_OFF_HINT, BOARD_ON_HINT } from "./BoardSetting"
import { Button, Card, ErrorText, FieldError, Segmented, inputCls } from "./kit"
import { Unset } from "./layout"
import { limitLabel } from "./result"

/** What every game asks for, whichever way players get in. */
export interface CommonFields {
  name: string
  /** Left out of the games list on the home page. */
  isPrivate: boolean
  /** The time limit for the whole game in minutes, or null for none (or while it isn't filled in). */
  timeLimitMinutes: number | null
  /** What the time limit still needs before the game can be created, or null. */
  timeLimitProblem: string | null
  /** A Create was stopped: mark the shared fields that still need filling in. */
  onProblem: () => void
}

const LIMIT_PRESETS = [120, 180, 240]
const LIMIT_NEEDED = `Enter the time limit in whole minutes, from ${TIME_LIMIT_MINUTES.min} to ${TIME_LIMIT_MINUTES.max}.`

/** The optional time limit for the whole game: off, one of the usual lengths, or any number of minutes. */
export function useTimeLimit() {
  const [on, setOn] = useState(false)
  const [choice, setChoice] = useState<number | "other">(180)
  const [text, setText] = useState("")
  const typed = /^\d{1,4}$/.test(text.trim()) ? Number(text.trim()) : NaN
  const custom = typed >= TIME_LIMIT_MINUTES.min && typed <= TIME_LIMIT_MINUTES.max ? typed : null
  const minutes = !on ? null : choice === "other" ? custom : choice
  return { on, setOn, choice, setChoice, text, setText, minutes, problem: on && minutes === null ? LIMIT_NEEDED : null }
}

/** The time limit as the summary shows it. */
export function timeLimitSummary(common: CommonFields): ReactNode {
  if (common.timeLimitMinutes !== null) return limitLabel(common.timeLimitMinutes)
  return <Unset>{common.timeLimitProblem ? "Not entered yet" : "None"}</Unset>
}

/**
 * The time-limit card on the new-game form. `starts` says when the clock
 * starts ("create" when the names are entered, "start" for a lobby); `marking`
 * shows what's missing after a Create that was stopped.
 */
export function TimeLimitChoice({ limit, starts, marking }: { limit: ReturnType<typeof useTimeLimit>; starts: "create" | "start"; marking: boolean }) {
  const missing = marking && limit.problem
  return (
    <Card className="space-y-3 p-4">
      <span className="text-sm font-medium">Time limit for the game</span>
      <Segmented
        label="Time limit for the game"
        options={[
          { value: false, label: "No limit" },
          { value: true, label: "Set a limit" },
        ]}
        value={limit.on}
        onChange={limit.setOn}
      />
      {limit.on ? (
        <>
          <Segmented
            label="How long the game can run"
            options={[...LIMIT_PRESETS.map((m) => ({ value: m as number | "other", label: limitLabel(m) })), { value: "other" as const, label: "Other" }]}
            value={limit.choice}
            onChange={limit.setChoice}
          />
          {limit.choice === "other" ? (
            <label className="block">
              <span className="text-sm text-text-2">Minutes</span>
              <input
                className={inputCls}
                inputMode="numeric"
                value={limit.text}
                onChange={(e) => limit.setText(e.target.value)}
                placeholder="90"
                maxLength={4}
                aria-invalid={missing ? true : undefined}
              />
              {missing ? <FieldError>{limit.problem}</FieldError> : limit.minutes !== null && limit.minutes >= 60 ? <span className="mt-1 block text-xs text-text-3">{limitLabel(limit.minutes)}</span> : null}
            </label>
          ) : null}
        </>
      ) : null}
      {/* The rule itself, not a hint: this is the only place the form states it. */}
      <p className={limit.on ? "text-sm text-text-2" : "text-xs text-text-3"}>
        {limit.on
          ? `The clock starts when you ${starts} the game and doesn't pause. When it runs out, the open phase is adjudicated with the orders locked in by then, and whoever holds the most supply centers wins. A tie is a shared win. You can't change this later.`
          : "The game runs until someone wins or a draw is recorded."}
      </p>
    </Card>
  )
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
