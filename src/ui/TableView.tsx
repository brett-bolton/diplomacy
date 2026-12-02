"use client"

// The table view: the game on a shared screen (a TV in the living room) while
// everyone plays on their phones. A big map with supply-center counts, the phase
// and timer, who's still ordering (never what), and a carousel of every turn:
// pick one to see its orders on the map. A turn is shown by itself as soon as
// it's adjudicated. Spectators get the same view, sized for a
// phone, on their Board tab.

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { Power } from "@/engine/types"
import { POWER_COLORS } from "@/map/colors"
import { Board } from "@/map/Board"
import type { GameView } from "@/server/games"
import { api } from "./api"
import { ChecklistBanner } from "./ChecklistBanner"
import { drawnForRecord } from "./HistoryView"
import { formatClock, useCountdown } from "./hooks"
import { Button, Card } from "./kit"
import { LastTurnCard } from "./LastTurnCard"
import { turnsFrom, type Turn } from "./table"
import { powerName } from "./text"

/** How long a newly adjudicated turn stays on the map before it returns to the turn in progress. */
export const REVEAL_MS = 15_000

/**
 * Every adjudicated turn, and which one the map shows (null: the turn in
 * progress). A turn that resolves while the screen is up is shown by itself
 * for a while; picking a turn by hand holds it.
 */
function useTurnCarousel(code: string, view: GameView) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [auto, setAuto] = useState(false)
  const seen = useRef<number | null | undefined>(undefined)
  const seq = view.phase.seq
  const status = view.game.status

  useEffect(() => {
    let cancelled = false
    api
      .history(code)
      .then((h) => {
        if (cancelled) return
        const all = turnsFrom(h)
        setTurns(all)
        const id = all.at(-1)?.id ?? null
        // Not on first load: only when a turn resolves while the screen is up.
        if (seen.current !== undefined && id !== null && id !== seen.current) {
          setSelected(all.length - 1)
          setAuto(true)
        }
        seen.current = id
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [code, seq, status])

  useEffect(() => {
    if (!auto || selected === null) return
    const t = setTimeout(() => {
      setSelected(null)
      setAuto(false)
    }, REVEAL_MS)
    return () => clearTimeout(t)
  }, [auto, selected])

  return {
    turns,
    selected: selected !== null && selected < turns.length ? selected : null,
    select: (i: number | null) => {
      setSelected(i)
      setAuto(false)
    },
  }
}

const KIND_LABEL: Record<Turn["kind"], string> = { orders: "orders", retreats: "retreats", builds: "builds" }
const BANNER: Record<Turn["kind"], string> = { orders: "the orders", retreats: "the retreats", builds: "builds and disbands" }

/** Keep the screen on while the table view is open (where the browser allows it). */
function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !("wakeLock" in navigator)) return
    let lock: WakeLockSentinel | null = null
    let done = false
    const request = async () => {
      try {
        const l = await navigator.wakeLock.request("screen")
        if (done) l.release().catch(() => {})
        else lock = l
      } catch {
        // Not allowed right now (e.g. the tab is hidden); try again when it's visible.
      }
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") request()
    }
    request()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      done = true
      document.removeEventListener("visibilitychange", onVisible)
      lock?.release().catch(() => {})
    }
  }, [enabled])
}

const noSubscribe = () => () => {}
const onFullscreenChange = (cb: () => void) => {
  document.addEventListener("fullscreenchange", cb)
  return () => document.removeEventListener("fullscreenchange", cb)
}

function useFullscreen() {
  const on = useSyncExternalStore(onFullscreenChange, () => !!document.fullscreenElement, () => false)
  const supported = useSyncExternalStore(noSubscribe, () => !!document.fullscreenEnabled, () => false)
  const toggle = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen().catch(() => {})
  }
  return { on, supported, toggle }
}

function Dot({ power, size }: { power: Power; size: string }) {
  const c = POWER_COLORS[power]
  return <span className={`${size} shrink-0 rounded-full border ring-1 ring-line-strong`} style={{ background: c.fill, borderColor: c.stroke }} aria-hidden />
}

