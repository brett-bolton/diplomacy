"use client"

// Standalone adjudicator: set up any position, give orders for every power,
// and play it on with the same rules engine as a real game: movement, then any
// retreats, then Winter builds and disbands after Fall. The scenario lives in
// the URL hash so a link reproduces it exactly. Nothing is stored on the server.

import { useEffect, useMemo, useState } from "react"
import { adjustmentDelta } from "@/engine/adjudicate/adjust"
import { PROVINCES, isValidUnitLocation } from "@/engine/map/standard"
import type { AdjustmentOrder, MovementOrder, RetreatOrder } from "@/engine/orders"
import { legalOrderOptions, validateMovementOrder } from "@/engine/orders/legal"
import { newGame, resolvePhase, type GameState, type PhaseOrders, type PhaseRecord } from "@/engine/phase"
import { POWERS, locKey, type Coast, type Power, type ProvinceId, type Unit, type UnitType } from "@/engine/types"
import { POWER_COLORS } from "@/map/colors"
import { Board } from "@/map/Board"
import { CenterOwners } from "./CenterOwners"
import { sandboxLabel } from "./GameSandbox"
import { drawnForRecord, Results } from "./HistoryView"
import { Button, Card, Choice, ErrorText, Sheet } from "./kit"
import { MapLayout } from "./layout"
import { AdjustmentEditor, RetreatEditor, toDrawn, UnitSheet, reachText } from "./OrdersPanel"
import { decodeScenario, EMPTY_SCENARIO, encodeScenario, scenarioState, validAdjustments, type Scenario, type ScenarioSeason } from "./scenario"
import { abbr, orderPlain, placeName, powerName, unitLabelFull, unitName } from "./text"
import { useOrderPicker } from "./useOrderPicker"

type Outcome = { records: PhaseRecord[]; next: GameState; dropped: string[] }
/** A retreat phase being played: it follows from a result, so it isn't part of the editable scenario. */
type Retreat = { state: GameState; orders: Partial<Record<Power, RetreatOrder[]>> }

const NO_CLOSED = new Set<ProvinceId>()
const SEASONS: { id: ScenarioSeason; label: string }[] = [
  { id: "spring", label: "Spring" },
  { id: "fall", label: "Fall" },
  { id: "winter", label: "Winter" },
]

function unitChoices(province: ProvinceId): { label: string; type: UnitType; coast?: Coast }[] {
  const p = PROVINCES[province]
  const out: { label: string; type: UnitType; coast?: Coast }[] = []
  if (p.kind !== "sea") out.push({ label: "Army", type: "A" })
  if (p.kind !== "inland") {
    if (p.coasts) for (const c of p.coasts) out.push({ label: `Fleet (${c === "nc" ? "north" : c === "sc" ? "south" : "east"} coast)`, type: "F", coast: c })
    else out.push({ label: "Fleet", type: "F" })
  }
  return out
}

function PowerDot({ power }: { power: Power }) {
  const c = POWER_COLORS[power]
  return <span className="h-3.5 w-3.5 shrink-0 rounded-full border" style={{ background: c.fill, borderColor: c.stroke }} aria-hidden />
}

