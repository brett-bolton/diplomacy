// Generates src/map/layout.ts: where every army and fleet stands (on every map)
// and where each territory's full-name label goes on the table view's map.
//
//   npx tsx scripts/layout-map.ts            (or: npm run map:layout)
//
// Rules for the table view's labels (see src/map/labels.ts):
//   * the name sits fully inside its territory, on one line, as large as fits
//     (up to a cap), and as close to the territory's visual centre as it can;
//   * the shorthand is centred under the name, the same size everywhere, and as
//     large as every territory can hold (names give way to it);
//   * a supply center's marker is centred under the shorthand;
//   * name, shorthand and marker stay inside the territory and never touch each
//     other or any piece.
// To make room, pieces may move from their spot in src/map/geometry.ts to a
// nearby spot that still works on the phone map: inside their own territory, off
// the water inlets, at least 8 units from every other piece, clear of every
// shorthand label and supply-center dot; split-coast fleets move only a little.

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { PROVINCES } from "../src/engine/map/standard"
import { DECOR_PATHS, DISLODGED_OFFSET, LABEL_FONT_SIZE, LABELS, PROVINCE_PATHS, SC_MARKERS, SC_RADIUS, UNIT_ANCHORS, UNIT_RADIUS, VIEWBOX } from "../src/map/geometry"
import { Grid, inside, overlaps, pathRings, pieceBox, ringBox, shortWidth, stack, type Pt, type Rect } from "../src/map/labels"

/** Names never get bigger than this, even in the largest territories. */
const NAME_MAX = 8
/** Names may shrink this far to make room for the shorthand. */
const NAME_FLOOR = 2
const MAIN_REACH = 26 // how far a piece may move
const COAST_REACH = 8 // how far a split-coast fleet may move
const MOVE_STEP = 1.5
const MIN_GAP = 8.5 // between any two piece spots (the phone map's rule is 8)
const CELL = 0.5 // grid resolution, in map units
/** A piece moves to centre a label only if that brings the label at least this much closer. */
const CENTRE_GAIN = 2

/** The piece box for a location key: armies only inland, fleets only at sea. */
const boxFor = (key: string, q: Pt) => pieceBox(q, PROVINCES[key.split("/")[0]].kind as "inland" | "sea" | "coastal")

const ids = Object.keys(LABELS).filter((id) => PROVINCES[id] && PROVINCE_PATHS[id])
const keysOf = (id: string) => Object.keys(UNIT_ANCHORS).filter((k) => k.split("/")[0] === id)

// --- Shapes -----------------------------------------------------------------
/** Distance from a point to the nearest edge of a shape. */
function edgeDistance(rings: Pt[][], p: Pt): number {
  let best = Infinity
  for (const r of rings)
    for (let k = 0; k < r.length; k++) {
      const a = r[k]
      const b = r[(k + 1) % r.length]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
      best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)))
    }
  return best
}

const shapes = Object.fromEntries(
  ids.map((id) => {
    const rings = pathRings(PROVINCE_PATHS[id])
    const xs = rings.flat().map((q) => q.x)
    const ys = rings.flat().map((q) => q.y)
    const box = { x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)), x1: Math.ceil(Math.max(...xs)), y1: Math.ceil(Math.max(...ys)) }
    // A cell counts as outside if any of its corners or its centre is.
    const outside = new Grid(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, (c) =>
      [
        [c.x0, c.y0],
        [c.x1, c.y0],
        [c.x0, c.y1],
        [c.x1, c.y1],
        [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2],
      ].some(([x, y]) => !inside(rings, x, y)),
      CELL,
    )
    const area = Math.abs(rings.reduce((sum, r) => sum + r.reduce((a, p, k) => a + p.x * r[(k + 1) % r.length].y - r[(k + 1) % r.length].x * p.y, 0), 0)) / 2
    // The territory's visual centre: the point inside it furthest from every edge.
    let center: Pt = LABELS[id]
    let deepest = -1
    for (let y = box.y0; y <= box.y1; y += 1)
      for (let x = box.x0; x <= box.x1; x += 1) {
        if (!inside(rings, x, y)) continue
        const d = edgeDistance(rings, { x, y })
        if (d > deepest) {
          deepest = d
          center = { x, y }
        }
      }
    return [id, { rings, box, outside, area, center }]
  }),
)
const water = DECOR_PATHS.filter((d) => d.kind === "water").map((d) => pathRings(d.d))