export function TableView({ code, view, serverNow, refresh, embedded = false }: { code: string; view: GameView; serverNow: () => number; refresh: () => void; embedded?: boolean }) {
  const { turns, selected, select } = useTurnCarousel(code, view)
  const left = useCountdown(view.phase.deadlineAt, serverNow, () => setTimeout(refresh, 600))
  const fullscreen = useFullscreen()
  useWakeLock(!embedded)
  const host = useSyncExternalStore(noSubscribe, () => window.location.host, () => "")

  const tv = !embedded
  // Sizes that read from across a room on a TV, and stay normal on a phone.
  const t = {
    title: tv ? "text-[clamp(1.5rem,2.4vw,3.25rem)]" : "text-lg",
    timer: tv ? "text-[clamp(2.25rem,4.5vw,6rem)]" : "text-3xl",
    head: tv ? "text-[clamp(1rem,1.3vw,1.75rem)]" : "text-sm",
    row: tv ? "text-[clamp(1rem,1.5vw,2rem)]" : "text-[15px]",
    small: tv ? "text-[clamp(0.8rem,1vw,1.3rem)]" : "text-xs",
    dot: tv ? "h-[clamp(0.9rem,1.2vw,1.6rem)] w-[clamp(0.9rem,1.2vw,1.6rem)]" : "h-3.5 w-3.5",
  }

  const finished = view.game.status !== "active"
  const result = view.game.result
  const winnerSeat = result?.kind === "victory" ? view.participants.find((p) => p.seat === result.seat) : undefined
  const required = view.powers.filter((p) => p.required)
  const ready = required.filter((p) => p.submitted).length

  const shown = selected !== null ? turns[selected] : null
  const live = { units: view.state.units, owners: view.state.owners, dislodged: view.state.dislodged.map((d) => d.unit), orders: [] }
  const map = shown
    ? shown.kind === "builds"
      ? { ...shown.after, orders: [] }
      : { ...shown.before, orders: shown.entries[0].record ? drawnForRecord(shown.entries[0].record) : [] }
    : finished && turns.length
      ? { ...turns.at(-1)!.after, orders: [] } // the final position
      : live

  const tone =
    left === null ? "bg-surface-2 text-text" : left === 0 ? "bg-danger text-white" : left < 60 ? "bg-danger-soft text-danger" : left < 300 ? "bg-warning-soft text-warning" : "bg-surface-2 text-text"

  // The carousel: every past turn, then the turn in progress (greyed out), or the final position once the game is over.
  const count = turns.length
  const pos = selected ?? count
  const go = (to: number) => select(to >= count ? null : Math.max(0, to))
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  // Keep the chosen turn in view by scrolling the carousel only (never the page).
  useEffect(() => {
    const el = itemRefs.current[pos]
    const box = el?.parentElement
    if (!el || !box) return
    const start = el.offsetLeft
    const end = start + el.offsetWidth
    const left = start < box.scrollLeft ? start : end > box.scrollLeft + box.clientWidth ? end - box.clientWidth : box.scrollLeft
    if (left !== box.scrollLeft) box.scrollTo({ left, behavior: "smooth" })
  }, [pos, count])
  useEffect(() => {
    if (!tv) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return
      if (e.key === "ArrowLeft") go(pos - 1)
      else if (e.key === "ArrowRight") go(pos + 1)
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const current = finished ? { when: "Final", kind: "position" } : { when: view.phase.label.split(" · ")[0], kind: "in progress" }
  const itemText = tv ? "text-[clamp(0.85rem,1vw,1.3rem)]" : "text-sm"
  const carousel = (
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      <button className="h-9 w-9 shrink-0 rounded-full border border-line bg-surface text-lg disabled:opacity-40" onClick={() => go(pos - 1)} disabled={pos === 0} aria-label="Earlier turn">
        ‹
      </button>
      <div className="relative flex min-w-0 gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none]" role="group" aria-label="Turns">
        {turns.map((tr, i) => (
          <button
            key={tr.id}
            ref={(el) => {
              itemRefs.current[i] = el
            }}
            onClick={() => select(i)}
            aria-pressed={selected === i}
            aria-label={`${tr.when} ${KIND_LABEL[tr.kind]}`}
            className={`shrink-0 rounded-xl border px-3 py-1 text-left leading-tight ${itemText} ${selected === i ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface hover:bg-surface-2"}`}
          >
            <span className="block whitespace-nowrap font-semibold">{tr.when}</span>
            <span className="block whitespace-nowrap opacity-75">{KIND_LABEL[tr.kind]}</span>
          </button>
        ))}
        <button
          ref={(el) => {
            itemRefs.current[count] = el
          }}
          onClick={() => select(null)}
          aria-pressed={selected === null}
          aria-label={`${current.when} ${current.kind}`}
          className={`shrink-0 rounded-xl border border-dashed px-3 py-1 text-left leading-tight text-text-3 ${itemText} ${selected === null ? "border-accent bg-surface-2" : "border-line-strong"}`}
        >
          <span className="block whitespace-nowrap font-semibold">{current.when}</span>
          <span className="block whitespace-nowrap">{current.kind}</span>
        </button>
      </div>
      <button className="h-9 w-9 shrink-0 rounded-full border border-line bg-surface text-lg disabled:opacity-40" onClick={() => go(pos + 1)} disabled={pos === count} aria-label="Later turn">
        ›
      </button>
    </div>
  )

  const banner = shown ? (
    <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center p-[1.2vw]">
      <p className={`rounded-full bg-text px-[1.4em] py-[0.35em] font-semibold text-bg shadow-lg ${t.title}`} role="status">
        {shown.when} · {BANNER[shown.kind]}
      </p>
    </div>
  ) : null

  const header = (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`font-semibold ${t.title}`}>{finished ? "Game over" : view.phase.label}</p>
          <p className={`text-text-2 ${t.small}`}>
            {view.game.name} · game {view.game.code}
            {tv && host ? ` · watch at ${host}` : ""}
          </p>
        </div>
        {left !== null && !finished ? (
          <div className={`shrink-0 rounded-xl px-[0.5em] py-[0.15em] font-semibold tabular-nums ${tone} ${t.timer}`} aria-live="polite">
            {left === 0 ? <span className={t.head}>Time&apos;s up</span> : formatClock(left)}
          </div>
        ) : null}
      </div>
    </Card>
  )

  const waiting =
    !finished && required.length ? (
      <Card className="p-4">
        <p className={`mb-2 font-semibold ${t.head}`}>
          {ready === required.length ? "Everyone is in. Adjudicating…" : `Waiting on ${required.length - ready} of ${required.length}`}
        </p>
        <ul className="space-y-1.5">
          {required.map((p) => (
            <li key={p.power} className={`flex items-center justify-between gap-3 ${t.row}`}>
              <span className="flex min-w-0 items-center gap-2">
                <Dot power={p.power} size={t.dot} />
                <span className="truncate">
                  {powerName(p.power)}
                  {p.playerName ? <span className="text-text-3"> · {p.playerName}</span> : null}
                </span>
              </span>
              <span className={p.submitted ? "font-semibold text-success" : "text-text-3"}>{p.submitted ? "Ready ✓" : "Ordering…"}</span>
            </li>
          ))}
        </ul>
      </Card>
    ) : null

  const outcome = result ? (
    <Card className="p-4">
      <p className={`font-semibold ${t.title}`}>{result.kind === "draw" ? "The game ended in a draw" : `${winnerSeat?.name ?? "A player"} wins`}</p>
      {result.kind === "victory" ? <p className={`text-text-2 ${t.row}`}>{result.powers.map(powerName).join(", ")}</p> : null}
    </Card>
  ) : null

  const boardCard = (
    <>
      <ChecklistBanner view={view} code={code} onChanged={refresh} />
      <LastTurnCard view={view} />
    </>
  )

  if (embedded) {
    // (The game page already shows the result above the tabs.)
    return (
      <div className="space-y-3">
        <div className="relative">
          <Card className="overflow-hidden">
            <Board units={map.units} owners={map.owners} dislodged={map.dislodged} orders={map.orders} labels="full" />
          </Card>
          {banner}
        </div>
        {carousel}
        {waiting}
        {boardCard}
      </div>
    )
  }

  return (
    <main className="flex w-full flex-1 flex-col gap-3 p-3 lg:h-[calc(100dvh-1.75rem)] lg:flex-none lg:flex-row lg:gap-[1vw] lg:overflow-hidden lg:p-[1vw]">
      {/* Small screens: phase and timer above the map. */}
      <div className="lg:hidden">{header}</div>
      <section className="flex min-h-0 min-w-0 flex-col gap-[0.6vw] lg:flex-1">
        <div className="relative aspect-[610/560] min-h-0 lg:aspect-auto lg:flex-1">
          <Card className="absolute inset-0 overflow-hidden">
            <Board units={map.units} owners={map.owners} dislodged={map.dislodged} orders={map.orders} fill labels="full" />
          </Card>
          {banner}
        </div>
      </section>
      {/* The sidebar holds the turns carousel too, so the map gets the screen's full height. */}
      <aside className="flex min-h-0 flex-col gap-3 lg:w-[36vw] lg:gap-[1vw] lg:overflow-y-auto">
        <div className="hidden lg:block">{header}</div>
        <Card className="space-y-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className={`font-semibold ${t.head}`}>Turns</p>
            {fullscreen.supported ? (
              <Button variant="ghost" className="min-h-8 px-2 text-sm" onClick={fullscreen.toggle}>
                {fullscreen.on ? "Exit fullscreen" : "Fullscreen"}
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">{carousel}</div>
        </Card>
        {outcome}
        {waiting}
        {boardCard}
      </aside>
    </main>
  )
}
