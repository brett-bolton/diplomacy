"use client"

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react"
import { adjustmentDelta, buildSites } from "@/engine/adjudicate/adjust"
import { PROVINCES, isValidUnitLocation } from "@/engine/map/standard"
import type { AdjustmentOrder, MovementOrder, RetreatOrder } from "@/engine/orders"
import type { GameState } from "@/engine/phase"
import { legalOrderOptions, type UnitOrderOptions } from "@/engine/orders/legal"
import { locKey, type Coast, type Location, type Power, type ProvinceId, type Unit } from "@/engine/types"
import type { DrawnOrder } from "@/map/Board"
import { Board, PieceIcon } from "@/map/Board"
import type { GameView } from "@/server/games"
import { api, ApiError } from "./api"
import { Button, Card, Choice, ChoiceList, ErrorText, Pill, Plate, SealIcon, Segmented, Sheet, linkCls, tabClass } from "./kit"
import { MapLayout } from "./layout"
import { abbr, newRequestId, orderNotation, orderPlain, placeName, placeWithAbbr, powerName, unitLabel, unitLabelFull, unitName, type AnyOrder } from "./text"

type Drafts = Record<string, AnyOrder[]>

/**
 * The orders as last edited on this device, per game and phase. The Orders tab
 * is rebuilt each time it's opened, and the polled game can be a few seconds
 * behind a draft that was only just saved: coming back from another tab must
 * show what the player wrote, not that older copy (their next edit would save
 * it over the newer one).
 */
const edited = new Map<string, Drafts>()
const draftKey = (code: string, phaseId: number) => `${code}:${phaseId}`

/** The player's drafts for the open phase: as edited on this device if they have been, else the server's copy. */
export function draftsOnDevice(code: string, view: GameView): { power: Power; orders: AnyOrder[] }[] {
  const local = edited.get(draftKey(code, view.phase.id))
  // Once locked in, the server's copy is what counts.
  if (!local || view.myOrders.some((o) => o.status === "submitted")) return view.myOrders
  const all: Drafts = { ...Object.fromEntries(view.myOrders.map((o) => [o.power, o.orders])), ...local }
  return Object.entries(all).map(([power, orders]) => ({ power: power as Power, orders }))
}

