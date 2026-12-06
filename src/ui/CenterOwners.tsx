// Supply-center owners as a grid of pickers, one per center: used when setting
// up a custom position for a game, and in the standalone adjudicator.

import { PROVINCES, SUPPLY_CENTERS } from "@/engine/map/standard"
import { POWERS, type Power, type ProvinceId } from "@/engine/types"
import { powerName } from "./text"

const BY_NAME = [...SUPPLY_CENTERS].sort((a, b) => PROVINCES[a].name.localeCompare(PROVINCES[b].name))

export function CenterOwners({ owners, onChange }: { owners: Record<ProvinceId, Power>; onChange: (owners: Record<ProvinceId, Power>) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {BY_NAME.map((sc) => (
        <label key={sc} className="flex items-center justify-between gap-2 rounded-sm border border-line-strong pl-2">
          <span className="truncate text-xs">{PROVINCES[sc].name}</span>
          <select
            aria-label={`Owner of ${PROVINCES[sc].name}`}
            className="min-h-11 min-w-0 rounded-sm bg-transparent"
            value={owners[sc] ?? ""}
            onChange={(e) => {
              const next = { ...owners }
              if (e.target.value) next[sc] = e.target.value as Power
              else delete next[sc]
              onChange(next)
            }}
          >
            <option value="">Neutral</option>
            {POWERS.map((p) => (
              <option key={p} value={p}>
                {powerName(p)}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}
