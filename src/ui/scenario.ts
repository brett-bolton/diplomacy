// A standalone adjudication scenario, and its compact encoding for shareable URLs.

import { adjustmentDelta, buildSites } from "@/engine/adjudicate/adjust"
import { PROVINCES, homeCenters, isValidUnitLocation } from "@/engine/map/standard"
import type { AdjustmentOrder, MovementOrder } from "@/engine/orders"
import { customGame, type GameState } from "@/engine/phase"
import { POWERS, type Coast, type Location, type Power, type ProvinceId, type Unit, type UnitType } from "@/engine/types"

export type ScenarioSeason = "spring" | "fall" | "winter"

export interface Scenario {
  year: number
  /** Spring and Fall are movement phases; Winter is builds and disbands. */
  season: ScenarioSeason
  /** Powers taking part, in the order they were added. */
  powers: Power[]
  units: Unit[]
  /** Supply-center owners. A center that isn't listed is neutral. */
  owners: Record<ProvinceId, Power>
  /** Spring and Fall: at most one order per unit, keyed by the unit's province. */
  orders: MovementOrder[]
  /** Winter: each power's builds and disbands. */
  adjustments: Partial<Record<Power, AdjustmentOrder[]>>
}

export const EMPTY_SCENARIO: Scenario = { year: 1901, season: "spring", powers: [], units: [], owners: {}, orders: [], adjustments: {} }

/** The adjudicator plays every power, so it runs as the 7-player game. */
export function scenarioState(s: Scenario): GameState {
  return customGame(7, { year: s.year, season: s.season, units: s.units, owners: s.owners })
}

/** Each supply center with a unit on it, owned by that unit's power. */
export function ownersFromUnits(units: Unit[]): Record<ProvinceId, Power> {
  const owners: Record<ProvinceId, Power> = {}
  for (const u of units) if (PROVINCES[u.location.province]?.supplyCenter) owners[u.location.province] = u.power
  return owners
}

const ownersMap = (owners: Record<ProvinceId, Power>) => new Map(Object.entries(owners)) as Map<ProvinceId, Power>

/**
 * Keep only the Winter orders the position still allows: builds in a power's
 * free, owned home centers and disbands of its own units, no more than its
 * difference between centers and units. Units and owners can change after
 * the orders were given.
 */
export function validAdjustments(s: Pick<Scenario, "units" | "owners" | "adjustments">): Scenario["adjustments"] {
  const owners = ownersMap(s.owners)
  const out: Scenario["adjustments"] = {}
  for (const power of POWERS) {
    const list = s.adjustments[power] ?? []
    const delta = adjustmentDelta(power, owners, s.units)
    let kept: AdjustmentOrder[] = []
    if (delta > 0) {
      const sites = new Set(buildSites(power, owners, s.units))
      const seen = new Set<ProvinceId>()
      for (const o of list) {
        if (o.kind !== "build" || !sites.has(o.at.province) || seen.has(o.at.province) || !isValidUnitLocation(o.unitType, o.at)) continue
        seen.add(o.at.province)
        kept.push(o)
      }
      kept = kept.slice(0, delta)
    } else if (delta < 0) {
      const mine = new Set(s.units.filter((u) => u.power === power).map((u) => u.location.province))
      const seen = new Set<ProvinceId>()
      for (const o of list) {
        if (o.kind !== "remove" || !mine.has(o.unit) || seen.has(o.unit)) continue
        seen.add(o.unit)
        kept.push(o)
      }
      kept = kept.slice(0, -delta)
    }
    if (kept.length) out[power] = kept
  }
  return out
}

// ---------------------------------------------------------------------------
// Links

/**
 * `w` (owners: power → space-separated centers) is left out when every center
 * belongs to the unit standing on it and no other center is owned. Links made
 * before ownership existed have no `w` and read the same way. `a` holds Winter
 * orders as "power:build:F:stp/sc" or "power:remove:par".
 */
type Compact = { y: number; s: "s" | "f" | "w"; p: string[]; u: string[]; o: MovementOrder[]; w?: Record<string, string>; a?: string[] }

