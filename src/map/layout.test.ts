// Checks the generated layout (src/map/layout.ts, from scripts/layout-map.ts)
// against the table view's label rules and the phone map's piece rules.

import { describe, expect, it } from "vitest"
import { PROVINCE_IDS, PROVINCES, neighbors } from "../engine/map/standard"
import type { Coast } from "../engine/types"
import { DECOR_PATHS, LABEL_FONT_SIZE, LABELS, PROVINCE_PATHS, SC_MARKERS, SC_RADIUS, UNIT_ANCHORS, UNIT_RADIUS } from "./geometry"
import { inside, overlaps, pathRings, pieceBox, ringBox, stack, textWidth, type Pt, type Rect } from "./labels"
import { ABBR_SIZE, ANCHORS, TV_DISLODGED, TV_LABELS } from "./layout"

const shapes = Object.fromEntries(PROVINCE_IDS.map((id) => [id, pathRings(PROVINCE_PATHS[id])]))
const water = DECOR_PATHS.filter((d) => d.kind === "water").map((d) => pathRings(d.d))
/** The ink of the label's rows (name, shorthand, marker), rebuilt from the generated baselines. */
function rowsAt(id: string): Rect[] {
  const l = TV_LABELS[id]
  // stack() is centred on a y; find the centre that reproduces the generated name baseline.
  const probe = stack(PROVINCES[id], l.x, 0, l.size, ABBR_SIZE)
  return stack(PROVINCES[id], l.x, l.nameY - probe.nameY, l.size, ABBR_SIZE).ink
}
/** Whether a rectangle lies inside a territory (corners and points along every edge). */
function rectInside(rings: Pt[][], r: Rect): boolean {
  const pts: Pt[] = []
  for (let k = 0; k <= 8; k++) {
    const x = r.x0 + ((r.x1 - r.x0) * k) / 8
    const y = r.y0 + ((r.y1 - r.y0) * k) / 8
    pts.push({ x, y: r.y0 }, { x, y: r.y1 }, { x: r.x0, y }, { x: r.x1, y })
  }
  return pts.every((p) => inside(rings, p.x, p.y))
}
const edgeDistance = (rings: Pt[][], p: Pt) => {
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
const keys = Object.keys(UNIT_ANCHORS)
// Armies only inland, fleets only at sea, either on a coast.
const pieces = keys.map((k) => pieceBox(ANCHORS[k], PROVINCES[k.split("/")[0]].kind as "inland" | "sea" | "coastal"))

describe("table-view labels", () => {
  it("uses a good-sized shorthand, the same everywhere", () => {
    expect(ABBR_SIZE).toBeGreaterThanOrEqual(5)
  })

  it("names every territory, on one line, fully inside it", () => {
    expect(Object.keys(TV_LABELS).sort()).toEqual(Object.keys(LABELS).sort())
    for (const id of Object.keys(TV_LABELS)) {
      const [name] = rowsAt(id)
      expect(rectInside(shapes[id], name), `${id} name inside`).toBe(true)
      expect(TV_LABELS[id].size, id).toBeGreaterThan(0)
    }
  })

  it("centres the shorthand under the name and the supply-center marker under the shorthand, all inside", () => {
    for (const id of Object.keys(TV_LABELS)) {
      const l = TV_LABELS[id]
      const rows = rowsAt(id)
      expect(rows).toHaveLength(SC_MARKERS[id] ? 3 : 2)
      for (const r of rows) {
        expect((r.x0 + r.x1) / 2, `${id} row centred`).toBeCloseTo(l.x, 5)
        expect(rectInside(shapes[id], r), `${id} row inside`).toBe(true)
      }
      for (let k = 1; k < rows.length; k++) expect(rows[k].y0, `${id} rows stacked`).toBeGreaterThanOrEqual(rows[k - 1].y1 - 1e-9)
      expect(l.abbrY, id).toBeGreaterThan(l.nameY)
      if (SC_MARKERS[id]) expect(l.scY! - SC_RADIUS, `${id} marker under the shorthand`).toBeGreaterThan(l.abbrY)
      else expect(l.scY).toBeUndefined()
    }
  })

  it("never puts a name, shorthand or marker on a piece or on another label", () => {
    const all = Object.keys(TV_LABELS).map((id) => [id, rowsAt(id)] as const)
    for (const [id, rows] of all)
      for (const r of rows)
        for (let k = 0; k < keys.length; k++) expect(overlaps(r, pieces[k]), `${id} on the piece at ${keys[k]}`).toBe(false)
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++)
        for (const a of all[i][1]) for (const b of all[j][1]) expect(overlaps(a, b), `${all[i][0]} on ${all[j][0]}`).toBe(false)
  })

  it("draws dislodged pieces clear of every label", () => {
    const rows = Object.keys(TV_LABELS).flatMap(rowsAt)
    for (const k of keys) for (const r of rows) expect(overlaps(ringBox(TV_DISLODGED[k]), r), `dislodged ${k}`).toBe(false)
  })
})