// --- The phone map's labels and dots, which pieces must keep clear of --------
const phoneLabel = Object.fromEntries(
  ids.map((id) => {
    const l = LABELS[id]
    const hw = shortWidth(PROVINCES[id], LABEL_FONT_SIZE) / 2
    const hh = (0.72 * LABEL_FONT_SIZE) / 2
    return [id, { x0: l.x - hw, y0: l.y - hh, x1: l.x + hw, y1: l.y + hh }]
  }),
) as Record<string, Rect>
const scBox = (p: Pt): Rect => ({ x0: p.x - SC_RADIUS, y0: p.y - SC_RADIUS, x1: p.x + SC_RADIUS, y1: p.y + SC_RADIUS })
const distToBox = (q: Pt, b: Rect) => Math.hypot(Math.max(b.x0 - q.x, 0, q.x - b.x1), Math.max(b.y0 - q.y, 0, q.y - b.y1))

/** Whether a piece of territory `id` may stand at q, given the other pieces and the labels placed so far. */
function legal(id: string, key: string, q: Pt, anchors: Record<string, Pt>, placedRows: Rect[]): boolean {
  if (q.x < UNIT_RADIUS || q.y < UNIT_RADIUS || q.x > VIEWBOX.width - UNIT_RADIUS || q.y > VIEWBOX.height - UNIT_RADIUS) return false
  if (!inside(shapes[id].rings, q.x, q.y)) return false
  if (ids.some((o) => o !== id && inside(shapes[o].rings, q.x, q.y))) return false
  if (water.some((w) => inside(w, q.x, q.y))) return false
  for (const [k, a] of Object.entries(anchors)) if (k !== key && Math.hypot(a.x - q.x, a.y - q.y) < MIN_GAP) return false
  const box = boxFor(key, q)
  // Phone map: off its own shorthand and dot by a full radius, and off everyone else's.
  if (distToBox(q, phoneLabel[id]) < UNIT_RADIUS) return false
  if (SC_MARKERS[id] && Math.hypot(SC_MARKERS[id].x - q.x, SC_MARKERS[id].y - q.y) < UNIT_RADIUS + SC_RADIUS + 0.3) return false
  for (const o of ids) if (o !== id && overlaps(box, phoneLabel[o])) return false
  for (const [o, m] of Object.entries(SC_MARKERS)) if (o !== id && overlaps(box, scBox(m))) return false
  // Table view: off every label placed so far.
  return !placedRows.some((r) => overlaps(r, box))
}

// --- Labels -----------------------------------------------------------------
type Placed = { cx: number; cy: number; size: number }

