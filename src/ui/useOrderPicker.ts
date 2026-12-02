"use client"

// Picking a movement order for a unit, on the map or in the unit sheet. Shared
// by the standalone adjudicator and the in-game sandbox.

import { useMemo, useState } from "react"
import type { MovementOrder } from "@/engine/orders"
import { legalOrderOptions } from "@/engine/orders/legal"
import { locKey, type Location, type ProvinceId, type Unit } from "@/engine/types"
import type { SheetStep } from "./OrdersPanel"

export function useOrderPicker({
  units,
  closed,
  onOrder,
  canSelect = () => true,
  onEmptyProvince,
}: {
  units: Unit[]
  /** Provinces no unit may enter (e.g. neutral Italy). Keep it a stable reference. */
  closed: Set<ProvinceId>
  onOrder: (o: MovementOrder) => void
  /** Which units can be given orders. Default: all. */
  canSelect?: (u: Unit) => boolean
  /** A tap on a province with no unit, when nothing is selected. */
  onEmptyProvince?: (p: ProvinceId) => void
}) {
  const [selected, setSelected] = useState<ProvinceId | null>(null)
  const [step, setStep] = useState<SheetStep>({ kind: "action" })

  const sel = selected ? units.find((u) => u.location.province === selected) : undefined
  const opt = useMemo(() => (sel ? legalOrderOptions(units, sel.location.province, { closed }) : null), [sel, units, closed])

  const setOrder = (o: MovementOrder) => {
    onOrder(o)
    setSelected(null)
  }
  const select = (p: ProvinceId) => {
    setSelected(p)
    setStep({ kind: "action" })
  }

  function chooseMove(to: Location, convoyPossible: boolean) {
    if (!sel) return
    if (convoyPossible) setStep({ kind: "via", to })
    else setOrder({ kind: "move", unit: sel.location.province, to })
  }

  const targets: string[] =
    sel && opt
      ? step.kind === "move"
        ? opt.moves.map((m) => locKey(m.to))
        : step.kind === "support-unit"
          ? [...new Set([...opt.supportHolds, ...opt.supportMoves.map((s) => s.from)])]
          : step.kind === "support-target"
            ? [...opt.supportMoves.filter((s) => s.from === step.from).map((s) => s.to), ...(opt.supportHolds.includes(step.from) ? [step.from] : [])]
            : step.kind === "convoy-army"
              ? [...new Set(opt.convoys.map((c) => c.from))]
              : step.kind === "convoy-dest"
                ? opt.convoys.filter((c) => c.from === step.from).map((c) => c.to)
                : []
      : []

  function onMapClick(p: ProvinceId) {
    if (sel && opt) {
      if (step.kind === "move") {
        const m = opt.moves.filter((x) => x.to.province === p)
        if (m.length === 1) chooseMove(m[0].to, !!m[0].convoyPossible)
      } else if (step.kind === "support-unit" && targets.includes(p)) setStep({ kind: "support-target", from: p })
      else if (step.kind === "support-target" && targets.includes(p)) {
        if (p === step.from) setOrder({ kind: "support-hold", unit: sel.location.province, target: p })
        else setOrder({ kind: "support-move", unit: sel.location.province, from: step.from, to: p })
      } else if (step.kind === "convoy-army" && targets.includes(p)) setStep({ kind: "convoy-dest", from: p })
      else if (step.kind === "convoy-dest" && targets.includes(p)) setOrder({ kind: "convoy", unit: sel.location.province, from: step.from, to: p })
      return
    }
    const u = units.find((x) => x.location.province === p)
    if (u) {
      if (canSelect(u)) select(p)
    } else onEmptyProvince?.(p)
  }

  return { selected, sel, opt, step, setStep, setOrder, select, close: () => setSelected(null), chooseMove, targets, onMapClick }
}
