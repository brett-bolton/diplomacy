import { describe, expect, it } from "vitest"
import { PROVINCES } from "../engine/map/standard"
import { LABELS, SC_MARKERS, SC_RADIUS, UNIT_ANCHORS } from "./geometry"
import { ABBR_SCALE, fullLayout, MIN_LABEL_SIZE, overlaps, pathRings, pieceBoxes, ringBox, type FullLabel } from "./labels"

const { labels, dislodged } = fullLayout()
const all = Object.entries(labels) as [string, FullLabel][]

describe("table-view map labels", () => {
  it("reads straight-line outlines, relative and absolute", () => {
    expect(pathRings("m10 10l5 0 0 5-5 0z")).toEqual([[{ x: 10, y: 10 }, { x: 15, y: 10 }, { x: 15, y: 15 }, { x: 10, y: 15 }]])
    expect(pathRings("M0 0H4V3Z m10 0h2v2z")).toEqual([
      [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }],
      [{ x: 10, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 2 }],
    ])
  })

  it("names every territory on one line, with its shorthand, at a readable size", () => {
    expect(all.map(([id]) => id).sort()).toEqual(Object.keys(LABELS).sort())
    for (const [id, l] of all) {
      expect(l.name, id).toBe(PROVINCES[id].name)
      expect(l.abbr, id).toBe(PROVINCES[id].abbr)
      expect(l.size, id).toBeGreaterThanOrEqual(3)
      expect(l.size, id).toBeGreaterThanOrEqual(MIN_LABEL_SIZE)
      expect(l.size, id).toBeLessThanOrEqual(9)
    }
  })

  it("never puts a name, shorthand or supply-center marker on a piece or on another label", () => {
    const pieces = pieceBoxes()
    expect(pieces).toHaveLength(Object.keys(UNIT_ANCHORS).length)
    for (const [id, l] of all) for (const p of pieces) expect(overlaps(l.box, p), `${id} on a piece`).toBe(false)
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) expect(overlaps(all[i][1].box, all[j][1].box), `${all[i][0]} on ${all[j][0]}`).toBe(false)
  })

  it("puts each supply-center marker directly under its shorthand, inside the label block", () => {
    for (const id of Object.keys(SC_MARKERS)) {
      const l = labels[id]!
      expect(l.scY, id).toBeDefined()
      const shorthandBottom = l.abbrY + 0.25 * ABBR_SCALE * l.size
      expect(l.scY! - SC_RADIUS, id).toBeGreaterThan(shorthandBottom)
      expect(l.scY! - SC_RADIUS - shorthandBottom, id).toBeLessThan(2)
      expect(l.scY! + SC_RADIUS, id).toBeLessThanOrEqual(l.box.y1 + 1e-9)
    }
    expect(labels.bur!.scY).toBeUndefined()
  })

  it("draws dislodged units clear of every label", () => {
    for (const key of Object.keys(UNIT_ANCHORS)) {
      const d = dislodged[key]
      expect(d, key).toBeDefined()
      for (const [id, l] of all) expect(overlaps(ringBox(d), l.box), `dislodged ${key} on ${id}`).toBe(false)
    }
  })
})
