"use client"

// The game board: an SVG map with units, supply centers, order arrows,
// highlights, tap targets, and pinch-zoom / pan for phones.

import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react"
import { PROVINCES } from "../engine/map/standard"
import type { Power, ProvinceId, Unit } from "../engine/types"
import { locKey } from "../engine/types"
import { POWER_COLORS, POWER_TINTS } from "./colors"
import { DECOR_PATHS, DISLODGED_OFFSET, LABELS, LABEL_FONT_SIZE, PROVINCE_PATHS, SC_MARKERS, SC_RADIUS, UNIT_RADIUS, VIEWBOX } from "./geometry"
import { ABBR_SIZE, ANCHORS, TV_DISLODGED, TV_LABELS } from "./layout"

export type DrawnOrder = {
  power: Power
  kind: "hold" | "move" | "support-hold" | "support-move" | "convoy" | "retreat"
  /** Location key of the ordered unit, e.g. "par", "spa/sc". */
  from: string
  to?: string
  /** For support-move / convoy: location key of the supported / convoyed unit. */
  via?: string
  success: boolean
}

export interface BoardProps {
  units: Unit[]
  owners: Record<ProvinceId, Power>
  dislodged?: Unit[]
  orders?: DrawnOrder[]
  highlight?: { selectable?: string[]; targets?: string[]; selected?: string }
  onProvinceClick?: (province: ProvinceId) => void
  /** Show each power's supply-center count under the map (default true). */
  showCounts?: boolean
  /** Fit the whole map inside the parent's box, for the table view (a TV): no zoom or pan. */
  fill?: boolean
  /**
   * Territory labels: shorthand ("Bur", default), or the full name with the
   * shorthand under it. "auto" shows full names once the map is drawn large
   * enough to read them (a wide screen, or a phone zoomed in), shorthand until then.
   */
  labels?: "short" | "full" | "auto"
  className?: string
}

/** "auto" labels: full names from this many screen pixels per map unit (a typical name is then about 6.5px tall). */
const FULL_NAMES_FROM = 0.8

type Box = { x: number; y: number; w: number; h: number }
const FULL: Box = { x: 0, y: 0, w: VIEWBOX.width, h: VIEWBOX.height }
const MIN_W = 110

// Piece spots come from the generated layout, which keeps them clear of every label on every map.
const anchor = (key: string) => ANCHORS[key] ?? ANCHORS[key.split("/")[0]] ?? { x: 0, y: 0 }
const prov = (key: string) => key.split("/")[0]

function clampBox(b: Box): Box {
  const w = Math.min(FULL.w, Math.max(MIN_W, b.w))
  const h = (w * FULL.h) / FULL.w
  return { w, h, x: Math.min(FULL.w - w, Math.max(0, b.x)), y: Math.min(FULL.h - h, Math.max(0, b.y)) }
}

function shorten(a: { x: number; y: number }, b: { x: number; y: number }, by: number) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  return { x: b.x - (dx / len) * by, y: b.y - (dy / len) * by }
}

function arrowHead(from: { x: number; y: number }, tip: { x: number; y: number }, size = 6) {
  const ang = Math.atan2(tip.y - from.y, tip.x - from.x)
  const a1 = ang + Math.PI * 0.82
  const a2 = ang - Math.PI * 0.82
  return `${tip.x},${tip.y} ${tip.x + Math.cos(a1) * size},${tip.y + Math.sin(a1) * size} ${tip.x + Math.cos(a2) * size},${tip.y + Math.sin(a2) * size}`
}