export function Sandbox() {
  const [scenario, setScenario] = useState<Scenario>(() => (typeof window !== "undefined" && decodeScenario(window.location.hash)) || EMPTY_SCENARIO)
  const [active, setActive] = useState<Power | null>(() => scenario.powers[0] ?? null)
  const [retreat, setRetreat] = useState<Retreat | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [show, setShow] = useState<"orders" | "result">("orders")
  const [adding, setAdding] = useState<{ province?: ProvinceId } | null>(null)
  const [addingPower, setAddingPower] = useState(false)
  const [editingOwners, setEditingOwners] = useState(false)
  const [copied, setCopied] = useState(false)

  const { year, season, powers, units, owners, orders, adjustments } = scenario
  const winter = season === "winter"
  const state = useMemo(() => scenarioState(scenario), [scenario])
  const ownerMap = useMemo(() => new Map(Object.entries(owners)) as Map<ProvinceId, Power>, [owners])
  const owned = Object.keys(owners).length

  // Keep the URL in step with the scenario so it can be shared or reloaded.
  useEffect(() => {
    const hash = scenario.units.length || scenario.powers.length || Object.keys(scenario.owners).length ? "#" + encodeScenario(scenario) : ""
    window.history.replaceState(null, "", window.location.pathname + hash)
  }, [scenario])

  // Every edit goes through here; Winter orders the new position no longer allows are dropped.
  const update = (patch: Partial<Scenario>) => {
    setScenario((s) => {
      const next = { ...s, ...patch }
      return { ...next, adjustments: validAdjustments(next) }
    })
    setOutcome(null)
  }

  const unitAt = (p: ProvinceId) => units.find((u) => u.location.province === p)
  const orderFor = (p: ProvinceId) => orders.find((o) => o.unit === p)
  const picker = useOrderPicker({
    units,
    closed: NO_CLOSED,
    onOrder: (o) => update({ orders: [...orders.filter((x) => x.unit !== o.unit), o] }),
    onEmptyProvince: (p) => {
      if (active) setAdding({ province: p })
    },
  })
  const { sel, opt, step, setStep, targets } = picker

  function addPower(p: Power) {
    update({ powers: [...powers, p] })
    setActive(p)
    setAddingPower(false)
  }

  function removePower(p: Power) {
    const gone = new Set(units.filter((u) => u.power === p).map((u) => u.location.province))
    update({
      powers: powers.filter((x) => x !== p),
      units: units.filter((u) => u.power !== p),
      owners: Object.fromEntries(Object.entries(owners).filter(([, o]) => o !== p)),
      orders: orders.filter((o) => !gone.has(o.unit)),
    })
    if (active === p) setActive(powers.find((x) => x !== p) ?? null)
  }

  function addUnit(power: Power, type: UnitType, province: ProvinceId, coast?: Coast) {
    const loc = coast ? { province, coast } : { province }
    if (!isValidUnitLocation(type, loc) || unitAt(province)) return
    // A unit placed on an unowned supply center claims it; change it under Supply center owners.
    const claims = PROVINCES[province].supplyCenter && !owners[province]
    update({ units: [...units, { power, type, location: loc }], owners: claims ? { ...owners, [province]: power } : owners })
    setAdding(null)
  }

  function removeUnit(p: ProvinceId) {
    update({ units: units.filter((u) => u.location.province !== p), orders: orders.filter((o) => o.unit !== p) })
  }

  function setOwners(next: Record<ProvinceId, Power>) {
    const joining = [...new Set(Object.values(next))].filter((p) => !powers.includes(p))
    update({ owners: next, powers: [...powers, ...joining] })
  }

  function resolve(from: GameState, given: PhaseOrders, dropped: string[] = []) {
    const { records, state: next } = resolvePhase(from, given)
    setOutcome({ records, next, dropped })
    setShow("result")
    window.scrollTo({ top: 0 })
  }

  function adjudicate() {
    if (winter) {
      return resolve(state, new Map(POWERS.flatMap((p): [Power, AdjustmentOrder[]][] => (adjustments[p]?.length ? [[p, adjustments[p]!]] : []))))
    }
    // Orders can go stale when units are added or removed after they were given.
    const valid = new Map<Power, MovementOrder[]>()
    const dropped: string[] = []
    for (const o of orders) {
      const u = unitAt(o.unit)
      if (!u) continue
      if (validateMovementOrder(units, u.power, o, { closed: NO_CLOSED }).ok) valid.set(u.power, [...(valid.get(u.power) ?? []), o])
      else dropped.push(`${unitLabelFull(u)}: “${orderPlain(o, units)}” is no longer possible, so it holds`)
    }
    resolve(state, valid, dropped)
  }

  function continueFrom(next: GameState) {
    setOutcome(null)
    setShow("orders")
    if (next.phase === "retreat") setRetreat({ state: next, orders: {} })
    else {
      // Movement or Winter: the result becomes the scenario, and the link follows it.
      setRetreat(null)
      setScenario((s) => ({ ...s, year: next.year, season: next.season, units: next.units, owners: next.owners, orders: [], adjustments: {} }))
    }
    window.scrollTo({ top: 0 })
  }

  // ---------------------------------------------------------------- results
  if (outcome) {
    const { records, next, dropped } = outcome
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
        {dropped.length ? (
          <Card className="space-y-1 p-4 text-sm text-warning">
            {dropped.map((d) => (
              <p key={d}>{d}</p>
            ))}
          </Card>
        ) : null}
        {records.map((r, i) => (
          <div key={i} className="space-y-3">
            {records.length > 1 ? <h2 className="pt-1 font-display text-lg font-semibold">{sandboxLabel(r)}</h2> : null}
            {r.auto ? <p className="text-sm text-text-2">Nobody had a choice to make, so this resolved automatically.</p> : null}
            {r.movement?.dislodged.length ? (
              <Card className="p-4">
                <p className="mb-1 font-medium">Must retreat</p>
                <ul className="space-y-1 text-sm text-text-2">
                  {r.movement.dislodged.map((d) => (
                    <li key={locKey(d.unit.location)}>
                      {powerName(d.unit.power)}&apos;s {unitLabelFull(d.unit)}:{" "}
                      {d.retreatOptions.length ? `retreat to ${d.retreatOptions.map((l) => placeName(l)).join(", ")}, or disband` : "nowhere to go — disbanded"}
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
            <Results record={r} units={r.before.units} year={r.year} />
          </div>
        ))}
        {next.result ? (
          <Card className="p-4">
            <p className="font-semibold">{next.result.kind === "victory" ? `${next.result.powers.map(powerName).join(", ")} would win the game` : "The game would end in a draw"}</p>
            <p className="text-sm text-text-2">Edit the orders or the position to keep exploring.</p>
          </Card>
        ) : (
          <>
            <Button className="w-full" onClick={() => continueFrom(next)}>
              Continue to {sandboxLabel(next)}
            </Button>
            <p className="text-center text-xs text-text-3">
              {next.phase === "retreat"
                ? "Continuing keeps the units where they ended up; the dislodged units then retreat or disband."
                : "Continuing keeps the units where they ended up, ready for the next set of orders."}
            </p>
          </>
        )}
      </MapLayout>
    )
  }

  // ---------------------------------------------------------------- retreats
  if (retreat) {
    const rs = retreat.state
    const dislodged = rs.dislodged.map((d) => d.unit)
    const drawn = POWERS.flatMap((p) => (retreat.orders[p] ?? []).filter((o) => o.kind === "retreat").map((o) => toDrawn(o, p, dislodged)))
    const label = sandboxLabel(rs)
    return (
      <MapLayout
        top={
          <>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-[26px] font-semibold leading-tight">Retreats</h1>
                <p className="text-sm text-text-2">{label}</p>
              </div>
              <Button variant="ghost" onClick={() => setRetreat(null)}>
                Back to orders
              </Button>
            </div>
            <p className="text-xs text-text-3">Choose where each dislodged unit retreats, or disband it. Adjudicate to move on.</p>
          </>
        }
        map={
          <Card className="overflow-hidden">
            <Board units={rs.units} owners={rs.owners} dislodged={dislodged} orders={drawn} highlight={{ targets: rs.dislodged.flatMap((d) => d.retreatOptions.map(locKey)) }} />
          </Card>
        }
      >
        {POWERS.filter((p) => rs.dislodged.some((d) => d.unit.power === p)).map((p) => (
          <Card key={p} className="space-y-2 p-3">
            <p className="flex min-h-8 items-center gap-2">
              <PowerDot power={p} />
              <span className="font-semibold">{powerName(p)}</span>
            </p>
            <RetreatEditor
              state={rs}
              power={p}
              orders={retreat.orders[p] ?? []}
              onChange={(o) => setRetreat((r) => (r ? { ...r, orders: { ...r.orders, [p]: o } } : r))}
              showMap={false}
            />
          </Card>
        ))}
        <p className="text-xs text-text-3">If two units retreat to the same place, both are disbanded. A unit given no retreat is disbanded.</p>
        <Button variant="primary" className="sticky bottom-3 w-full" onClick={() => resolve(rs, new Map(Object.entries(retreat.orders)) as PhaseOrders)}>
          Adjudicate {label}
        </Button>
      </MapLayout>
    )
  }

  // ---------------------------------------------------------------- setup
  const label = sandboxLabel(state)
  const drawn = winter
    ? []
    : orders.flatMap((o) => {
        const u = unitAt(o.unit)
        return u ? [toDrawn(o, u.power, units)] : []
      })
  const planned: Unit[] = winter
    ? POWERS.flatMap((p) => (adjustments[p] ?? []).flatMap((o) => (o.kind === "build" ? [{ power: p, type: o.unitType, location: o.at }] : [])))
    : []
  const adjusting = powers.filter((p) => adjustmentDelta(p, ownerMap, units) !== 0)
  const remaining = POWERS.filter((p) => !powers.includes(p))
  const centers = (p: Power) => Object.values(owners).filter((o) => o === p).length

  return (
    <MapLayout
      top={
        <>
          <div>
            <h1 className="font-display text-[26px] font-semibold leading-tight">Adjudicator</h1>
            <p className="text-sm text-text-2">
              Set up any position, give orders for every power, and see exactly what happens, through retreats and Winter builds. Nothing is saved; the link holds the whole
              scenario.
            </p>
          </div>

          <Card className="flex items-center gap-3 p-3">
            <label className="flex items-center gap-2 text-sm text-text-2">
              Year
              <input
                inputMode="numeric"
                aria-label="Year"
                value={year}
                onChange={(e) => {
                  const n = Number(e.target.value.replace(/\D/g, ""))
                  if (n <= 2100) update({ year: n || 1901 })
                }}
                className="min-h-10 w-[4.5rem] rounded-lg border border-line bg-surface px-2 text-text"
              />
            </label>
            <div className="ml-auto flex gap-1" role="group" aria-label="Season">
              {SEASONS.map((s) => (
                <button
                  key={s.id}
                  aria-pressed={season === s.id}
                  onClick={() => update({ season: s.id })}
                  className={`min-h-10 rounded-sm border px-3 text-[15px] ${season === s.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface"}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </Card>
        </>
      }
      map={
        <Card className="overflow-hidden">
          <Board
            units={[...units, ...planned]}
            owners={owners}
            orders={drawn}
            highlight={winter ? undefined : { selectable: sel ? undefined : units.map((u) => u.location.province), selected: picker.selected ?? undefined, targets }}
            onProvinceClick={
              winter
                ? (p) => {
                    if (active && !unitAt(p)) setAdding({ province: p })
                  }
                : picker.onMapClick
            }
          />
        </Card>
      }
    >
      <p className="text-xs text-text-3">
        {!active
          ? "Add a power to start placing units."
          : winter
            ? `Tap an empty province to add a ${powerName(active)} unit. Builds and disbands follow from each power's units and supply centers.`
            : `Tap an empty province to add a ${powerName(active)} unit, or tap a unit to give it an order.`}
      </p>

      {powers.map((p) => {
        const mine = units.filter((u) => u.power === p)
        const n = centers(p)
        return (
          <Card key={p} className={`p-3 ${active === p ? "ring-2 ring-accent" : ""}`}>
            <div className="flex items-center gap-2">
              <button className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setActive(p)} aria-pressed={active === p} aria-label={`Place units for ${powerName(p)}`}>
                <PowerDot power={p} />
                <span className="min-w-0">
                  <span className="block font-semibold leading-tight">{powerName(p)}</span>
                  <span className="block text-xs text-text-3">
                    {n} supply center{n === 1 ? "" : "s"}
                    {active === p ? <span className="text-accent"> · placing units</span> : null}
                  </span>
                </span>
              </button>
              <Button
                variant="ghost"
                className="min-h-9 text-sm"
                aria-label={`Add a ${powerName(p)} unit`}
                onClick={() => {
                  setActive(p)
                  setAdding({})
                }}
              >
                Add unit
              </Button>
              <button className="min-h-9 rounded-lg px-2 text-sm text-text-3 hover:bg-surface-2" onClick={() => removePower(p)} aria-label={`Remove ${powerName(p)}`}>
                ✕
              </button>
            </div>
            {mine.length === 0 ? <p className="px-1 pt-1 text-sm text-text-3">No units yet.</p> : null}
            <div className="mt-1 space-y-1.5">
              {mine.map((u) => {
                const remove = (
                  <button className="min-h-9 rounded-lg px-2 text-sm text-text-3 hover:bg-surface-2" onClick={() => removeUnit(u.location.province)} aria-label={`Remove ${unitLabelFull(u)}`}>
                    ✕
                  </button>
                )
                if (winter) {
                  return (
                    <div key={u.location.province} className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2">
                      <span className="min-w-0 flex-1 font-medium">{unitLabelFull(u)}</span>
                      {remove}
                    </div>
                  )
                }
                const o = orderFor(u.location.province)
                const options = legalOrderOptions(units, u.location.province, { closed: NO_CLOSED })
                return (
                  <div key={u.location.province} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${o ? "border-success bg-success-soft" : "border-line bg-surface"}`}>
                    <button
                      className="min-w-0 flex-1 text-left"
                      onClick={() => picker.select(u.location.province)}
                      aria-label={`${unitLabelFull(u)}: ${o ? orderPlain(o, units) : "holds"}`}
                    >
                      <span className="block font-medium">{unitLabelFull(u)}</span>
                      <span className={`block text-sm ${o ? "font-medium text-success" : "text-text-2"}`}>{o ? orderPlain(o, units) : "Holds"}</span>
                      {!o ? <span className="block text-xs text-text-3">Can reach: {reachText(options, true)}</span> : null}
                    </button>
                    {remove}
                  </div>
                )
              })}
            </div>
          </Card>
        )
      })}

      {remaining.length ? (
        <Button className="w-full" onClick={() => setAddingPower(true)}>
          + Add power
        </Button>
      ) : null}
      <Button className="w-full" onClick={() => setEditingOwners(true)}>
        Supply center owners
      </Button>

      {winter ? (
        <section className="space-y-3" aria-label="Builds and disbands">
          <h2 className="px-1 pt-2 font-display text-lg font-semibold">Builds and disbands</h2>
          {adjusting.length === 0 ? (
            <p className="px-1 text-sm text-text-2">Every power has as many units as supply centers, so nobody builds or disbands.</p>
          ) : null}
          {adjusting.map((p) => (
            <Card key={p} className="space-y-2 p-3">
              <p className="flex min-h-8 items-center gap-2">
                <PowerDot power={p} />
                <span className="font-semibold">{powerName(p)}</span>
              </p>
              <AdjustmentEditor
                state={state}
                power={p}
                orders={adjustments[p] ?? []}
                onChange={(o) => update({ adjustments: { ...adjustments, [p]: o } })}
                showMap={false}
                who={powerName(p)}
              />
            </Card>
          ))}
        </section>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <Button
          onClick={() => {
            const start = newGame(7)
            setScenario({ ...EMPTY_SCENARIO, year: start.year, powers: [...POWERS], units: start.units, owners: start.owners })
            setActive("AUS")
            setOutcome(null)
          }}
        >
          Standard opening
        </Button>
        <Button
          onClick={() => {
            setScenario(EMPTY_SCENARIO)
            setActive(null)
            setOutcome(null)
          }}
        >
          Clear
        </Button>
      </div>
      <Button
        className="w-full"
        disabled={!units.length && !owned}
        onClick={async () => {
          await navigator.clipboard?.writeText(window.location.href)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? "Link copied" : "Copy link to this position"}
      </Button>
      <Button variant="primary" className="sticky bottom-3 w-full" disabled={winter ? !units.length && !owned : !units.length} onClick={adjudicate}>
        Adjudicate {label}
      </Button>

      <Sheet open={addingPower} onClose={() => setAddingPower(false)} title="Add a power">
        <div className="grid grid-cols-2 gap-2">
          {remaining.map((p) => (
            <Choice key={p} onClick={() => addPower(p)}>
              <span className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full border" style={{ background: POWER_COLORS[p].fill, borderColor: POWER_COLORS[p].stroke }} aria-hidden />
                {powerName(p)}
              </span>
            </Choice>
          ))}
        </div>
      </Sheet>

      <Sheet open={editingOwners} onClose={() => setEditingOwners(false)} title="Supply center owners">
        <p className="mb-3 text-sm text-text-2">A unit placed on an unowned center claims it. Owners change after Fall, when a unit ends the year on a center.</p>
        <CenterOwners owners={owners} onChange={setOwners} />
        <Button className="mb-4 mt-3 w-full" onClick={() => setEditingOwners(false)}>
          Done
        </Button>
      </Sheet>

      <Sheet open={!!adding && !!active} onClose={() => setAdding(null)} title={active ? `Add a ${powerName(active)} unit` : ""}>
        {adding && active ? <AddUnit power={active} preset={adding.province} occupied={new Set(units.map((u) => u.location.province))} onAdd={addUnit} /> : null}
      </Sheet>

      <Sheet open={!!sel} onClose={picker.close} title={sel ? `${powerName(sel.power)} · ${unitName(sel)}` : ""}>
        {sel && opt ? <UnitSheet unit={sel} opt={opt} units={units} step={step} setStep={setStep} setOrder={picker.setOrder} chooseMove={picker.chooseMove} /> : null}
      </Sheet>
    </MapLayout>
  )
}

function AddUnit({
  power,
  preset,
  occupied,
  onAdd,
}: {
  power: Power
  preset?: ProvinceId
  occupied: Set<ProvinceId>
  onAdd: (power: Power, type: UnitType, province: ProvinceId, coast?: Coast) => void
}) {
  const [province, setProvince] = useState<ProvinceId | "">(preset ?? "")
  const [error, setError] = useState<string | null>(null)
  const all = Object.values(PROVINCES)
    .filter((p) => !occupied.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name))
  const choices = province ? unitChoices(province) : []
  return (
    <div className="space-y-3">
      {preset ? (
        <p className="text-[15px]">{PROVINCES[preset].name}</p>
      ) : (
        <select
          aria-label="Province"
          className="min-h-11 w-full rounded-xl border border-line bg-surface px-3"
          value={province}
          onChange={(e) => {
            setProvince(e.target.value)
            setError(null)
          }}
        >
          <option value="">Choose a province…</option>
          {all.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.abbr})
            </option>
          ))}
        </select>
      )}
      {province ? (
        <div className="grid grid-cols-2 gap-2">
          {choices.map((c) => (
            <Choice key={c.label} onClick={() => onAdd(power, c.type, province, c.coast)} hint={c.type === "F" && c.coast ? abbr(province) + "/" + c.coast : undefined}>
              {c.label}
            </Choice>
          ))}
        </div>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
