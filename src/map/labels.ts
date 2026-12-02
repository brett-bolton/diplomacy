// Full-name labels for the table view's map. Each territory gets one block:
// its full name on one line, its shorthand under that, and (for supply
// centers) the supply-center marker under the shorthand. Blocks are placed as
// big as they fit near the territory's label point without touching any army
// or fleet position (every unit anchor, every coast, and where a dislodged unit
// is drawn) or another block. A block stays inside its territory when that
// leaves the text readable; in the smallest territories it may spill over a
// neighbour, still clear of every piece and label.

import { PROVINCES } from "../engine/map/standard"
import type { ProvinceId } from "../engine/types"
import { DISLODGED_OFFSET, LABEL_FONT_SIZE, LABELS, PROVINCE_PATHS, SC_RADIUS, UNIT_ANCHORS, UNIT_RADIUS, VIEWBOX } from "./geometry"

type Pt = { x: number; y: number }
export type Rect = { x0: number; y0: number; x1: number; y1: number }

/** Outline rings of a path drawn with straight lines only (M/m, L/l, H/h, V/v, Z/z). */
export function pathRings(d: string): Pt[][] {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g) ?? []
  const rings: Pt[][] = []
  let ring: Pt[] = []
  let cur: Pt = { x: 0, y: 0 }
  let start: Pt = { x: 0, y: 0 }
  let cmd = ""
  let i = 0
  const num = () => parseFloat(tokens[i++])
  const close = () => {
    if (ring.length) rings.push(ring)
    ring = []
  }
  while (i < tokens.length) {
    const t = tokens[i]
    if (/[a-zA-Z]/.test(t)) {
      cmd = t
      i++
      if (cmd === "z" || cmd === "Z") {
        close()
        cur = { ...start }
      }
      continue
    }
    switch (cmd) {
      case "m":
      case "M": {
        const x = num()
        const y = num()
        cur = cmd === "m" ? { x: cur.x + x, y: cur.y + y } : { x, y }
        close()
        ring = [cur]
        start = cur
        cmd = cmd === "m" ? "l" : "L" // coordinates after a moveto are linetos
        break
      }
      case "l": {
        const x = num()
        const y = num()
        cur = { x: cur.x + x, y: cur.y + y }
        ring.push(cur)
        break
      }
      case "L":
        cur = { x: num(), y: num() }
        ring.push(cur)
        break
      case "h":
        cur = { x: cur.x + num(), y: cur.y }
        ring.push(cur)
        break
      case "H":
        cur = { x: num(), y: cur.y }
        ring.push(cur)
        break
      case "v":
        cur = { x: cur.x, y: cur.y + num() }
        ring.push(cur)
        break
      case "V":
        cur = { x: cur.x, y: num() }
        ring.push(cur)
        break
      default:
        i++ // unknown command: skip its number
    }
  }
  close()
  return rings
}

/** Even-odd point-in-polygon test. */
export function inside(rings: Pt[][], x: number, y: number): boolean {
  let hit = false
  for (const r of rings) {
    for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
      const a = r[k]
      const b = r[j]
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit
    }
  }
  return hit
}

export const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/** A boolean grid over map units with a summed-area table, so "is any cell in this rectangle set?" is O(1). */
class Grid {
  private readonly sat: Int32Array
  constructor(
    private readonly ox: number,
    private readonly oy: number,
    private readonly w: number,
    private readonly h: number,
    /** Whether the cell with this extent is set. */
    set: (cell: Rect) => boolean,
  ) {
    this.sat = new Int32Array((w + 1) * (h + 1))
    for (let y = 0; y < h; y++) {
      let row = 0
      for (let x = 0; x < w; x++) {
        row += set({ x0: ox + x, y0: oy + y, x1: ox + x + 1, y1: oy + y + 1 }) ? 1 : 0
        this.sat[(y + 1) * (w + 1) + x + 1] = this.sat[y * (w + 1) + x + 1] + row
      }
    }
  }
  /** Whether any set cell touches the rectangle (cells outside the grid count as set). */
  any(r: Rect): boolean {
    const x0 = Math.floor(r.x0 - this.ox)
    const y0 = Math.floor(r.y0 - this.oy)
    const x1 = Math.ceil(r.x1 - this.ox)
    const y1 = Math.ceil(r.y1 - this.oy)
    if (x0 < 0 || y0 < 0 || x1 > this.w || y1 > this.h) return true
    const W = this.w + 1
    return this.sat[y1 * W + x1] - this.sat[y0 * W + x1] - this.sat[y1 * W + x0] + this.sat[y0 * W + x0] > 0
  }
}