export function Board({ units, owners, dislodged = [], orders = [], highlight, onProvinceClick, showCounts = true, fill = false, labels = "short", className = "" }: BoardProps) {
  // Always open on the whole map; players zoom in themselves.
  const [box, setBox] = useState<Box>(FULL)
  const svgRef = useRef<SVGSVGElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ box: Box; moved: number; startDist?: number; startMid?: { x: number; y: number } } | null>(null)

  // How wide the map is drawn, for "auto" labels. The observer reports once straight away, before the first paint.
  const [drawnWidth, setDrawnWidth] = useState<number | null>(null)
  useEffect(() => {
    const el = svgRef.current
    if (labels !== "auto" || !el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(([entry]) => setDrawnWidth(entry.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [labels])

  const selectable = useMemo(() => new Set((highlight?.selectable ?? []).map(prov)), [highlight?.selectable])
  const targets = useMemo(() => new Set((highlight?.targets ?? []).map(prov)), [highlight?.targets])
  const selected = highlight?.selected ? prov(highlight.selected) : undefined

  // Pointer → map coordinates.
  function toMap(clientX: number, clientY: number, b: Box) {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: b.x + ((clientX - r.left) / r.width) * b.w, y: b.y + ((clientY - r.top) / r.height) * b.h }
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) gesture.current = { box, moved: 0 }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      gesture.current = { box, moved: 99, startDist: Math.hypot(a.x - b.x, a.y - b.y), startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
    }
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const prev = pointers.current.get(e.pointerId)
    if (!prev || !gesture.current) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const r = svgRef.current!.getBoundingClientRect()
    const g = gesture.current
    if (pointers.current.size >= 2 && g.startDist && g.startMid) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const scale = g.startDist / Math.max(dist, 1)
      const mid = toMap(g.startMid.x, g.startMid.y, g.box)
      const w = g.box.w * scale
      const h = (w * FULL.h) / FULL.w
      const fx = (g.startMid.x - r.left) / r.width
      const fy = (g.startMid.y - r.top) / r.height
      setBox(clampBox({ x: mid.x - fx * w, y: mid.y - fy * h, w, h }))
      return
    }
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    g.moved += Math.abs(dx) + Math.abs(dy)
    if (g.moved > 6 && box.w < FULL.w) {
      setBox((b) => clampBox({ ...b, x: b.x - (dx / r.width) * b.w, y: b.y - (dy / r.height) * b.h }))
    }
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) setTimeout(() => (gesture.current = null), 0)
  }

  function onWheel(e: ReactWheelEvent<SVGSVGElement>) {
    if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 30) return
    const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15
    const at = toMap(e.clientX, e.clientY, box)
    const w = box.w * factor
    const h = (w * FULL.h) / FULL.w
    setBox(clampBox({ x: at.x - ((at.x - box.x) / box.w) * w, y: at.y - ((at.y - box.y) / box.h) * h, w, h }))
  }

  function zoom(factor: number) {
    const cx = box.x + box.w / 2
    const cy = box.y + box.h / 2
    const w = box.w * factor
    const h = (w * FULL.h) / FULL.w
    setBox(clampBox({ x: cx - w / 2, y: cy - h / 2, w, h }))
  }

  function click(p: ProvinceId) {
    if ((gesture.current?.moved ?? 0) > 6) return
    onProvinceClick?.(p)
  }

  const ids = Object.keys(PROVINCE_PATHS)
  const landIds = ids.filter((id) => PROVINCES[id].kind !== "sea")
  const seaIds = ids.filter((id) => PROVINCES[id].kind === "sea")
  const background = DECOR_PATHS.filter((d) => d.kind === "land")
  const impassable = DECOR_PATHS.filter((d) => d.kind === "impassable")
  const inlets = DECOR_PATHS.filter((d) => d.kind === "water")
  // Full names (the table view): one block per territory, clear of every piece.
  const full = labels === "full" || (labels === "auto" && drawnWidth !== null && drawnWidth / box.w >= FULL_NAMES_FROM)
  // Pattern ids must be unique when several boards share a page.
  const uid = useId().replace(/:/g, "")
  const hatch = `sea-hatch-${uid}`
  const rusHatch = `rus-hatch-${uid}`

  return (
    <div data-map className={`relative select-none ${fill ? "flex h-full flex-col" : ""} ${className}`}>
      <svg
        ref={svgRef}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        className={fill ? "block min-h-0 w-full flex-1" : "block h-auto w-full touch-none"}
        style={{ fontVariationSettings: '"opsz" 12' }}
        role="img"
        aria-label="Game board"
        {...(fill ? {} : { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onWheel })}
      >
        <defs>
          {/* Engraved sea: fine horizontal lines. */}
          <pattern id={hatch} patternUnits="userSpaceOnUse" width={12} height={2.4}>
            <line x1={0} y1={1.2} x2={12} y2={1.2} stroke="var(--map-hatch)" strokeWidth={0.28} style={{ opacity: "var(--map-hatch-opacity)" }} />
          </pattern>
          {/* Russia's white territories get a diagonal hatch so they read on pale paper. */}
          <pattern id={rusHatch} patternUnits="userSpaceOnUse" width={3} height={3} patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={3} stroke="var(--tint-RUS-hatch)" strokeWidth={0.5} />
          </pattern>
        </defs>

        {/* The sea, engraved. The background land fills slivers between territories; the seas cover its edges. */}
        <rect x={0} y={0} width={FULL.w} height={FULL.h} fill="var(--map-sea)" />
        <rect x={0} y={0} width={FULL.w} height={FULL.h} fill={`url(#${hatch})`} />
        {background.map((d) => (
          <path key={d.id} d={d.d} fill="var(--map-land)" />
        ))}
        {/* The seas' edges, under the seas: this draws the coast of the islands (holes in the seas). */}
        <g fill="none" stroke="var(--map-coast)" strokeWidth={2.2} strokeLinejoin="round">
          {seaIds.map((id) => (
            <path key={id} d={PROVINCE_PATHS[id]} />
          ))}
        </g>
        <g stroke="none">
          {seaIds.map((id) => (
            <path key={id} d={PROVINCE_PATHS[id]} fill="var(--map-sea)" />
          ))}
          {seaIds.map((id) => (
            <path key={`h-${id}`} d={PROVINCE_PATHS[id]} fill={`url(#${hatch})`} />
          ))}
        </g>
        <g fill="none" stroke="var(--map-sea-line)" strokeWidth={0.4} strokeDasharray="1.2 1.4">
          {seaIds.map((id) => (
            <path key={id} d={PROVINCE_PATHS[id]} />
          ))}
        </g>

        {/* Coastlines: a heavy line under the land, so only its seaward half shows. */}
        <g fill="none" stroke="var(--map-coast)" strokeWidth={2.2} strokeLinejoin="round">
          {landIds.map((id) => (
            <path key={id} d={PROVINCE_PATHS[id]} />
          ))}
        </g>

        {/* Land, then owners' tints. */}
        <g stroke="none">
          {impassable.map((d) => (
            <path key={d.id} d={d.d} fill="var(--map-impassable)" />
          ))}
          {landIds.map((id) => (
            <path key={id} d={PROVINCE_PATHS[id]} fill="var(--map-land)" />
          ))}
          {landIds.map((id) => {
            const owner = PROVINCES[id].supplyCenter ? owners[id] : undefined
            if (!owner) return null
            return (
              <g key={`t-${id}`}>
                <path d={PROVINCE_PATHS[id]} fill={POWER_TINTS[owner]} />
                {owner === "RUS" ? <path d={PROVINCE_PATHS[id]} fill={`url(#${rusHatch})`} /> : null}
              </g>
            )
          })}
        </g>

        {/* Borders between territories. */}
        <g fill="none" stroke="var(--map-line)" strokeWidth={0.45} strokeLinejoin="round">
          {impassable.map((d) => (
            <path key={d.id} d={d.d} />
          ))}
          {landIds.map((id) => (
            <path key={id} d={PROVINCE_PATHS[id]} />
          ))}
        </g>

        {/* Water inlets (Bosporus, Danish straits, Kiel canal) sit on top of their provinces. */}
        <g pointerEvents="none">
          {inlets.map((d) => (
            <g key={d.id}>
              <path d={d.d} fill="var(--map-sea)" />
              <path d={d.d} fill={`url(#${hatch})`} />
            </g>
          ))}
        </g>

        {/* Highlights: where a unit can go, which units can be ordered, the one being ordered. */}
        <g pointerEvents="none">
          {ids.map((id) => {
            const isTarget = targets.has(id)
            const isSel = selected === id
            const canSelect = selectable.has(id)
            if (isSel) return <path key={id} d={PROVINCE_PATHS[id]} fill="var(--map-select)" fillOpacity={0.16} stroke="var(--map-select)" strokeWidth={2} strokeLinejoin="round" />
            if (isTarget) return <path key={id} d={PROVINCE_PATHS[id]} fill="var(--map-select)" fillOpacity={0.1} stroke="var(--map-select)" strokeWidth={1.4} strokeLinejoin="round" />
            if (canSelect) return <path key={id} d={PROVINCE_PATHS[id]} fill="none" stroke="var(--map-select)" strokeWidth={1.1} strokeDasharray="3 2" strokeLinejoin="round" />
            return null
          })}
        </g>

        {/* Tap targets. */}
        {onProvinceClick ? (
          <g fill="transparent" stroke="none" style={{ cursor: "pointer" }}>
            {ids.map((id) => (
              <path key={id} d={PROVINCE_PATHS[id]} onClick={() => click(id)} />
            ))}
          </g>
        ) : null}

        {/* Labels and supply centers: roman on land, italic on the water. */}
        <g pointerEvents="none">
          {ids.map((id) => {
            const l = LABELS[id]
            if (!l) return null
            const sea = PROVINCES[id].kind === "sea"
            const tv = full ? TV_LABELS[id] : undefined
            if (tv) {
              // The name on one line, then the shorthand (the supply-center marker, if any, goes under it).
              return (
                <text key={id} x={tv.x} fontSize={tv.size} textAnchor="middle" fill={sea ? "var(--map-sea-label)" : "var(--map-label)"}>
                  <tspan x={tv.x} y={tv.nameY} fontWeight={sea ? 500 : 600} fontStyle={sea ? "italic" : undefined}>
                    {PROVINCES[id].name}
                  </tspan>
                  <tspan x={tv.x} y={tv.abbrY} fontSize={ABBR_SIZE} fontWeight={500} fontStyle="italic" fill={sea ? "var(--map-sea-label)" : "var(--map-label-2)"}>
                    ({PROVINCES[id].abbr})
                  </tspan>
                </text>
              )
            }
            return (
              <text
                key={id}
                x={l.x}
                y={l.y}
                fontSize={LABEL_FONT_SIZE}
                fill={sea ? "var(--map-sea-label)" : "var(--map-label)"}
                fontWeight={sea ? 500 : 600}
                fontStyle={sea ? "italic" : undefined}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {PROVINCES[id].abbr}
              </text>
            )
          })}
          {Object.entries(SC_MARKERS).map(([id, m]) => {
            const owner = owners[id]
            // With full names, the marker sits directly under the territory's shorthand.
            const tv = full ? TV_LABELS[id] : undefined
            const at = tv?.scY !== undefined ? { x: tv.x, y: tv.scY } : m
            return (
              <g key={id}>
                <circle cx={at.x} cy={at.y} r={SC_RADIUS * 0.94} fill="var(--map-sc)" stroke="var(--map-sc-ink)" strokeWidth={0.7} />
                <circle cx={at.x} cy={at.y} r={SC_RADIUS * 0.54} fill={owner ? POWER_COLORS[owner].fill : "var(--map-sc-ink)"} stroke={owner === "RUS" ? POWER_COLORS.RUS.stroke : "none"} strokeWidth={0.4} />
              </g>
            )
          })}
        </g>

        {/* Orders */}
        <g pointerEvents="none">
          {orders.map((o, i) => (
            <OrderShape key={i} o={o} />
          ))}
        </g>

        {/* Units */}
        <g pointerEvents="none">
          {units.map((u) => (
            <UnitGlyph key={locKey(u.location)} unit={u} at={anchor(locKey(u.location))} />
          ))}
          {dislodged.map((u) => {
            const a = anchor(locKey(u.location))
            const at = (full ? (TV_DISLODGED[locKey(u.location)] ?? TV_DISLODGED[prov(locKey(u.location))]) : undefined) ?? { x: a.x + DISLODGED_OFFSET.x, y: a.y + DISLODGED_OFFSET.y }
            return (
              <g key={`d-${locKey(u.location)}`}>
                <circle cx={at.x} cy={at.y} r={UNIT_RADIUS + 2.5} fill="none" stroke="var(--map-casing)" strokeWidth={3} />
                <circle cx={at.x} cy={at.y} r={UNIT_RADIUS + 2.5} fill="none" stroke="var(--map-fail)" strokeWidth={1.6} />
                <UnitGlyph unit={u} at={at} />
              </g>
            )
          })}
        </g>
      </svg>

      {/* 36px buttons, each with a 44px area to hit (the ::before reaches 4px past every edge). */}
      <div className={`absolute right-2 top-2 flex flex-col gap-2 ${fill ? "hidden" : ""}`}>
        <button className={`${ZOOM_BTN} font-display text-lg`} onClick={() => zoom(1 / 1.5)} aria-label="Zoom in">
          +
        </button>
        <button className={`${ZOOM_BTN} font-display text-lg`} onClick={() => zoom(1.5)} aria-label="Zoom out">
          −
        </button>
        {box.w < FULL.w ? (
          <button className={`${ZOOM_BTN} text-[12px] italic`} onClick={() => setBox(FULL)} aria-label="Show whole map">
            All
          </button>
        ) : null}
      </div>
      {showCounts ? <CenterCounts owners={owners} large={fill} /> : null}
    </div>
  )
}

