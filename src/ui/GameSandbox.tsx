"use client"

// The in-game Sandbox: the game's own position, played forward through orders
// for every power with the same rules engine as the real game: movement, then
// any retreats, then Winter builds and disbands after Fall. Units only appear,
// move or disappear through orders. Nothing here leaves the device.

import { useMemo, useState } from "react"
import { adjustmentDelta } from "@/engine/adjudicate/adjust"
import type { AdjustmentOrder, RetreatOrder } from "@/engine/orders"
import { legalOrderOptions } from "@/engine/orders/legal"
import { closedProvinces, resolvePhase, unplayedPowers, type GameState, type PhaseRecord } from "@/engine/phase"
import { POWERS, locKey, type Power, type ProvinceId, type Unit } from "@/engine/types"
import { POWER_COLORS } from "@/map/colors"
import { Board, type DrawnOrder } from "@/map/Board"
import { drawnForRecord, Results } from "./HistoryView"
import { Button, Card, Sheet } from "./kit"
import { MapLayout } from "./layout"
import { AdjustmentEditor, reachText, RetreatEditor, toDrawn, UnitSheet } from "./OrdersPanel"
import { orderPlain, powerName, unitLabelFull, unitName, type AnyOrder } from "./text"
import { useOrderPicker } from "./useOrderPicker"

type Orders = Partial<Record<Power, AnyOrder[]>>
type Outcome = { records: PhaseRecord[]; next: GameState }

const ordersFrom = (drafts: { power: Power; orders: AnyOrder[] }[]): Orders => Object.fromEntries(drafts.map((d) => [d.power, d.orders]))

/** "Spring 1902", "Spring 1902 retreats", "Winter 1902". */
export function sandboxLabel(s: Pick<GameState, "year" | "season" | "phase">): string {
  const season = s.season === "spring" ? "Spring" : s.season === "fall" ? "Fall" : "Winter"
  return `${season} ${s.year}${s.phase === "retreat" ? " retreats" : ""}`
}

function PowerHeading({ power, note }: { power: Power; note?: string }) {
  const c = POWER_COLORS[power]
  return (
    <p className="flex min-h-8 items-center gap-2">
      <span className="h-3.5 w-3.5 rounded-full border" style={{ background: c.fill, borderColor: c.stroke }} aria-hidden />
      <span className="font-semibold">{powerName(power)}</span>
      {note ? <span className="text-xs text-text-3">{note}</span> : null}
    </p>
  )
}