export interface FullLabel {
  /** Centre of the block. */
  x: number
  name: string
  abbr: string
  /** Font size of the name; the shorthand is drawn at ABBR_SCALE of it. */
  size: number
  nameY: number
  abbrY: number
  /** Supply centers: the marker's centre, directly under the shorthand. */
  scY?: number
  /** The block's extent, for checks. */
  box: Rect
  /** Whether the block stays inside its own territory. */
  contained: boolean
}

/**
 * Advance widths of the app's font (Geist) at weight 600, as a share of the
 * font size, measured in the browser for every character the labels use.
 * The shorthand is drawn at 500, which is a little narrower.
 */
const WIDTH: Record<string, number> = {
  " ": 0.26, "(": 0.31, ")": 0.31, "-": 0.42,
  A: 0.71, B: 0.69, C: 0.72, D: 0.72, E: 0.61, F: 0.59, G: 0.73, H: 0.7, I: 0.28, K: 0.66, L: 0.56, M: 0.89, N: 0.73,
  O: 0.76, P: 0.65, R: 0.69, S: 0.67, T: 0.59, U: 0.7, V: 0.7, W: 0.98, Y: 0.63,
  a: 0.58, b: 0.61, c: 0.57, d: 0.61, e: 0.58, f: 0.36, g: 0.61, h: 0.6, i: 0.25, k: 0.58, l: 0.29, m: 0.88, n: 0.59,
  o: 0.59, p: 0.61, r: 0.38, s: 0.54, t: 0.37, u: 0.6, v: 0.58, w: 0.84, y: 0.57,
}
/** Width of a line of text at font size f (unknown characters count as wide). */
export const textWidth = (text: string, f: number) => [...text].reduce((w, c) => w + (WIDTH[c] ?? 0.9), 0) * f
// Ink above and below the baseline, as a share of the font size (caps and descenders, with a little room).
const INK_UP = 0.8
const INK_DOWN = 0.24
const LINE_GAP = 0.12 // between the name and the shorthand, as a share of the name's size
export const ABBR_SCALE = 0.8
const SC_GAP = 1.2 // between the shorthand and the supply-center marker
const PAD = 0.4 // clear space kept around each block
const MAX_SIZE = LABEL_FONT_SIZE
export const MIN_LABEL_SIZE = 2.4
/** Below this size a block may spill outside its territory to be readable. */
const READABLE = 4
const PIECE_MARGIN = 0.8
const SEARCH = 32 // how far from the label point a block may move
const STEP = 1

/** The block for a label centred at (cx, cy) with name font size f. */
function block(p: { name: string; abbr: string; supplyCenter?: boolean }, cx: number, cy: number, f: number) {
  const fa = ABBR_SCALE * f
  const marker = p.supplyCenter ? SC_GAP + 2 * SC_RADIUS : 0
  const w = Math.max(textWidth(p.name, f), textWidth(`(${p.abbr})`, fa), p.supplyCenter ? 2 * SC_RADIUS : 0) + 2 * PAD
  const nameH = (INK_UP + INK_DOWN) * f
  const abbrH = (INK_UP + INK_DOWN) * fa
  const h = nameH + LINE_GAP * f + abbrH + marker + 2 * PAD
  const top = cy - h / 2
  const nameY = top + PAD + INK_UP * f
  const abbrY = nameY + INK_DOWN * f + LINE_GAP * f + INK_UP * fa
  return {
    box: { x0: cx - w / 2, y0: top, x1: cx + w / 2, y1: top + h },
    nameY,
    abbrY,
    scY: p.supplyCenter ? abbrY + INK_DOWN * fa + SC_GAP + SC_RADIUS : undefined,
  }
}

const HALF_W = 1.2 * UNIT_RADIUS + PIECE_MARGIN // fleets are the wider glyph
const HALF_H = UNIT_RADIUS + PIECE_MARGIN
const RING = UNIT_RADIUS + 2.5 + 0.8 + PIECE_MARGIN // dislodged units are circled