/** `top` (the board checklist, last turn) goes above the orders: beside the map on a laptop. */
export function OrdersPanel({ view, code, onChanged, top }: { view: GameView; code: string; onChanged: () => void; top?: ReactNode }) {
  const state = view.state
  const myPowers = view.me.powers
  const required = view.powers.filter((p) => p.required && myPowers.includes(p.power)).map((p) => p.power)
  const allSubmitted = required.length > 0 && required.every((p) => view.powers.find((x) => x.power === p)?.submitted)

  // Drafts start from this device's own edits for the phase, or else from what the server has.
  const key = draftKey(code, view.phase.id)
  const [drafts, setDrafts] = useState<Drafts>(() => edited.get(key) ?? Object.fromEntries(view.myOrders.map((o) => [o.power, o.orders])))
  const latest = useRef(drafts)
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [saveError, setSaveError] = useState<string | null>(null)
  const [step, setStep] = useState<"edit" | "review" | "confirm">("edit")
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [activePower, setActivePower] = useState<Power | undefined>(required[0])
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  // This panel is one phase's orders (it is remounted for the next), so everything it sends names that phase.
  const phaseId = view.phase.id
  /** One id for this phase's submit, kept across retries. */
  const requestId = useRef<string | null>(null)

  const setPowerOrders = useCallback(
    (power: Power, orders: AnyOrder[]) => {
      const next = { ...latest.current, [power]: orders }
      latest.current = next
      edited.set(key, next)
      setDrafts(next)
      setSaving("saving")
      clearTimeout(timers.current[power])
      timers.current[power] = setTimeout(async () => {
        try {
          await api.saveDraft(code, phaseId, power, orders)
          setSaving("saved")
          setSaveError(null)
        } catch (e) {
          setSaving("error")
          setSaveError((e as Error).message)
          // The phase is over (timer, or everyone else is in): show the new one.
          if (e instanceof ApiError && e.status === 409) onChanged()
        }
      }, 400)
    },
    [code, phaseId, key, onChanged],
  )

  // With nothing to write, the Orders tab is still the player's map: the board as it stands, to look at while waiting.
  const board = (drawn: DrawnOrder[] = []) => (
    <Plate>
      <Board units={state.units} owners={state.owners} dislodged={state.dislodged.map((d) => d.unit)} orders={drawn} />
    </Plate>
  )
  if (view.game.status !== "active") {
    return (
      <MapLayout
        top={
          <>
            {top}
            <Card className="p-5 text-text-2">The game is over.</Card>
          </>
        }
        map={board()}
      />
    )
  }
  if (required.length === 0) {
    return (
      <MapLayout
        top={
          <>
            {top}
            <Card className="p-5">
              <p className="font-medium">No orders needed this phase</p>
              <p className="mt-1 text-sm text-text-2">You have nothing to decide right now. Waiting on the other players.</p>
              <Waiting view={view} />
            </Card>
          </>
        }
        map={board()}
      />
    )
  }

  if (allSubmitted) {
    // The player's own sealed moves and retreats, drawn on their map (builds and disbands are in the list).
    const orderedUnits = state.phase === "retreat" ? state.dislodged.map((d) => d.unit) : state.units
    // Once locked, the server's copy is what counts (the orders may have been sent from another tab).
    const locked: Drafts = { ...drafts, ...Object.fromEntries(view.myOrders.map((o) => [o.power, o.orders])) }
    const sealed = state.phase === "adjustment" ? [] : required.flatMap((p) => (locked[p] ?? []).filter((o) => state.phase === "movement" || o.kind === "retreat").map((o) => toDrawn(o, p, orderedUnits)))
    return (
      <MapLayout
        top={
          <>
            {top}
            <Card className="p-5">
              <p className="flex items-center gap-2 font-display text-lg font-semibold text-success">
                <SealIcon /> Orders locked in
              </p>
              <p className="mt-1 text-sm italic text-text-2">Sealed. Nobody sees anyone&apos;s orders until every player has submitted.</p>
              <Waiting view={view} />
            </Card>
          </>
        }
        map={board(sealed)}
      >
        <OrderList view={view} drafts={locked} powers={required} />
      </MapLayout>
    )
  }

  const power = activePower && required.includes(activePower) ? activePower : required[0]

  async function submit() {
    setSubmitting(true)
    setSubmitError(null)
    try {
      // Make sure the latest drafts are saved before locking.
      for (const p of required) {
        clearTimeout(timers.current[p])
        await api.saveDraft(code, phaseId, p, drafts[p] ?? [])
      }
      requestId.current ??= newRequestId()
      await api.submit(code, phaseId, requestId.current)
      setStep("edit")
      onChanged()
    } catch (e) {
      setSubmitError((e as Error).message)
      // The phase is over: nothing was locked in. Show the new one.
      if (e instanceof ApiError && e.status === 409) onChanged()
    } finally {
      setSubmitting(false)
    }
  }

  if (step !== "edit") {
    return (
      <Narrow top={top}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[26px] font-semibold leading-tight">Review orders</h2>
          <Button variant="ghost" onClick={() => setStep("edit")}>
            Keep editing
          </Button>
        </div>
        <OrderList view={view} drafts={drafts} powers={required} />
        <Button variant="primary" className="min-h-[50px] w-full" onClick={() => setStep("confirm")}>
          <SealIcon />
          Submit orders
        </Button>
        <Sheet open={step === "confirm"} onClose={() => setStep("review")} title="Lock in your orders?">
          <p className="text-base text-text-2">
            You can&apos;t change {required.length > 1 ? "any of these orders" : "these orders"} after locking them in.
            {required.length > 1 ? ` This locks in orders for ${required.map(powerName).join(", ")}.` : ""}
          </p>
          <ErrorText>{submitError}</ErrorText>
          <div className="mt-5 grid gap-2">
            <Button variant="danger" className="min-h-[50px]" disabled={submitting} onClick={submit}>
              <SealIcon />
              {submitting ? "Locking in…" : "Lock in orders"}
            </Button>
            <Button variant="ghost" onClick={() => setStep("review")}>
              Cancel
            </Button>
          </div>
        </Sheet>
      </Narrow>
    )
  }

  const powerTabs =
    required.length > 1 ? (
      <div className="flex gap-[22px] overflow-x-auto border-b border-line px-1">
        {required.map((p) => (
          <button
            key={p}
            onClick={() => setActivePower(p)}
            aria-current={p === power ? "true" : undefined}
            className={tabClass(p === power)}
          >
            {powerName(p)}
          </button>
        ))}
      </div>
    ) : null
  // On a laptop the save bar sits under the list, beside the map.
  const footer = (
    <>
      <div className="sticky bottom-0 z-20 -mx-3 flex items-center justify-between gap-3 border-t border-text bg-bg px-3 py-3 lg:mx-0 lg:px-0">
        <p className="text-sm italic text-text-2" aria-live="polite">
          {saving === "saving" ? "Saving draft…" : saving === "saved" ? "Draft saved" : saving === "error" ? "" : "Drafts save as you go"}
        </p>
        <Button
          variant="primary"
          className="min-h-[50px]"
          onClick={() => {
            setStep("review")
            // The review replaces a long list the player has scrolled down: start it from its first order.
            window.scrollTo({ top: 0 })
          }}
        >
          Review orders
        </Button>
      </div>
      <ErrorText>{saveError}</ErrorText>
    </>
  )
  const editorTop =
    top || powerTabs ? (
      <>
        {top}
        {powerTabs}
      </>
    ) : null
  const props = { power, top: editorTop, footer }

  return state.phase === "movement" ? (
    <MovementEditor key={power} {...props} view={view} orders={(drafts[power] ?? []) as MovementOrder[]} onChange={(o) => setPowerOrders(power, o)} />
  ) : state.phase === "retreat" ? (
    <RetreatEditor key={power} {...props} state={state} orders={(drafts[power] ?? []) as RetreatOrder[]} onChange={(o) => setPowerOrders(power, o)} />
  ) : (
    <AdjustmentEditor key={power} {...props} state={state} orders={(drafts[power] ?? []) as AdjustmentOrder[]} onChange={(o) => setPowerOrders(power, o)} />
  )
}