describe("piece spots (every map)", () => {
  it("has a spot for every location", () => {
    expect(Object.keys(ANCHORS).sort()).toEqual([...keys].sort())
  })

  it("puts every spot inside its own territory, no other, and off the water inlets", () => {
    for (const k of keys) {
      const a = ANCHORS[k]
      const id = k.split("/")[0]
      expect(inside(shapes[id], a.x, a.y), `${k} inside ${id}`).toBe(true)
      expect(PROVINCE_IDS.filter((o) => o !== id && inside(shapes[o], a.x, a.y)), `${k} also inside`).toEqual([])
      expect(water.some((w) => inside(w, a.x, a.y)), `${k} on water`).toBe(false)
    }
  })

  it("keeps spots at least 8 units apart", () => {
    for (let i = 0; i < keys.length; i++)
      for (let j = i + 1; j < keys.length; j++) {
        const d = Math.hypot(ANCHORS[keys[i]].x - ANCHORS[keys[j]].x, ANCHORS[keys[i]].y - ANCHORS[keys[j]].y)
        expect(d, `${keys[i]} vs ${keys[j]}`).toBeGreaterThanOrEqual(8)
      }
  })

  it("keeps pieces off the phone map's shorthand labels and supply-center dots", () => {
    for (const k of keys) {
      const a = ANCHORS[k]
      const id = k.split("/")[0]
      const l = LABELS[id]
      const hw = textWidth(PROVINCES[id].abbr, LABEL_FONT_SIZE) / 2
      const hh = (0.72 * LABEL_FONT_SIZE) / 2
      const dx = Math.max(Math.abs(a.x - l.x) - hw, 0)
      const dy = Math.max(Math.abs(a.y - l.y) - hh, 0)
      expect(Math.hypot(dx, dy), `${k} vs its label`).toBeGreaterThanOrEqual(UNIT_RADIUS - 0.5)
      if (SC_MARKERS[id]) expect(Math.hypot(a.x - SC_MARKERS[id].x, a.y - SC_MARKERS[id].y), `${k} vs its dot`).toBeGreaterThanOrEqual(UNIT_RADIUS + SC_RADIUS)
    }
  })

  it("keeps each split-coast fleet on the side of its own coast", () => {
    for (const id of PROVINCE_IDS.filter((p) => PROVINCES[p].coasts)) {
      const coasts = PROVINCES[id].coasts as Coast[]
      const near = (c: Coast) => new Set(neighbors("F", { province: id, coast: c }).map((l) => l.province))
      for (const c of coasts) {
        const other = coasts.find((o) => o !== c) as Coast
        for (const n of [...near(c)].filter((x) => !near(other).has(x))) {
          expect(edgeDistance(shapes[n], ANCHORS[`${id}/${c}`]), `${id}/${c} nearer ${n}`).toBeLessThan(edgeDistance(shapes[n], ANCHORS[`${id}/${other}`]))
        }
      }
    }
  })
})