/** Where every army and fleet stands: each unit anchor, coasts too. */
export function pieceBoxes(): Rect[] {
  return Object.values(UNIT_ANCHORS).map((a) => ({ x0: a.x - HALF_W, y0: a.y - HALF_H, x1: a.x + HALF_W, y1: a.y + HALF_H }))
}

const ringBox = (d: Pt): Rect => ({ x0: d.x - RING, y0: d.y - RING, x1: d.x + RING, y1: d.y + RING })

function computeLabels(): Partial<Record<ProvinceId, FullLabel>> {
  const W = Math.ceil(VIEWBOX.width)
  const H = Math.ceil(VIEWBOX.height)
  const pieces = pieceBoxes()
  // A cell is blocked if any part of it touches a piece.
  const pieceGrid = new Grid(0, 0, W, H, (c) => pieces.some((b) => overlaps(b, c)))
  // Also keep clear of the usual dislodged-unit spots where there's room, so those
  // can stay put; cramped territories give that up (see computeDislodged).
  const rings = Object.values(UNIT_ANCHORS).map((a) => ringBox({ x: a.x + DISLODGED_OFFSET.x, y: a.y + DISLODGED_OFFSET.y }))
  const roomyGrid = new Grid(0, 0, W, H, (c) => pieces.some((b) => overlaps(b, c)) || rings.some((b) => overlaps(b, c)))

  // Search offsets around the label point, nearest first.
  const offsets: Pt[] = []
  for (let dy = -SEARCH; dy <= SEARCH; dy += STEP) for (let dx = -SEARCH; dx <= SEARCH; dx += STEP) if (dx * dx + dy * dy <= SEARCH * SEARCH) offsets.push({ x: dx, y: dy })
  offsets.sort((a, b) => a.x * a.x + a.y * a.y - (b.x * b.x + b.y * b.y))

  const ids = Object.keys(LABELS).filter((id) => PROVINCES[id] && PROVINCE_PATHS[id])
  const shapes = new Map(
    ids.map((id) => {
      const rings = pathRings(PROVINCE_PATHS[id])
      const xs = rings.flat().map((p) => p.x)
      const ys = rings.flat().map((p) => p.y)
      const ox = Math.floor(Math.min(...xs))
      const oy = Math.floor(Math.min(...ys))
      // A cell counts as outside if any of its corners or its centre is.
      const corners = (c: Rect) => [
        [c.x0, c.y0],
        [c.x1, c.y0],
        [c.x0, c.y1],
        [c.x1, c.y1],
        [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2],
      ]
      const outside = new Grid(ox, oy, Math.ceil(Math.max(...xs)) - ox, Math.ceil(Math.max(...ys)) - oy, (c) => corners(c).some(([x, y]) => !inside(rings, x, y)))
      // Shoelace area, so the smallest territories can choose their spot first.
      const area = Math.abs(rings.reduce((sum, r) => sum + r.reduce((a, p, k) => a + p.x * r[(k + 1) % r.length].y - r[(k + 1) % r.length].x * p.y, 0), 0)) / 2
      return [id, { rings, outside, area }]
    }),
  )

  /** The largest block (and where) that passes `ok`, searching sizes by bisection. */
  function best(id: ProvinceId, ok: (r: Rect, cx: number, cy: number) => boolean, lo: number, hi: number) {
    const p = PROVINCES[id]
    const at = LABELS[id]
    const find = (f: number) => {
      for (const o of offsets) {
        const cx = at.x + o.x
        const cy = at.y + o.y
        if (ok(block(p, cx, cy, f).box, cx, cy)) return { cx, cy }
      }
      return null
    }
    const top = find(hi)
    if (top) return { ...top, size: hi }
    let found = find(lo)
    if (!found) return null
    let size = lo
    let a = lo
    let b = hi
    for (let k = 0; k < 8; k++) {
      const mid = (a + b) / 2
      const hit = find(mid)
      if (hit) {
        found = hit
        size = mid
        a = mid
      } else b = mid
    }
    return { ...found, size: Math.floor(size * 10) / 10 }
  }

  const out: Partial<Record<ProvinceId, FullLabel>> = {}
  const make = (id: ProvinceId, cx: number, cy: number, size: number, contained: boolean): FullLabel => {
    const p = PROVINCES[id]
    const b = block(p, cx, cy, size)
    return { x: cx, name: p.name, abbr: p.abbr, size, nameY: b.nameY, abbrY: b.abbrY, ...(b.scY !== undefined ? { scY: b.scY } : {}), box: b.box, contained }
  }

  // 1. Blocks that fit inside their own territory at a readable size. They can't
  //    touch each other, since territories don't overlap.
  const spill: ProvinceId[] = []
  for (const id of ids) {
    const { outside } = shapes.get(id)!
    const placed = best(id, (r) => !outside.any(r) && !roomyGrid.any(r), READABLE, MAX_SIZE) ?? best(id, (r) => !outside.any(r) && !pieceGrid.any(r), READABLE, MAX_SIZE)
    if (placed) out[id] = make(id, placed.cx, placed.cy, placed.size, true)
    else spill.push(id)
  }

  // 2. The rest, smallest territory first: centred in their territory, allowed to
  //    spill over a neighbour, but clear of every piece and every block already placed.
  const within = (r: Rect) => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= VIEWBOX.width && r.y1 <= VIEWBOX.height
  spill.sort((a, b) => shapes.get(a)!.area - shapes.get(b)!.area)
  for (const id of spill) {
    const { rings, outside } = shapes.get(id)!
    const others = Object.values(out).map((l) => l!.box)
    const free = (r: Rect) => within(r) && !pieceGrid.any(r) && !others.some((o) => overlaps(o, r))
    const spilled = best(id, (r, cx, cy) => inside(rings, cx, cy) && free(r), MIN_LABEL_SIZE, MAX_SIZE)
    const kept = best(id, (r) => !outside.any(r) && free(r), MIN_LABEL_SIZE, MAX_SIZE)
    // Prefer staying inside unless spilling buys real legibility.
    if (kept && (!spilled || kept.size >= spilled.size * 0.85)) out[id] = make(id, kept.cx, kept.cy, kept.size, true)
    else if (spilled) out[id] = make(id, spilled.cx, spilled.cy, spilled.size, false)
    else out[id] = make(id, LABELS[id].x, LABELS[id].y, MIN_LABEL_SIZE, false) // no clear spot at all (not expected)
  }
  return out
}