export function GameSandbox({ game, myOrders, intro }: { game: GameState; myOrders: { power: Power; orders: AnyOrder[] }[]; intro: string }) {
  const [state, setState] = useState<GameState>(() => structuredClone(game))
  const [orders, setOrders] = useState<Orders>(() => ordersFrom(myOrders))
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [show, setShow] = useState<"orders" | "result">("orders")

  const units = state.units
  const closed = useMemo(() => closedProvinces(state), [state])
  const unplayed = useMemo(() => new Set(unplayedPowers(state)), [state])
  const owners = useMemo(() => new Map(Object.entries(state.owners)) as Map<ProvinceId, Power>, [state.owners])

  const setPowerOrders = (power: Power, list: AnyOrder[]) => setOrders((o) => ({ ...o, [power]: list }))
  const orderFor = (u: Unit) => orders[u.power]?.find((o) => "unit" in o && o.unit === u.location.province)
  const picker = useOrderPicker({
    units,
    closed,
    canSelect: (u) => state.phase === "movement" && !unplayed.has(u.power),
    onOrder: (o) => {
      const power = units.find((u) => u.location.province === o.unit)!.power
      setPowerOrders(power, [...(orders[power] ?? []).filter((x) => !("unit" in x) || x.unit !== o.unit), o])
    },
  })
  const { sel, opt, step, setStep, targets } = picker

  function adjudicate() {
    const given = new Map<Power, AnyOrder[]>()
    for (const p of POWERS) if (orders[p]?.length) given.set(p, orders[p]!)
    const { records, state: next } = resolvePhase(state, given)
    setOutcome({ records, next })
    setShow("result")
    window.scrollTo({ top: 0 })
  }

  function continueFrom(next: GameState) {
    setState(next)
    setOrders({})
    setOutcome(null)
    setShow("orders")
    window.scrollTo({ top: 0 })
  }

  const resetBoard = () => {
    setState(structuredClone(game))
    setOrders(ordersFrom(myOrders))
    setOutcome(null)
    setShow("orders")
  }

  // ---------------------------------------------------------------- results
  if (outcome) {
    const { records, next } = outcome
    const first = records[0]
    return (
      <MapLayout
        top={
          <>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-[26px] font-semibold leading-tight">Results</h1>
                <p className="text-sm text-text-2">{records.map(sandboxLabel).join(" → ")}</p>
              </div>
              <Button variant="ghost" onClick={() => setOutcome(null)}>
                Edit orders
              </Button>
            </div>
            <div className="flex gap-1.5">
              {(["orders", "result"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setShow(k)}
                  className={`min-h-10 flex-1 rounded-sm border text-[15px] ${show === k ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface"}`}
                >
                  {k === "orders" ? "Orders" : "Result"}
                </button>
              ))}
            </div>
          </>
        }
        map={
          <Card className="overflow-hidden">
            {show === "orders" ? (
              <Board key="orders" units={first.before.units} owners={first.before.owners} dislodged={first.before.dislodged.map((d) => d.unit)} orders={drawnForRecord(first)} />
            ) : (
              <Board key="result" units={next.units} owners={next.owners} dislodged={next.dislodged.map((d) => d.unit)} />
            )}
          </Card>
        }
      >
        {records.map((r, i) => (
          <div key={i} className="space-y-3">
            {records.length > 1 ? <h2 className="pt-1 font-display text-lg font-semibold">{sandboxLabel(r)}</h2> : null}
            {r.auto ? <p className="text-sm text-text-2">Nobody had a choice to make, so this resolved automatically.</p> : null}
            <Results record={r} units={r.before.units} year={r.year} />
          </div>
        ))}
        {next.result ? (
          <Card className="p-4">
            <p className="font-semibold">{next.result.kind === "victory" ? `${next.result.powers.map(powerName).join(", ")} would win the game` : "The game would end in a draw"}</p>
            <p className="text-sm text-text-2">Use Reset Board to start again from the real game.</p>
          </Card>
        ) : (
          <>
            <Button className="w-full" onClick={() => continueFrom(next)}>
              Continue to {sandboxLabel(next)}
            </Button>
            <p className="text-center text-xs text-text-3">Continuing keeps the units where they ended up, ready for the next set of orders.</p>
          </>
        )}
      </MapLayout>
    )
  }

  // ---------------------------------------------------------------- orders
  const label = sandboxLabel(state)
  const hasOrders = POWERS.some((p) => orders[p]?.length)
  let map: { units: Unit[]; dislodged?: Unit[]; drawn?: DrawnOrder[]; highlight?: Parameters<typeof Board>[0]["highlight"] }
  if (state.phase === "movement") {
    const drawn = POWERS.flatMap((p) => (orders[p] ?? []).flatMap((o) => ("unit" in o && units.some((u) => u.location.province === o.unit) ? [toDrawn(o, p, units)] : [])))
    const selectable = units.filter((u) => !unplayed.has(u.power)).map((u) => u.location.province)
    map = { units, drawn, highlight: { selectable: sel ? undefined : selectable, selected: picker.selected ?? undefined, targets } }
  } else if (state.phase === "retreat") {
    const dislodged = state.dislodged.map((d) => d.unit)
    const drawn = POWERS.flatMap((p) => (orders[p] ?? []).filter((o) => o.kind === "retreat").map((o) => toDrawn(o, p, dislodged)))
    map = { units, dislodged, drawn, highlight: { targets: state.dislodged.flatMap((d) => d.retreatOptions.map(locKey)) } }
  } else {
    const planned: Unit[] = POWERS.flatMap((p) =>
      (orders[p] ?? []).flatMap((o) => (o.kind === "build" ? [{ power: p, type: o.unitType, location: o.at }] : [])),
    )
    map = { units: [...units, ...planned] }
  }

  const movementPowers = POWERS.filter((p) => units.some((u) => u.power === p))
  const retreatPowers = POWERS.filter((p) => state.dislodged.some((d) => d.unit.power === p))
  const adjustPowers = POWERS.filter((p) => !unplayed.has(p) && adjustmentDelta(p, owners, units) !== 0)

  return (
    <MapLayout
      top={
        <>
          <div>
            <h1 className="font-display text-[26px] font-semibold leading-tight">Sandbox</h1>
            <p className="text-sm text-text-2">{intro}</p>
          </div>

          <Card className="p-3">
            <p className="font-semibold">{label}</p>
            <p className="text-xs text-text-3">
              {state.phase === "movement"
                ? "Give orders to any power's units. Adjudicate to see what happens and move on."
                : state.phase === "retreat"
                  ? "Choose where each dislodged unit retreats, or disband it. Adjudicate to move on."
                  : "Choose builds and disbands for each power. Adjudicate to move on to Spring."}
            </p>
          </Card>
        </>
      }
      map={
        <Card className="overflow-hidden">
          <Board units={map.units} owners={state.owners} dislodged={map.dislodged} orders={map.drawn} highlight={map.highlight} onProvinceClick={state.phase === "movement" ? picker.onMapClick : undefined} />
        </Card>
      }
    >
      {state.phase === "movement"
        ? movementPowers.map((p) => (
            <Card key={p} className="p-3">
              <PowerHeading power={p} note={unplayed.has(p) ? "not played — holds" : undefined} />
              <div className="mt-1 space-y-1.5">
                {units
                  .filter((u) => u.power === p)
                  .map((u) => {
                    const o = orderFor(u)
                    if (unplayed.has(p)) {
                      return (
                        <div key={u.location.province} className="rounded-xl border border-line px-3 py-2">
                          <span className="block font-medium">{unitLabelFull(u)}</span>
                          <span className="block text-sm text-text-2">Holds</span>
                        </div>
                      )
                    }
                    const options = legalOrderOptions(units, u.location.province, { closed })
                    return (
                      <button
                        key={u.location.province}
                        className={`block w-full rounded-xl border px-3 py-2 text-left ${o ? "border-success bg-success-soft" : "border-line bg-surface hover:bg-surface-2"}`}
                        onClick={() => picker.select(u.location.province)}
                        aria-label={`${unitLabelFull(u)}: ${o ? orderPlain(o, units) : "holds"}`}
                      >
                        <span className="block font-medium">{unitLabelFull(u)}</span>
                        <span className={`block text-sm ${o ? "font-medium text-success" : "text-text-2"}`}>{o ? orderPlain(o, units) : "Holds"}</span>
                        {!o ? <span className="block text-xs text-text-3">Can reach: {reachText(options, true)}</span> : null}
                      </button>
                    )
                  })}
              </div>
            </Card>
          ))
        : null}

      {state.phase === "retreat"
        ? retreatPowers.map((p) => (
            <Card key={p} className="space-y-2 p-3">
              <PowerHeading power={p} />
              <RetreatEditor state={state} power={p} orders={(orders[p] ?? []) as RetreatOrder[]} onChange={(o) => setPowerOrders(p, o)} showMap={false} />
            </Card>
          ))
        : null}
      {state.phase === "retreat" ? <p className="text-xs text-text-3">If two units retreat to the same place, both are disbanded.</p> : null}

      {state.phase === "adjustment"
        ? adjustPowers.map((p) => (
            <Card key={p} className="space-y-2 p-3">
              <PowerHeading power={p} />
              <AdjustmentEditor state={state} power={p} orders={(orders[p] ?? []) as AdjustmentOrder[]} onChange={(o) => setPowerOrders(p, o)} showMap={false} who={powerName(p)} />
            </Card>
          ))
        : null}

      <div className="grid grid-cols-2 gap-2">
        <Button onClick={resetBoard}>Reset Board</Button>
        <Button disabled={!hasOrders} onClick={() => setOrders({})}>
          Clear orders
        </Button>
      </div>
      <Button variant="primary" className="sticky bottom-3 w-full" onClick={adjudicate}>
        Adjudicate Sandbox {label}
      </Button>

      <Sheet open={!!sel} onClose={picker.close} title={sel ? `${powerName(sel.power)} · ${unitName(sel)}` : ""}>
        {sel && opt ? <UnitSheet unit={sel} opt={opt} units={units} step={step} setStep={setStep} setOrder={picker.setOrder} chooseMove={picker.chooseMove} /> : null}
      </Sheet>
    </MapLayout>
  )
}