/** Lay out every label and move pieces to make room, with the shorthand at size `a`. */
function layout(a: number) {
  const anchors: Record<string, Pt> = Object.fromEntries(Object.entries(UNIT_ANCHORS).map(([k, p]) => [k, { ...p }]))
  const labels: Record<string, Placed> = {}
  const placedRows: Rect[] = []
  const unfit: string[] = []

  for (const id of [...ids].sort((x, y) => shapes[x].area - shapes[y].area)) {
    const p = PROVINCES[id]
    const { rings, box, outside, center } = shapes[id]
    const own = keysOf(id)
    // Everyone else's pieces, as a grid over this territory (with room for pieces that reach in).
    const reach = 12
    const area = { x0: box.x0 - reach, y0: box.y0 - reach, x1: box.x1 + reach, y1: box.y1 + reach }
    const others = Object.entries(anchors)
      .filter(([k]) => !own.includes(k))
      .map(([k, q]) => boxFor(k, q))
      .filter((b) => overlaps(b, area))
    const blocked = new Grid(area.x0, area.y0, area.x1 - area.x0, area.y1 - area.y0, (c) => others.some((b) => overlaps(b, c)), CELL)
    // Label centres to try: inside the territory, nearest its visual centre first.
    const centres: Pt[] = []
    for (let y = box.y0; y <= box.y1; y += CELL) for (let x = box.x0; x <= box.x1; x += CELL) if (inside(rings, x, y)) centres.push({ x, y })
    centres.sort((m, n) => Math.hypot(m.x - center.x, m.y - center.y) - Math.hypot(n.x - center.x, n.y - center.y))
    const offCentre = (l: Pt) => Math.hypot(l.x - center.x, l.y - center.y)

    const fits = (f: number, mine: Rect[]) => {
      for (const c of centres) {
        const rows = stack(p, c.x, c.y, f, a).rows
        if (rows.every((r) => !outside.any(r) && !blocked.any(r) && !mine.some((b) => overlaps(b, r)))) return c
      }
      return null
    }
    /** The largest name that fits above `floor` (null if none), by bisection. */
    const largest = (mine: Rect[], floor: number): Placed | null => {
      if (!fits(floor, mine)) return null
      let lo = floor
      let hi = NAME_MAX
      if (fits(hi, mine)) lo = hi
      else
        for (let k = 0; k < 9; k++) {
          const mid = (lo + hi) / 2
          if (fits(mid, mine)) lo = mid
          else hi = mid
        }
      const size = Math.floor(lo * 10) / 10
      const c = fits(size, mine)!
      return { cx: c.x, cy: c.y, size }
    }

    const mineAt = (pos: Record<string, Pt>) => own.map((k) => boxFor(k, pos[k]))
    const pos: Record<string, Pt> = Object.fromEntries(own.map((k) => [k, anchors[k]]))
    const allLegal = (candidate: Record<string, Pt>) => own.every((k) => legal(id, k, candidate[k], { ...anchors, ...candidate }, placedRows))
    let best = allLegal(pos) ? largest(mineAt(pos), NAME_FLOOR) : null
    // The most this territory could hold with its own pieces out of the way, and how central that can sit.
    const free = largest([], NAME_FLOOR)
    const cap = free?.size ?? 0
    const ideal = free ? offCentre({ x: free.cx, y: free.cy }) : 0
    const done = () => !!best && best.size >= cap && offCentre({ x: best.cx, y: best.cy }) <= ideal + 0.5

    // Move each of this territory's pieces in turn: keep a move if it grows the name, or, at the
    // same size, lets the label sit clearly closer to the territory's centre.
    for (const k of own) {
      const home = UNIT_ANCHORS[k]
      const reachK = k.includes("/") ? COAST_REACH : MAIN_REACH
      const steps: Pt[] = []
      for (let dy = -reachK; dy <= reachK; dy += MOVE_STEP)
        for (let dx = -reachK; dx <= reachK; dx += MOVE_STEP) if (dx * dx + dy * dy <= reachK * reachK) steps.push({ x: home.x + dx, y: home.y + dy })
      steps.sort((m, n) => Math.hypot(m.x - home.x, m.y - home.y) - Math.hypot(n.x - home.x, n.y - home.y))
      for (const q of steps) {
        if (done()) break
        const candidate = { ...pos, [k]: q }
        if (!allLegal(candidate)) continue
        const mine = mineAt(candidate)
        if (!best) {
          if (!fits(NAME_FLOOR, mine)) continue
          best = largest(mine, NAME_FLOOR)
          pos[k] = q
          continue
        }
        if (fits(best.size + 0.15, mine)) {
          best = largest(mine, best.size + 0.15)
          pos[k] = q
          continue
        }
        const same = fits(best.size, mine)
        if (same && offCentre(same) < offCentre({ x: best.cx, y: best.cy }) - CENTRE_GAIN) {
          best = { cx: same.x, cy: same.y, size: best.size }
          pos[k] = q
        }
      }
    }

    if (!best) {
      // One territory that can't hold its label sinks this shorthand size; stop here rather than lay out the rest.
      unfit.push(id)
      break
    }
    Object.assign(anchors, pos)
    labels[id] = best
    placedRows.push(...stack(p, best.cx, best.cy, best.size, a).rows)
  }
  return { anchors, labels, unfit, placedRows }
}

/** Where to draw a dislodged piece on the table view: the usual spot if clear of every label, else the nearest clear spot. */
function dislodgedSpots(anchors: Record<string, Pt>, rows: Rect[]) {
  // The usual spot first, then every other spot within reach, nearest first.
  const spots: Pt[] = [DISLODGED_OFFSET]
  const reach = 48
  const grid: Pt[] = []
  for (let y = -reach; y <= reach; y += 1) for (let x = -reach; x <= reach; x += 1) if (Math.hypot(x, y) >= 9 && Math.hypot(x, y) <= reach) grid.push({ x, y })
  grid.sort((m, n) => Math.hypot(m.x - DISLODGED_OFFSET.x, m.y - DISLODGED_OFFSET.y) - Math.hypot(n.x - DISLODGED_OFFSET.x, n.y - DISLODGED_OFFSET.y))
  spots.push(...grid)
  const within = (r: Rect) => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= VIEWBOX.width && r.y1 <= VIEWBOX.height
  return Object.fromEntries(
    Object.entries(anchors).map(([k, a]) => {
      const d = spots.map((o) => ({ x: a.x + o.x, y: a.y + o.y })).find((q) => within(ringBox(q)) && !rows.some((r) => overlaps(r, ringBox(q))))
      return [k, d ?? { x: a.x + DISLODGED_OFFSET.x, y: a.y + DISLODGED_OFFSET.y }]
    }),
  )
}

