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
import { Board, CenterCounts } from "@/map/Board"
import type { GameView, LobbyView } from "@/server/games"
import { api } from "./api"
import { ChecklistBanner } from "./ChecklistBanner"
import { gameClockText, gameClockTone, useGameClock } from "./GameLimit"
import { drawnForRecord } from "./HistoryView"
import { formatClock, useCountdown } from "./hooks"
import { Button, Card } from "./kit"
import { LastTurnCard } from "./LastTurnCard"
import { MapLayout } from "./layout"
import { outcome as outcomeOf } from "./result"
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

/** A power's flag in the dispatch list: a small block in its colors. */
function Flag({ power, size }: { power: Power; size: string }) {
  const c = POWER_COLORS[power]
  return <span className={`${size} shrink-0 border-[1.5px] ring-1 ring-line-strong`} style={{ background: c.fill, borderColor: c.stroke }} aria-hidden />
}

/** A wax seal with a tick: this power's orders are in. */
function Seal({ size }: { size: string }) {
  return (
    <svg viewBox="0 0 30 30" className={`${size} shrink-0`} aria-hidden>
      <circle cx="15" cy="15" r="13" className="fill-accent" />
      <circle cx="15" cy="15" r="9" fill="none" className="stroke-accent-text" strokeOpacity="0.7" strokeWidth="1.4" />
      <path d="M10.5 15.5l3 3 6-7" fill="none" className="stroke-accent-text" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const THEME_KEY = "tv-theme"
const readTheme = (): "night" | "day" => {
  try {
    return localStorage.getItem(THEME_KEY) === "day" ? "day" : "night"
  } catch {
    return "night"
  }
}

/** The TV runs the night palette (dim living rooms) unless someone switches it to day. */
function useTvTheme(enabled: boolean) {
  // The table view only renders in the browser (after the game loads), so the saved choice can be read up front.
  const [theme, setTheme] = useState<"night" | "day">(() => (enabled && typeof window !== "undefined" ? readTheme() : "night"))
  useEffect(() => {
    if (!enabled) return
    const root = document.documentElement
    root.dataset.theme = theme
    return () => {
      delete root.dataset.theme
    }
  }, [enabled, theme])
  const toggle = () => {
    const next = theme === "night" ? "day" : "night"
    setTheme(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      // Private mode: the choice lasts until the page reloads.
    }
  }
  return { theme, toggle }
}

/** Before the game starts: who has joined, big enough to read across the room. No invite code: this page is public. */
export function TvLobby({ view }: { view: LobbyView }) {
  useWakeLock(true)
  useTvTheme(true)
  const players = view.lobby.members.filter((m) => m.plays)
  return (
    <main className="min-h-dvh bg-bg px-[4vw] py-[4vh] text-text">
      <header className="border-b-2 border-text pb-[1.1em] shadow-[0_5px_0_-3px_var(--text)]">
        <p className="eyebrow text-[clamp(0.75rem,0.95vw,1.25rem)]">
          {view.game.name} · {view.game.code}
        </p>
        <h1 className="font-display text-[clamp(2rem,3.4vw,4.75rem)] font-semibold leading-tight">Waiting for players</h1>
        <p className="text-[clamp(1rem,1.5vw,2rem)] italic text-text-2">
          {players.length} joined{view.lobby.countMode === "fixed" ? ` of ${view.lobby.playerCount}` : ""}. The game creator starts the game when everyone has a power.
        </p>
      </header>
      <ul className="mt-[3vh] grid grid-cols-2 gap-x-[4vw] text-[clamp(1rem,1.8vw,2.4rem)]">
        {view.lobby.members.map((m) => (
          <li key={m.id} className="flex items-baseline justify-between gap-4 border-b border-line py-[0.5em]">
            <span className="font-display font-semibold">{m.name}</span>
            <span className="italic text-text-2">
              {m.powers.length ? m.powers.map(powerName).join(" + ") : m.plays ? "No power yet" : "game master"}
            </span>
          </li>
        ))}
      </ul>
    </main>
  )
}

export function TableView({ code, view, serverNow, refresh, embedded = false }: { code: string; view: GameView; serverNow: () => number; refresh: () => void; embedded?: boolean }) {
  const { turns, selected, select } = useTurnCarousel(code, view)
  const left = useCountdown(view.phase.deadlineAt, serverNow, () => setTimeout(refresh, 600))
  const gameLeft = useGameClock(view, serverNow, () => setTimeout(refresh, 600))
  const fullscreen = useFullscreen()
  useWakeLock(!embedded)
  const theme = useTvTheme(!embedded)
  const host = useSyncExternalStore(noSubscribe, () => window.location.host, () => "")

  const tv = !embedded
  // Sizes that read from across a room on a TV, and stay normal on a phone.
  const t = {
    title: tv ? "text-[clamp(2rem,3.4vw,4.75rem)]" : "text-[26px]",
    banner: tv ? "text-[clamp(1.3rem,2vw,2.75rem)]" : "text-lg",
    timer: tv ? "text-[clamp(2.5rem,4.6vw,6.25rem)]" : "text-[26px]",
    head: tv ? "text-[clamp(1rem,1.35vw,1.8rem)]" : "text-sm",
    row: tv ? "text-[clamp(1rem,1.5vw,2rem)]" : "text-base",
    // The eyebrow and the rubrics: their own size on a phone, scaled up for a TV.
    small: tv ? "text-[clamp(0.75rem,0.95vw,1.25rem)]" : "",
    flag: tv ? "h-[0.75em] w-[1.05em]" : "h-3 w-4",
    seal: tv ? "h-[1.1em] w-[1.1em]" : "h-5 w-5",
  }

  const finished = view.game.status !== "active"
  const ended = view.game.result ? outcomeOf(view.game.result, view.participants) : null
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

  const tone = left === null ? "text-text" : left < 60 ? "text-danger" : left < 300 ? "text-warning" : "text-text"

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
      <button className="h-11 w-11 shrink-0 rounded-sm border border-line-strong bg-surface font-display text-lg disabled:opacity-40" onClick={() => go(pos - 1)} disabled={pos === 0} aria-label="Earlier turn">
        ‹
      </button>
      <div className="relative flex min-w-0 gap-1.5 overflow-x-auto p-1 [scrollbar-width:none]" role="group" aria-label="Turns">
        {turns.map((tr, i) => (
          <button
            key={tr.id}
            ref={(el) => {
              itemRefs.current[i] = el
            }}
            onClick={() => select(i)}
            aria-pressed={selected === i}
            className={`min-h-11 shrink-0 rounded-sm border px-3 py-1 text-left leading-tight ${itemText} ${selected === i ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface hover:bg-surface-2"}`}
          >
            {/* The button is named by its text, so the two lines need a space between them. */}
            <span className="block whitespace-nowrap font-semibold">{tr.when}</span>{" "}
            <span className="block whitespace-nowrap opacity-75">{KIND_LABEL[tr.kind]}</span>
          </button>
        ))}
        <button
          ref={(el) => {
            itemRefs.current[count] = el
          }}
          onClick={() => select(null)}
          aria-pressed={selected === null}
          className={`min-h-11 shrink-0 rounded-sm border border-dashed px-3 py-1 text-left italic leading-tight text-text-3 ${itemText} ${selected === null ? "border-accent bg-surface-2" : "border-line-strong"}`}
        >
          <span className="block whitespace-nowrap font-semibold">{current.when}</span>{" "}
          <span className="block whitespace-nowrap">{current.kind}</span>
        </button>
      </div>
      <button className="h-11 w-11 shrink-0 rounded-sm border border-line-strong bg-surface font-display text-lg disabled:opacity-40" onClick={() => go(pos + 1)} disabled={pos === count} aria-label="Later turn">
        ›
      </button>
    </div>
  )

  const banner = shown ? (
    <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center p-[1.2vw]">
      <p
        className={`border border-text bg-surface px-[1.2em] py-[0.3em] font-display font-semibold text-text shadow-[0_0_0_3px_var(--surface),0_0_0_4px_var(--text),0_8px_24px_var(--shadow)] ${t.banner}`}
        role="status"
      >
        {shown.when} · {BANNER[shown.kind]}
      </p>
    </div>
  ) : null

  const header = (
    <header className="border-b-2 border-text pb-[1.1em] shadow-[0_5px_0_-3px_var(--text)]">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={`eyebrow ${t.small}`}>
            {view.game.name} · game {view.game.code}
            {tv && host ? <span className="normal-case italic tracking-normal"> · watch at {host}</span> : null}
          </p>
          <h1 className={`font-display font-semibold leading-[1.02] ${t.title}`}>{finished ? "Game over" : view.phase.label}</h1>
          {gameLeft !== null ? <p className={`italic tabular-nums ${t.head} ${gameClockTone(gameLeft)}`}>{gameClockText(gameLeft)}</p> : null}
        </div>
        {left !== null && !finished ? (
          <div className={`shrink-0 text-right tabular-nums ${tone}`} aria-live="polite">
            {left === 0 ? (
              <span className={`italic ${t.head}`}>Time&apos;s up</span>
            ) : (
              <>
                <span className={`block font-display leading-[0.95] ${t.timer}`}>{formatClock(left)}</span>
                <span className={`block italic text-text-2 ${t.head}`}>to go</span>
              </>
            )}
          </div>
        ) : null}
      </div>
    </header>
  )

  const rubric = `rubric ${t.small}`

  const waiting =
    !finished && required.length ? (
      <section>
        <div className="flex items-baseline justify-between gap-3 pb-[0.4em]">
          <h2 className={rubric}>Dispatches</h2>
          <p className={`italic ${ready === required.length ? "text-success" : "text-accent"} ${t.head}`}>
            {ready === required.length ? "Everyone is in. Adjudicating…" : `Waiting on ${required.length - ready} of ${required.length}`}
          </p>
        </div>
        <ul className="border-b border-line">
          {required.map((p) => (
            <li key={p.power} className={`flex min-h-[2.3em] items-center gap-[0.7em] border-t border-line ${t.row}`}>
              <Flag power={p.power} size={t.flag} />
              <span className="w-[7.5em] shrink-0 truncate uppercase tracking-[0.08em]">{powerName(p.power)}</span>
              <span className="min-w-0 flex-1 truncate italic text-text-2">{p.playerName ?? ""}</span>
              {p.submitted ? (
                <span className="flex shrink-0 items-center gap-[0.35em] text-success">
                  <Seal size={t.seal} />
                  Sealed
                </span>
              ) : (
                <span className="shrink-0 italic text-accent">writing…</span>
              )}
            </li>
          ))}
        </ul>
      </section>
    ) : null

  const outcome = ended ? (
    <Card className="p-4">
      <p className={`font-display font-semibold ${t.banner}`}>{ended.title}</p>
      {ended.detail ? <p className={`italic text-text-2 ${t.row}`}>{ended.detail}</p> : null}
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
      <MapLayout
        map={
          <div className="relative">
            <div className="border border-text bg-surface p-[3px]">
              <div className="overflow-hidden border border-[var(--map-line)]">
                {/* Full names where there's room to read them: a laptop, or a phone once it's zoomed in. */}
                <Board units={map.units} owners={map.owners} dislodged={map.dislodged} orders={map.orders} labels="auto" />
              </div>
            </div>
            {banner}
          </div>
        }
      >
        {carousel}
        {waiting}
        {boardCard}
      </MapLayout>
    )
  }

  return (
    <main className="flex w-full flex-1 flex-col gap-4 p-3 lg:h-[calc(100dvh-1.75rem)] lg:flex-none lg:flex-row lg:gap-[2.4vw] lg:overflow-hidden lg:px-[2.4vw] lg:py-[1.6vw]">
      {/* Small screens: phase and timer above the map. */}
      <div className="lg:hidden">{header}</div>
      <section className="relative aspect-[610/560] min-h-0 min-w-0 lg:aspect-auto lg:flex-1">
        {/* The map plate hugs the map: as tall as the screen allows, centred in its column. */}
        <div className="absolute inset-0 flex justify-center">
          <div className="relative aspect-[610/560] h-full max-w-full border-2 border-text bg-surface p-[5px]">
            <div className="flex h-full flex-col overflow-hidden border border-[var(--map-line)]">
              <Board units={map.units} owners={map.owners} dislodged={map.dislodged} orders={map.orders} fill labels="full" showCounts={false} />
            </div>
            {banner}
          </div>
        </div>
      </section>
      {/* The sidebar holds the turns carousel too, so the map gets the screen's full height. */}
      <aside className="flex min-h-0 flex-col gap-5 lg:w-[34vw] lg:gap-[1.6vw] lg:overflow-y-auto">
        <div className="hidden lg:block">{header}</div>
        {outcome}
        {waiting}
        <section className="space-y-[0.5em]">
          <div className="flex items-center justify-between gap-2">
            <h2 className={rubric}>Turns</h2>
            <span className="flex gap-1">
              <Button variant="ghost" className="px-2 text-sm" onClick={theme.toggle}>
                {theme.theme === "night" ? "Day" : "Night"}
              </Button>
              {fullscreen.supported ? (
                <Button variant="ghost" className="px-2 text-sm" onClick={fullscreen.toggle}>
                  {fullscreen.on ? "Exit fullscreen" : "Fullscreen"}
                </Button>
              ) : null}
            </span>
          </div>
          <div className="flex items-center gap-2">{carousel}</div>
        </section>
        {boardCard}
        <section className="mt-auto space-y-[0.6em] border-t-2 border-text pt-[0.9em]">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className={rubric}>Supply centers</h2>
            <span className={`italic text-text-2 ${t.small}`}>{shown ? "as they stand now · " : ""}18 to win</span>
          </div>
          {/* Always the standings now, like the heading above: not the earlier turn the map may be showing. */}
          <CenterCounts owners={view.state.owners} large />
        </section>
      </aside>
    </main>
  )
}