/** A screen without the map: one centred column on a laptop. */
function Narrow({ top, children }: { top?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3 lg:mx-auto lg:max-w-3xl">
      {top}
      {children}
    </div>
  )
}

function Waiting({ view }: { view: GameView }) {
  const pending = view.powers.filter((p) => p.required && !p.submitted)
  if (!pending.length) return <p className="mt-3 text-sm text-text-2">Everyone is in. Adjudicating…</p>
  return (
    <p className="mt-3 text-sm text-text-2">
      Waiting on {pending.length}: {pending.map((p) => powerName(p.power)).join(", ")}
    </p>
  )
}

/** Review list: every unit and what it will do, with defaults flagged. */
function OrderList({ view, drafts, powers }: { view: GameView; drafts: Drafts; powers: Power[] }) {
  const state = view.state
  return (
    <div className={`space-y-3 ${powers.length > 1 ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-3 lg:space-y-0" : ""}`}>
      {powers.map((power) => {
        const orders = drafts[power] ?? []
        let rows: { key: string; notation: string; plain: string; flag?: string }[] = []
        if (state.phase === "movement") {
          rows = state.units
            .filter((u) => u.power === power)
            .map((u) => {
              const o = orders.find((x) => "unit" in x && x.unit === u.location.province)
              return o
                ? { key: u.location.province, notation: orderNotation(o, state.units), plain: orderPlain(o, state.units) }
                : { key: u.location.province, notation: `${unitLabel(u)} H`, plain: "Hold", flag: "will hold by default" }
            })
        } else if (state.phase === "retreat") {
          rows = state.dislodged
            .filter((d) => d.unit.power === power)
            .map((d) => {
              const o = orders.find((x) => "unit" in x && x.unit === d.unit.location.province)
              const units = [d.unit]
              return o
                ? { key: d.unit.location.province, notation: orderNotation(o, units), plain: orderPlain(o, units) }
                : { key: d.unit.location.province, notation: `Disband ${unitLabel(d.unit)}`, plain: "Disband", flag: "no retreat chosen, will disband" }
            })
        } else {
          const delta = view.powers.find((p) => p.power === power)?.adjustment ?? 0
          rows = orders.map((o, i) => ({ key: String(i), notation: orderNotation(o, state.units), plain: orderPlain(o, state.units) }))
          const chosen = orders.filter((o) => o.kind !== "waive").length
          if (delta > 0 && chosen < delta) rows.push({ key: "w", notation: `${delta - chosen} build${delta - chosen > 1 ? "s" : ""} waived`, plain: "Unused builds are waived", flag: "waived" })
          if (delta < 0 && chosen < -delta)
            rows.push({ key: "cd", notation: `${-delta - chosen} more disband${-delta - chosen > 1 ? "s" : ""} needed`, plain: "Chosen by the civil-disorder rule (farthest from home first)", flag: "automatic" })
        }
        return (
          <Card key={power} className="divide-y divide-line">
            <p className="rubric px-4 py-2.5">
              {powerName(power)} · {view.phase.label}
            </p>
            {rows.map((r) => (
              <div key={r.key} className="px-4 py-2.5">
                <p className="font-mono text-base font-bold">{r.notation}</p>
                <p className="text-sm text-text-2">{r.plain}</p>
                {r.flag ? (
                  <div className="mt-1">
                    <Pill tone="warning">{r.flag}</Pill>
                  </div>
                ) : null}
              </div>
            ))}
          </Card>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Movement

export type SheetStep =
  | { kind: "action" }
  | { kind: "move" }
  | { kind: "via"; to: Location }
  | { kind: "support-unit" }
  | { kind: "support-target"; from: ProvinceId }
  | { kind: "convoy-army" }
  | { kind: "convoy-dest"; from: ProvinceId }

function MovementEditor({
  view,
  power,
  orders,
  onChange,
  top,
  footer,
}: {
  view: GameView
  power: Power
  orders: MovementOrder[]
  onChange: (o: MovementOrder[]) => void
  top?: ReactNode
  footer?: ReactNode
}) {
  const state = view.state
  const units = state.units
  const closed = useMemo(() => new Set(view.closed), [view.closed])
  const mine = units.filter((u) => u.power === power)
  const [selected, setSelected] = useState<ProvinceId | null>(null)
  const [step, setStep] = useState<SheetStep>({ kind: "action" })
  const options = useMemo(() => new Map(mine.map((u) => [u.location.province, legalOrderOptions(units, u.location.province, { closed })])), [mine, units, closed])
  const orderFor = (p: ProvinceId) => orders.find((o) => o.unit === p)

  function setOrder(o: MovementOrder) {
    onChange([...orders.filter((x) => x.unit !== o.unit), o])
    setSelected(null)
  }

  const sel = selected ? mine.find((u) => u.location.province === selected) : undefined
  const opt = selected ? options.get(selected) : undefined

  const targets: string[] =
    sel && opt
      ? step.kind === "move"
        ? opt.moves.map((m) => locKey(m.to))
        : step.kind === "support-target"
          ? [...opt.supportMoves.filter((s) => s.from === step.from).map((s) => s.to), ...(opt.supportHolds.includes(step.from) ? [step.from] : [])]
          : step.kind === "support-unit"
            ? [...new Set([...opt.supportHolds, ...opt.supportMoves.map((s) => s.from)])]
            : step.kind === "convoy-army"
              ? [...new Set(opt.convoys.map((c) => c.from))]
              : step.kind === "convoy-dest"
                ? opt.convoys.filter((c) => c.from === step.from).map((c) => c.to)
                : []
      : []

  function onMapClick(p: ProvinceId) {
    if (!sel || !opt) {
      if (mine.some((u) => u.location.province === p)) {
        setSelected(p)
        setStep({ kind: "action" })
      }
      return
    }
    if (step.kind === "move") {
      const m = opt.moves.filter((x) => x.to.province === p)
      if (m.length === 1) chooseMove(m[0].to, !!m[0].convoyPossible)
    } else if (step.kind === "support-unit" && targets.includes(p)) setStep({ kind: "support-target", from: p })
    else if (step.kind === "support-target" && targets.includes(p)) {
      if (p === step.from) setOrder({ kind: "support-hold", unit: sel.location.province, target: p })
      else setOrder({ kind: "support-move", unit: sel.location.province, from: step.from, to: p })
    } else if (step.kind === "convoy-army" && targets.includes(p)) setStep({ kind: "convoy-dest", from: p })
    else if (step.kind === "convoy-dest" && targets.includes(p)) setOrder({ kind: "convoy", unit: sel.location.province, from: step.from, to: p })
  }

  function chooseMove(to: Location, convoyPossible: boolean) {
    if (!sel) return
    if (convoyPossible) setStep({ kind: "via", to })
    else setOrder({ kind: "move", unit: sel.location.province, to })
  }

  const ordered = mine.filter((u) => orderFor(u.location.province)).length
  const drawn: DrawnOrder[] = orders.map((o) => toDrawn(o, power, units))

  return (
    <>
      <MapLayout
        top={top}
        map={
          <Plate>
            <Board
              units={units}
              owners={state.owners}
              orders={drawn}
              highlight={{
                selectable: sel ? undefined : mine.map((u) => u.location.province),
                selected: selected ?? undefined,
                targets,
              }}
              onProvinceClick={onMapClick}
            />
          </Plate>
        }
      >

        <div className="flex items-baseline justify-between px-1 pt-2">
          <h2 className="rubric">Your units</h2>
          <span className="text-sm text-text-2">
            {ordered} of {mine.length} ordered
          </span>
        </div>
        <ul className="border-t border-line">
          {mine.map((u) => {
            const o = orderFor(u.location.province)
            const opt = options.get(u.location.province)!
            return (
              <li key={u.location.province} className="border-b border-line">
                <button
                  onClick={() => {
                    setSelected(u.location.province)
                    setStep({ kind: "action" })
                  }}
                  className="flex min-h-14 w-full items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-surface-2"
                  aria-label={`${unitLabelFull(u)}: ${o ? orderPlain(o, units) : "not set, will hold"}`}
                >
                  <PieceIcon type={u.type} power={u.power} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-base font-bold leading-snug">{o ? orderNotation(o, units) : unitLabel(u)}</span>
                    <span className="block text-sm text-text-2">
                      {placeName(u.location)}:{" "}
                      {o ? orderPlain(o, units).replace(/^./, (c) => c.toLowerCase()) : <span className="italic text-accent">not written yet, it will hold</span>}
                    </span>
                    {!o ? <span className="block text-xs text-text-3">Can reach: {reachText(opt, true)}</span> : null}
                  </span>
                  <span className={`text-lg ${o ? "text-success" : "text-accent"}`} aria-hidden>
                    {o ? "✓" : "›"}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {footer}
      </MapLayout>

      <Sheet open={!!sel} onClose={() => setSelected(null)} title={sel ? placeName(sel.location) : ""} eyebrow={sel ? (sel.type === "A" ? "Army" : "Fleet") : undefined}>
        {sel && opt ? (
          <UnitSheet
            unit={sel}
            opt={opt}
            units={units}
            step={step}
            setStep={setStep}
            setOrder={setOrder}
            chooseMove={chooseMove}
          />
        ) : null}
      </Sheet>
    </>
  )
}

/** Where a unit can move: shorthand ("Bur, Pic") or, with `full`, "Burgundy (Bur), Picardy (Pic)". */
export function reachText(opt: UnitOrderOptions, full = false): string {
  const names = [...new Set(opt.moves.map((m) => (full ? placeWithAbbr(m.to.province) : abbr(m.to.province))))]
  return names.length ? names.join(", ") : "nowhere"
}

export function UnitSheet({
  unit,
  opt,
  units,
  step,
  setStep,
  setOrder,
  chooseMove,
}: {
  unit: Unit
  opt: UnitOrderOptions
  units: Unit[]
  step: SheetStep
  setStep: (s: SheetStep) => void
  setOrder: (o: MovementOrder) => void
  chooseMove: (to: Location, convoyPossible: boolean) => void
}) {
  const here = unit.location.province
  const unitAtP = (p: ProvinceId) => units.find((u) => u.location.province === p)
  const label = (p: ProvinceId) => {
    const u = unitAtP(p)
    return u ? `${u.type === "A" ? "Army" : "Fleet"} in ${placeName(u.location)} (${powerName(u.power)})` : placeName(p)
  }
  const backTo = (to: SheetStep) => (
    <button className={`${linkCls} mb-1 pr-3`} onClick={() => setStep(to)}>
      ‹ Back
    </button>
  )
  const back = backTo({ kind: "action" })

  if (step.kind === "action") {
    const supportable = new Set([...opt.supportHolds, ...opt.supportMoves.map((s) => s.from)])
    return (
      <ChoiceList>
        <Choice onClick={() => setOrder({ kind: "hold", unit: here })}>Hold</Choice>
        <Choice onClick={() => setStep({ kind: "move" })} hint={`${opt.moves.length} places`}>
          Move
        </Choice>
        <Choice onClick={() => setStep({ kind: "support-unit" })} hint={supportable.size ? `${supportable.size} units` : "none possible"}>
          Support
        </Choice>
        {opt.convoys.length ? (
          <Choice onClick={() => setStep({ kind: "convoy-army" })} hint={`${new Set(opt.convoys.map((c) => c.from)).size} armies`}>
            Convoy
          </Choice>
        ) : unit.type === "F" ? (
          <p className="px-1 py-2 text-xs italic text-text-3">Convoy isn&apos;t available: only a fleet in a sea province on a possible route can convoy.</p>
        ) : null}
      </ChoiceList>
    )
  }

  if (step.kind === "move") {
    return (
      <div>
        {back}
        <p className="mb-2 text-sm italic text-text-2">Only places this unit can legally reach are listed. You can also tap them on the map.</p>
        <ChoiceList>
          {opt.moves.map((m) => (
            <Choice key={locKey(m.to)} onClick={() => chooseMove(m.to, !!m.convoyPossible)} hint={m.convoyOnly ? "by convoy" : abbr(m.to.province)}>
              {placeName(m.to)}
            </Choice>
          ))}
        </ChoiceList>
      </div>
    )
  }

  if (step.kind === "via") {
    return (
      <div>
        {back}
        <p className="mb-3 text-sm">How should the army get to {placeName(step.to)}?</p>
        <ChoiceList>
          <Choice onClick={() => setOrder({ kind: "move", unit: here, to: step.to })}>Over land</Choice>
          <Choice onClick={() => setOrder({ kind: "move", unit: here, to: step.to, viaConvoy: true })} hint="needs a fleet to convoy it">
            By convoy
          </Choice>
        </ChoiceList>
      </div>
    )
  }

  if (step.kind === "support-unit") {
    const froms = [...new Set([...opt.supportHolds, ...opt.supportMoves.map((s) => s.from)])]
    return (
      <div>
        {back}
        <p className="mb-2 text-sm italic text-text-2">Which unit are you supporting? Only units this unit can help are listed, including other powers&apos;.</p>
        <ChoiceList>
          {froms.length === 0 ? <p className="text-sm text-text-3">No support is possible from here.</p> : null}
          {froms.map((p) => (
            <Choice key={p} onClick={() => setStep({ kind: "support-target", from: p })}>
              {label(p)}
            </Choice>
          ))}
        </ChoiceList>
      </div>
    )
  }

  if (step.kind === "support-target") {
    const from = step.from
    const tos = opt.supportMoves.filter((s) => s.from === from).map((s) => s.to)
    return (
      <div>
        {backTo({ kind: "support-unit" })}
        <p className="mb-2 text-sm italic text-text-2">Support the {label(from)} to do what?</p>
        <ChoiceList>
          {opt.supportHolds.includes(from) ? (
            <Choice onClick={() => setOrder({ kind: "support-hold", unit: here, target: from })}>Hold in {placeName(from)}</Choice>
          ) : null}
          {tos.map((to) => (
            <Choice key={to} onClick={() => setOrder({ kind: "support-move", unit: here, from, to })} hint={abbr(to)}>
              Move to {placeName(to)}
            </Choice>
          ))}
        </ChoiceList>
        <p className="mt-3 text-xs italic text-text-3">The support only counts if that unit is actually ordered to do this.</p>
      </div>
    )
  }

  if (step.kind === "convoy-army") {
    const armies = [...new Set(opt.convoys.map((c) => c.from))]
    return (
      <div>
        {back}
        <p className="mb-2 text-sm italic text-text-2">Which army are you convoying?</p>
        <ChoiceList>
          {armies.map((p) => (
            <Choice key={p} onClick={() => setStep({ kind: "convoy-dest", from: p })}>
              {label(p)}
            </Choice>
          ))}
        </ChoiceList>
      </div>
    )
  }

  // convoy-dest
  const from = step.from
  return (
    <div>
      {backTo({ kind: "convoy-army" })}
      <p className="mb-2 text-sm italic text-text-2">Convoy the {label(from)} to where?</p>
      <ChoiceList>
        {opt.convoys
          .filter((c) => c.from === from)
          .map((c) => (
            <Choice key={c.to} onClick={() => setOrder({ kind: "convoy", unit: here, from, to: c.to })} hint={abbr(c.to)}>
              {placeName(c.to)}
            </Choice>
          ))}
      </ChoiceList>
    </div>
  )
}

export function toDrawn(o: AnyOrder, power: Power, units: Unit[], success = true): DrawnOrder {
  const keyOf = (p: ProvinceId) => {
    const u = units.find((x) => x.location.province === p)
    return u ? locKey(u.location) : p
  }
  switch (o.kind) {
    case "move":
      return { power, kind: "move", from: keyOf(o.unit), to: locKey(o.to), success }
    case "support-hold":
      return { power, kind: "support-hold", from: keyOf(o.unit), to: keyOf(o.target), success }
    case "support-move":
      return { power, kind: "support-move", from: keyOf(o.unit), via: keyOf(o.from), to: o.to, success }
    case "convoy":
      return { power, kind: "convoy", from: keyOf(o.unit), via: keyOf(o.from), to: o.to, success }
    case "retreat":
      return { power, kind: "retreat", from: keyOf(o.unit), to: locKey(o.to), success }
    default:
      return { power, kind: "hold", from: "unit" in o ? keyOf(o.unit) : "", success }
  }
}

// ---------------------------------------------------------------------------
// Retreats

/**
 * Retreat choices for one power's dislodged units. With `showMap` off (the
 * sandbox, which draws one map for every power) only the choices are shown.
 */
export function RetreatEditor({
  state,
  power,
  orders,
  onChange,
  showMap = true,
  top,
  footer,
}: {
  state: GameState
  power: Power
  orders: RetreatOrder[]
  onChange: (o: RetreatOrder[]) => void
  showMap?: boolean
  top?: ReactNode
  footer?: ReactNode
}) {
  const mine = state.dislodged.filter((d) => d.unit.power === power)
  const set = (o: RetreatOrder) => onChange([...orders.filter((x) => x.unit !== o.unit), o])
  const choices = mine.map((d) => {
    const here = d.unit.location.province
    const o = orders.find((x) => x.unit === here)
    return (
      <Card key={here} className="p-4" tone={o ? "success" : "default"}>
        <p className="font-display text-lg font-semibold">
          {unitName(d.unit)}
          {o ? (
            <span className="ml-2 text-success" aria-label="order set">
              ✓
            </span>
          ) : null}
        </p>
        <p className="mb-3 text-sm italic text-text-2">
          {d.retreatOptions.length ? "Choose where it retreats, or disband it." : "No retreat possible: it will be disbanded."}
        </p>
        <ChoiceList>
          {d.retreatOptions.map((loc) => (
            <Choice
              key={locKey(loc)}
              selected={o?.kind === "retreat" && locKey(o.to) === locKey(loc)}
              onClick={() => set({ kind: "retreat", unit: here, to: loc })}
              hint={abbr(loc.province)}
            >
              Retreat to {placeName(loc)}
            </Choice>
          ))}
          {d.retreatOptions.length ? (
            <Choice selected={o?.kind === "disband"} onClick={() => set({ kind: "disband", unit: here })}>
              Disband
            </Choice>
          ) : null}
        </ChoiceList>
      </Card>
    )
  })
  if (!showMap) return <div className="space-y-3">{choices}</div>
  return (
    <MapLayout
      top={top}
      map={
        <Plate>
          <Board
            units={state.units}
            owners={state.owners}
            dislodged={state.dislodged.map((d) => d.unit)}
            orders={orders.filter((o) => o.kind === "retreat").map((o) => toDrawn(o, power, mine.map((d) => d.unit)))}
            highlight={{ targets: mine.flatMap((d) => d.retreatOptions.map(locKey)) }}
          />
        </Plate>
      }
    >
      <h2 className="rubric px-1 pt-2">Units that must retreat</h2>
      {choices}
      <p className="text-xs text-text-3">If two units retreat to the same place, both are disbanded.</p>
      {footer}
    </MapLayout>
  )
}

// ---------------------------------------------------------------------------
// Winter builds and disbands

/**
 * Winter builds or disbands for one power. `who` names the power for the
 * sandbox ("England may build 1 unit"); without it the text speaks to the
 * player ("You may build 1 unit"). With `showMap` off, the sandbox draws the map.
 */
export function AdjustmentEditor({
  state,
  power,
  orders,
  onChange,
  showMap = true,
  who,
  top,
  footer,
}: {
  state: GameState
  power: Power
  orders: AdjustmentOrder[]
  onChange: (o: AdjustmentOrder[]) => void
  showMap?: boolean
  who?: string
  top?: ReactNode
  footer?: ReactNode
}) {
  const owners = useMemo(() => new Map(Object.entries(state.owners)) as Map<ProvinceId, Power>, [state.owners])
  const delta = adjustmentDelta(power, owners, state.units)
  const [fullHint, setFullHint] = useState(false)

  if (delta > 0) {
    const sites = buildSites(power, owners, state.units)
    const builds = orders.filter((o): o is Extract<AdjustmentOrder, { kind: "build" }> => o.kind === "build")
    const atSite = (p: ProvinceId) => builds.find((b) => b.at.province === p)
    const used = builds.length >= delta
    const choose = (p: ProvinceId, choice: { unitType: "A" | "F"; coast?: Coast } | null) => {
      setFullHint(false)
      let rest = builds.filter((b) => b.at.province !== p)
      if (!choice) return onChange(rest)
      if (rest.length >= delta) {
        // One build: tapping another center moves it there. Several: ask to clear one first.
        if (delta === 1) rest = []
        else return setFullHint(true)
      }
      onChange([...rest, { kind: "build", unitType: choice.unitType, at: choice.coast ? { province: p, coast: choice.coast } : { province: p } }])
    }
    const planned: Unit[] = builds.map((b) => ({ power, type: b.unitType, location: b.at }))
    const body = (
      <>
        <Card className="p-4">
          <p className="font-display text-lg font-semibold">
            {who ?? "You"} may build {delta} unit{delta > 1 ? "s" : ""}
          </p>
          <p className="text-sm text-text-2">
            {builds.length} of {Math.min(delta, sites.length)} chosen. Builds {who ? "not used" : "you don't use"} are waived.
          </p>
          {fullHint && used ? (
            <p className="mt-1 text-sm text-warning" role="status">
              {who ? `All ${delta} builds are used.` : `You've used all ${delta} builds.`} Set one to Nothing first to build somewhere else.
            </p>
          ) : null}
        </Card>
        {sites.length === 0 ? (
          <p className="text-sm text-text-2">
            {who ? `All of ${who}'s home centers are occupied or lost, so it can't build this year.` : "All your home centers are occupied or lost, so you can't build this year."}
          </p>
        ) : null}
        {sites.map((p) => {
          const b = atSite(p)
          const pr = PROVINCES[p]
          const fleetOptions: { label: string; coast?: Coast }[] =
            pr.kind === "coastal"
              ? pr.coasts
                ? pr.coasts.map((c) => ({ label: `Fleet (${c === "nc" ? "north" : c === "sc" ? "south" : "east"} coast)`, coast: c }))
                : [{ label: "Fleet" }]
              : []
          return (
            <Card key={p} className="p-4" tone={b ? "success" : "default"}>
              <p className="mb-2 font-medium">
                {pr.name}
                {pr.kind === "inland" ? <span className="ml-2 text-xs font-normal text-text-3">inland, armies only</span> : null}
              </p>
              <Segmented
                label={`Build in ${pr.name}`}
                options={[{ value: "", label: "Nothing" }, { value: "A", label: "Army" }, ...fleetOptions.map((f) => ({ value: `F${f.coast ?? ""}`, label: f.label }))]}
                value={b ? (b.unitType === "A" ? "A" : `F${b.at.coast ?? ""}`) : ""}
                onChange={(v) => {
                  if (!v) return choose(p, null)
                  if (v === "A") return choose(p, { unitType: "A" })
                  const coast = (v.slice(1) || undefined) as Coast | undefined
                  if (isValidUnitLocation("F", coast ? { province: p, coast } : { province: p })) choose(p, { unitType: "F", coast })
                }}
              />
            </Card>
          )
        })}
      </>
    )
    if (!showMap) return <div className="space-y-3">{body}</div>
    return (
      <MapLayout
        top={top}
        map={
          <Plate>
            <Board units={[...state.units, ...planned]} owners={state.owners} highlight={{ targets: sites }} />
          </Plate>
        }
      >
        {body}
        {footer}
      </MapLayout>
    )
  }

  const need = -delta
  const removing = new Set(orders.filter((o) => o.kind === "remove").map((o) => (o as { unit: ProvinceId }).unit))
  const toggle = (p: ProvinceId) => {
    setFullHint(false)
    if (removing.has(p)) onChange(orders.filter((o) => !(o.kind === "remove" && o.unit === p)))
    else if (removing.size < need) onChange([...orders, { kind: "remove", unit: p }])
    else if (need === 1) onChange([{ kind: "remove", unit: p }])
    else setFullHint(true)
  }
  return (
    <div className={`space-y-3 ${showMap ? "lg:mx-auto lg:max-w-3xl" : ""}`}>
      {top}
      <Card className="p-4">
        <p className="font-display text-lg font-semibold">
          {who ?? "You"} must disband {need} unit{need > 1 ? "s" : ""}
        </p>
        <p className="text-sm text-text-2">
          {removing.size} of {need} chosen. Any {who ? "not chosen" : "you don't choose"} are picked by the civil-disorder rule (farthest from home first).
        </p>
        {fullHint ? (
          <p className="mt-1 text-sm text-warning" role="status">
            {who ? `${need} already chosen.` : `You've already chosen ${need}.`} Tap one again to keep it instead.
          </p>
        ) : null}
      </Card>
      <ChoiceList>
        {state.units
          .filter((u) => u.power === power)
          .map((u) => (
            <Choice key={u.location.province} selected={removing.has(u.location.province)} onClick={() => toggle(u.location.province)}>
              {unitName(u)}
            </Choice>
          ))}
      </ChoiceList>
      {footer}
    </div>
  )
}