// --- Pick the shorthand size: the largest every territory can hold ----------
const round = (n: number) => Math.round(n * 10) / 10
const fine = (n: number) => Math.round(n * 1000) / 1000
let chosen: { a: number; result: ReturnType<typeof layout> } | null = null
const tryA = (a: number) => {
  const t0 = Date.now()
  const result = layout(a)
  const sizes = Object.entries(result.labels).sort((x, y) => x[1].size - y[1].size)
  console.log(`shorthand ${a}: ${result.unfit.length ? `doesn't fit ${result.unfit.join(", ")}` : `fits; smallest names ${sizes.slice(0, 4).map(([id, l]) => `${id} ${l.size}`).join(", ")}`} (${Date.now() - t0} ms)`)
  return result
}
{
  let lo = 3
  let hi = 9
  const first = tryA(lo)
  if (first.unfit.length) throw new Error("Even a small shorthand doesn't fit every territory")
  chosen = { a: lo, result: first }
  // Stop once the bounds are a step (0.1) apart: compare in tenths, since 3.6 - 3.5 > 0.1 in floating point.
  while (Math.round((hi - lo) * 10) > 1) {
    const mid = round((lo + hi) / 2)
    const r = tryA(mid)
    if (r.unfit.length) hi = mid
    else {
      lo = mid
      chosen = { a: mid, result: r }
    }
  }
}
if (!chosen) throw new Error("No shorthand size fits every territory")

const { a, result } = chosen
const dislodged = dislodgedSpots(result.anchors, result.placedRows)
const moved = Object.entries(result.anchors).filter(([k, p]) => Math.hypot(p.x - UNIT_ANCHORS[k].x, p.y - UNIT_ANCHORS[k].y) > 0.01)

const pt = (p: Pt) => `{ x: ${fine(p.x)}, y: ${fine(p.y)} }`
const label = (id: string, l: Placed) => {
  const s = stack(PROVINCES[id], l.cx, l.cy, l.size, a)
  return `  ${id}: { x: ${fine(l.cx)}, size: ${l.size}, nameY: ${fine(s.nameY)}, abbrY: ${fine(s.abbrY)}${s.scY !== undefined ? `, scY: ${fine(s.scY)}` : ""} },`
}
const out = `// GENERATED by scripts/layout-map.ts — do not edit by hand.
// Where every piece stands (on every map), and the table view's full-name labels.
// ${moved.length} of ${Object.keys(UNIT_ANCHORS).length} piece spots moved from src/map/geometry.ts to make room.

import type { ProvinceId } from "../engine/types"
import type { FullLabel } from "./labels"

/** The shorthand's size on the table view's map: the same in every territory. */
export const ABBR_SIZE = ${a}

/** Where a piece stands, by location key (e.g. "par", "spa/nc"). */
export const ANCHORS: Record<string, { x: number; y: number }> = {
${Object.entries(result.anchors)
  .map(([k, p]) => `  ${k.includes("/") ? `"${k}"` : k}: ${pt(p)},`)
  .join("\n")}
}

/** The table view's label for each territory: name, then shorthand, then supply-center marker, centred on x. */
export const TV_LABELS: Record<ProvinceId, Omit<FullLabel, "name" | "abbr">> = {
${ids.map((id) => label(id, result.labels[id])).join("\n")}
}

/** Where the table view draws a dislodged piece, by location key: clear of every label. */
export const TV_DISLODGED: Record<string, { x: number; y: number }> = {
${Object.entries(dislodged)
  .map(([k, p]) => `  ${k.includes("/") ? `"${k}"` : k}: ${pt(p)},`)
  .join("\n")}
}
`
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
fs.writeFileSync(path.join(repoRoot, "src/map/layout.ts"), out)
console.log(`\nShorthand size ${a}. Moved ${moved.length} piece spots: ${moved.map(([k]) => k).join(", ")}`)