/**
 * Where to draw a dislodged unit for each unit anchor (coasts too): the usual
 * spot up and to the right if it's clear of every label, otherwise the nearest
 * clear spot around the anchor.
 */
function computeDislodged(labels: FullLabel[]): Record<string, Pt> {
  const spots: Pt[] = [DISLODGED_OFFSET]
  for (const r of [11.5, 14, 17, 20, 24, 28, 32, 36, 40])
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * 2 * Math.PI - Math.PI / 4 // start up and to the right
      spots.push({ x: Math.round(r * Math.cos(a) * 10) / 10, y: Math.round(r * Math.sin(a) * 10) / 10 })
    }
  const within = (r: Rect) => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= VIEWBOX.width && r.y1 <= VIEWBOX.height
  const out: Record<string, Pt> = {}
  for (const [key, a] of Object.entries(UNIT_ANCHORS)) {
    const clear = spots.map((o) => ({ x: a.x + o.x, y: a.y + o.y })).find((d) => within(ringBox(d)) && !labels.some((l) => overlaps(l.box, ringBox(d))))
    out[key] = clear ?? { x: a.x + DISLODGED_OFFSET.x, y: a.y + DISLODGED_OFFSET.y }
  }
  return out
}

export interface FullLayout {
  labels: Partial<Record<ProvinceId, FullLabel>>
  /** Where a dislodged unit is drawn, by unit anchor key (e.g. "spa/nc"). */
  dislodged: Record<string, Pt>
}

let cache: FullLayout | null = null

/** The table view's map layout, worked out on first use (only the table view needs it). */
export function fullLayout(): FullLayout {
  if (!cache) {
    const labels = computeLabels()
    cache = { labels, dislodged: computeDislodged(Object.values(labels) as FullLabel[]) }
  }
  return cache
}

export { ringBox }