const SEASON_CODES = { spring: "s", fall: "f", winter: "w" } as const

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ""
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(text: string): string {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/")
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

const locText = (l: Location) => `${l.province}${l.coast ? "/" + l.coast : ""}`
function parseLoc(text: string): Location {
  const [province, coast] = text.split("/")
  return coast ? { province, coast: coast as Coast } : { province }
}

function sameOwners(a: Record<ProvinceId, Power>, b: Record<ProvinceId, Power>): boolean {
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k])
}

export function encodeScenario(s: Scenario): string {
  const c: Compact = {
    y: s.year,
    s: SEASON_CODES[s.season],
    p: s.powers,
    u: s.units.map((u) => `${u.power}:${u.type}:${locText(u.location)}`),
    o: s.season === "winter" ? [] : s.orders,
  }
  if (!sameOwners(s.owners, ownersFromUnits(s.units))) {
    const w: Record<string, string> = {}
    for (const [prov, power] of Object.entries(s.owners)) w[power] = w[power] ? `${w[power]} ${prov}` : prov
    c.w = w
  }
  if (s.season === "winter") {
    const a = POWERS.flatMap((p) =>
      (s.adjustments[p] ?? []).flatMap((o) => (o.kind === "build" ? [`${p}:build:${o.unitType}:${locText(o.at)}`] : o.kind === "remove" ? [`${p}:remove:${o.unit}`] : [])),
    )
    if (a.length) c.a = a
  }
  return toBase64Url(JSON.stringify(c))
}

/** Decode a scenario from a URL hash; anything malformed is dropped, never thrown. */
export function decodeScenario(hash: string): Scenario | null {
  const raw = hash.replace(/^#/, "")
  if (!raw) return null
  try {
    const c = JSON.parse(fromBase64Url(raw)) as Compact
    const powers = (Array.isArray(c.p) ? c.p : []).filter((p): p is Power => POWERS.includes(p as Power))
    const join = (p: Power) => {
      if (!powers.includes(p)) powers.push(p)
    }
    const units: Unit[] = []
    for (const s of Array.isArray(c.u) ? c.u : []) {
      const [power, type, where] = String(s).split(":")
      const loc = parseLoc(where ?? "")
      if (!POWERS.includes(power as Power) || !PROVINCES[loc.province]) continue
      if (!isValidUnitLocation(type as UnitType, loc)) continue
      if (units.some((u) => u.location.province === loc.province)) continue
      units.push({ power: power as Power, type: type as UnitType, location: loc })
      join(power as Power)
    }
    let owners: Record<ProvinceId, Power>
    if (c.w && typeof c.w === "object") {
      owners = {}
      for (const [power, list] of Object.entries(c.w)) {
        if (!POWERS.includes(power as Power)) continue
        for (const prov of String(list).split(" ")) if (PROVINCES[prov]?.supplyCenter) owners[prov] = power as Power
      }
      for (const p of new Set(Object.values(owners))) join(p)
    } else owners = ownersFromUnits(units)
    const orders = (Array.isArray(c.o) ? c.o : []).filter(
      (o) => o && typeof o === "object" && typeof o.unit === "string" && units.some((u) => u.location.province === o.unit),
    )
    const year = Number.isInteger(c.y) && c.y >= 1900 && c.y <= 2100 ? c.y : 1901
    const season: ScenarioSeason = c.s === "f" ? "fall" : c.s === "w" ? "winter" : "spring"
    const adjustments: Scenario["adjustments"] = {}
    if (season === "winter") {
      for (const s of Array.isArray(c.a) ? c.a : []) {
        const [power, kind, a, b] = String(s).split(":")
        if (!POWERS.includes(power as Power)) continue
        const p = power as Power
        if (kind === "build" && (a === "A" || a === "F") && b && homeCenters(p).includes(parseLoc(b).province)) {
          adjustments[p] = [...(adjustments[p] ?? []), { kind: "build", unitType: a, at: parseLoc(b) }]
        } else if (kind === "remove" && a) adjustments[p] = [...(adjustments[p] ?? []), { kind: "remove", unit: a }]
      }
    }
    const scenario: Scenario = { year, season, powers, units, owners, orders, adjustments }
    return { ...scenario, adjustments: validAdjustments(scenario) }
  } catch {
    return null
  }
}
