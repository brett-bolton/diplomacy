"use client"

import { useState } from "react"
import type { SummaryItem } from "@/engine/summary"
import type { Power } from "@/engine/types"
import { POWER_COLORS } from "@/map/colors"
import type { GameView } from "@/server/games"
import { Card, linkCls } from "./kit"
import { placeName, powerName } from "./text"

const TONE: Record<SummaryItem["kind"], string> = {
  move: "",
  retreat: "",
  build: "text-success",
  failed: "text-text-2",
  dislodged: "text-warning",
  disband: "text-danger",
  remove: "text-danger",
}

/** Board features off: what changed in the latest turn, in place of the "Update the board" checklist. */
export function LastTurnCard({ view, onShowHistory }: { view: GameView; onShowHistory?: () => void }) {
  const turn = view.lastTurn
  const [open, setOpen] = useState(true)
  if (!turn) return null
  const { items, captured, coinFlip } = turn.summary
  const byPower = new Map<Power, SummaryItem[]>()
  for (const it of items) byPower.set(it.power, [...(byPower.get(it.power) ?? []), it])
  const changes = items.length + captured.length
  const italySeat = coinFlip ? view.participants.find((p) => p.seat === coinFlip.italyToSeat) : undefined

  return (
    <Card className="p-4">
      <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>
          <span className="block font-display text-lg font-semibold">Last turn</span>
          <span className="block text-sm text-text-2">
            {turn.label} · {changes === 0 ? "nothing changed" : `${changes} change${changes === 1 ? "" : "s"}`}
          </span>
        </span>
        <span className="text-sm text-accent underline underline-offset-[3px]">{open ? "Hide" : "Show"}</span>
      </button>
      {open ? (
        <div className="mt-3 space-y-3">
          {changes === 0 ? <p className="text-sm text-text-2">Every unit held.</p> : null}
          {[...byPower.entries()].map(([power, rows]) => (
            <div key={power}>
              <p className="flex items-center gap-2 text-sm font-medium text-text-2">
                <span className="h-3 w-3 rounded-full border" style={{ background: POWER_COLORS[power].fill, borderColor: POWER_COLORS[power].stroke }} aria-hidden />
                {powerName(power)}
              </p>
              <ul className="mt-1 space-y-0.5 pl-5">
                {rows.map((r, i) => (
                  <li key={i} className={`font-mono text-sm ${TONE[r.kind]}`}>
                    {r.text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {captured.length ? (
            <div>
              <p className="text-sm font-medium text-text-2">Supply centers changed hands</p>
              <ul className="mt-1 space-y-0.5 pl-5 text-sm">
                {captured.map((c) => (
                  <li key={c.province}>
                    {placeName(c.province)}: {c.from ? powerName(c.from) : "neutral"} → {powerName(c.to)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {coinFlip ? <p className="text-sm">Coin flip: {italySeat?.name ?? `seat ${coinFlip.italyToSeat + 1}`} controls Italy from next Spring.</p> : null}
          {onShowHistory ? (
            <button className={`${linkCls} -my-2 text-left`} onClick={onShowHistory}>
              See every order and why in History ›
            </button>
          ) : null}
        </div>
      ) : null}
    </Card>
  )
}