const ZOOM_BTN = "relative h-9 w-9 rounded-sm border border-text/60 bg-surface/90 leading-none before:absolute before:-inset-1 before:content-['']"

const COUNT_ORDER: Power[] = ["AUS", "ENG", "FRA", "GER", "ITA", "RUS", "TUR"]
const NAMES: Record<Power, string> = { AUS: "Austria", ENG: "England", FRA: "France", GER: "Germany", ITA: "Italy", RUS: "Russia", TUR: "Turkey" }

/**
 * Supply centers per power, in a fixed order: a chip in the power's color with
 * its initial (every power starts with a different letter), then the number.
 * The initial means the color isn't the only cue, and it keeps Germany's black
 * chip readable on the night map and Russia's white one by day.
 * `large` sizes it for a TV, where it stands on its own as a ledger.
 */
export function CenterCounts({ owners, large = false }: { owners: Record<ProvinceId, Power>; large?: boolean }) {
  const counts = new Map<Power, number>()
  for (const p of Object.values(owners)) counts.set(p, (counts.get(p) ?? 0) + 1)
  const label = `Supply centers: ${COUNT_ORDER.map((p) => `${NAMES[p]} ${counts.get(p) ?? 0}`).join(", ")}`
  return (
    <ul
      className={`shrink-0 ${large ? "grid grid-cols-7 gap-[0.5vw]" : "flex items-center justify-between gap-1 border-t border-line px-3 py-2"}`}
      aria-label={label}
      title={label}
    >
      {COUNT_ORDER.map((p) => {
        const n = counts.get(p) ?? 0
        const c = POWER_COLORS[p]
        return (
          <li key={p} className={`flex items-center ${large ? "gap-[0.5vw]" : "gap-1"} ${n === 0 ? "opacity-40" : ""}`} aria-hidden>
            <span
              className={`flex shrink-0 items-center justify-center rounded-[3px] border-[1.5px] font-sans font-bold leading-none ring-1 ring-text-3 ${large ? "h-[clamp(1.1rem,1.5vw,2rem)] w-[clamp(1.1rem,1.5vw,2rem)] text-[clamp(0.7rem,0.95vw,1.25rem)]" : "h-[18px] w-[18px] text-[11px]"}`}
              style={{ background: c.fill, borderColor: c.stroke, color: c.text }}
            >
              {NAMES[p][0]}
            </span>
            <span className={`font-display tabular-nums ${large ? "text-[clamp(1.4rem,2.1vw,2.8rem)] leading-none" : "text-[15px] font-semibold"}`}>{n}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** A small piece for lists: an army block or a fleet hull in the power's colors. */
export function PieceIcon({ type, power, className = "" }: { type: "A" | "F"; power: Power; className?: string }) {
  const c = POWER_COLORS[power]
  return type === "A" ? (
    <svg viewBox="0 0 46 34" className={`h-5 w-[30px] shrink-0 ${className}`} aria-hidden>
      <rect x="5" y="4" width="36" height="26" fill={c.fill} stroke={c.stroke} strokeWidth="2.4" />
    </svg>
  ) : (
    <svg viewBox="0 0 56 30" className={`h-4 w-[30px] shrink-0 ${className}`} aria-hidden>
      <path d="M2,3 H54 L47,27 H9 Z" fill={c.fill} stroke={c.stroke} strokeWidth="2.4" strokeLinejoin="round" />
    </svg>
  )
}

function UnitGlyph({ unit, at }: { unit: Unit; at: { x: number; y: number } }) {
  const c = POWER_COLORS[unit.power]
  const r = UNIT_RADIUS
  if (unit.type === "A") {
    // An army is a flat block with a bevel, like a wooden piece seen from above.
    const w = 1.75 * r
    const h = 1.3 * r
    const x = at.x - w / 2
    const y = at.y - h / 2
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} fill="none" stroke="var(--map-casing)" strokeWidth={2} strokeLinejoin="round" />
        <rect x={x} y={y} width={w} height={h} fill={c.fill} stroke={c.stroke} strokeWidth={0.9} />
        <line x1={x + 1} y1={y + 1.2} x2={x + w - 1} y2={y + 1.2} stroke={c.text} strokeWidth={0.45} opacity={0.55} />
        <text x={at.x} y={at.y + 0.5} fontSize={r * 1.05} fontWeight={700} fill={c.text} textAnchor="middle" dominantBaseline="middle">
          A
        </text>
      </g>
    )
  }
  // A fleet is a hull: wide at the deck, narrower at the keel.
  const w = 2.4 * r
  const h = 1.15 * r
  const d = `M${at.x - w / 2},${at.y - h / 2} H${at.x + w / 2} L${at.x + w / 2 - 2.6},${at.y + h / 2} H${at.x - w / 2 + 2.6} Z`
  return (
    <g>
      <path d={d} fill="none" stroke="var(--map-casing)" strokeWidth={2} strokeLinejoin="round" />
      <path d={d} fill={c.fill} stroke={c.stroke} strokeWidth={0.9} strokeLinejoin="round" />
      <text x={at.x} y={at.y + 0.4} fontSize={r} fontWeight={700} fill={c.text} textAnchor="middle" dominantBaseline="middle">
        F
      </text>
    </g>
  )
}

function OrderShape({ o }: { o: DrawnOrder }) {
  const color = POWER_COLORS[o.power].line
  const opacity = o.success ? 0.95 : 0.5
  const from = anchor(o.from)
  const fail = (at: { x: number; y: number }) =>
    o.success ? null : (
      <g strokeLinecap="round">
        <g stroke="var(--map-casing)" strokeWidth={3.4}>
          <line x1={at.x - 3} y1={at.y - 3} x2={at.x + 3} y2={at.y + 3} />
          <line x1={at.x - 3} y1={at.y + 3} x2={at.x + 3} y2={at.y - 3} />
        </g>
        <g stroke="var(--map-fail)" strokeWidth={1.8}>
          <line x1={at.x - 3} y1={at.y - 3} x2={at.x + 3} y2={at.y + 3} />
          <line x1={at.x - 3} y1={at.y + 3} x2={at.x + 3} y2={at.y - 3} />
        </g>
      </g>
    )

  if (o.kind === "hold") return null

  if ((o.kind === "move" || o.kind === "retreat") && o.to) {
    const to = anchor(o.to)
    const tip = shorten(from, to, UNIT_RADIUS + 1)
    const start = shorten(to, from, UNIT_RADIUS)
    const mid = { x: (start.x + tip.x) / 2, y: (start.y + tip.y) / 2 }
    return (
      <g opacity={opacity}>
        <line x1={start.x} y1={start.y} x2={tip.x} y2={tip.y} stroke="var(--map-casing)" strokeWidth={4} strokeLinecap="round" opacity={0.8} />
        <line x1={start.x} y1={start.y} x2={tip.x} y2={tip.y} stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeDasharray={o.kind === "retreat" ? "5 2 1 2" : undefined} />
        <polygon points={arrowHead(start, tip, 6.5)} fill={color} stroke="var(--map-casing)" strokeWidth={0.6} strokeLinejoin="round" />
        {fail(mid)}
      </g>
    )
  }

  if (o.kind === "support-hold" && o.to) {
    const to = anchor(o.to)
    const end = shorten(from, to, UNIT_RADIUS + 3)
    return (
      <g opacity={opacity}>
        <line x1={from.x} y1={from.y} x2={end.x} y2={end.y} stroke="var(--map-casing)" strokeWidth={3.2} opacity={0.6} />
        <line x1={from.x} y1={from.y} x2={end.x} y2={end.y} stroke={color} strokeWidth={1.6} strokeDasharray="3 2" />
        <circle cx={to.x} cy={to.y} r={UNIT_RADIUS + 3} fill="none" stroke={color} strokeWidth={1.4} strokeDasharray="3 2" />
        {fail({ x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 })}
      </g>
    )
  }

  if ((o.kind === "support-move" || o.kind === "convoy") && o.to && o.via) {
    const a = anchor(o.via)
    const b = anchor(o.to)
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const end = shorten(from, mid, 2)
    return (
      <g opacity={opacity}>
        <line x1={from.x} y1={from.y} x2={end.x} y2={end.y} stroke="var(--map-casing)" strokeWidth={3.2} strokeLinecap="round" opacity={0.6} />
        <line x1={from.x} y1={from.y} x2={end.x} y2={end.y} stroke={color} strokeWidth={1.6} strokeDasharray={o.kind === "convoy" ? "1 2.5" : "3 2"} strokeLinecap="round" />
        <circle cx={mid.x} cy={mid.y} r={2.2} fill={color} stroke="var(--map-casing)" strokeWidth={0.6} />
        {fail({ x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 })}
      </g>
    )
  }
  return null
}
