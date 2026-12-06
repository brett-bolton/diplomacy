"use client"

// Names first: every seat is named now, and each player gets their own one-time
// link (a QR code to scan, or sent from the creator's phone).

import { useMemo, useState, type ReactNode } from "react"
import { checkCustomPosition, type CustomPosition } from "@/engine/custom"
import { PROVINCES, STANDARD_START, homeCenters, isValidUnitLocation } from "@/engine/map/standard"
import { POWERS, type Coast, type Power, type ProvinceId, type Unit, type UnitType } from "@/engine/types"
import { VARIANTS } from "@/engine/variants"
import type { NewParticipant } from "@/server/games"
import { Button, Card, ErrorText, FieldError, Pill, Segmented, focusFirstInvalid, inputCls } from "./kit"
import { FormWithSummary, Unset } from "./layout"
import { CenterOwners } from "./CenterOwners"
import { BoardChoice, CountPicker, CreateButton, countHint, timeLimitSummary, type CommonFields } from "./NewGameParts"
import { placeName, powerName, unitLabel } from "./text"

function seatLabel(powers: Power[]) {
  return powers.map(powerName).join(" + ")
}

function standardPosition(): CustomPosition {
  const owners: Record<ProvinceId, Power> = {}
  for (const p of POWERS) for (const sc of homeCenters(p)) owners[sc] = p
  return { year: 1901, season: "spring", units: STANDARD_START.map((u) => ({ ...u, location: { ...u.location } })), owners }
}

/** "none", or an index into the participants: the seats in order, then a standalone game master. */
type Me = number | "none"

export function NewGameNames({ common, head }: { common: CommonFields; head: ReactNode }) {
  const [count, setCount] = useState(7)
  const [names, setNames] = useState<string[]>(Array(7).fill(""))
  const [gmMode, setGmMode] = useState<"player" | "other">("player")
  const [gmSeat, setGmSeat] = useState(0)
  const [gmName, setGmName] = useState("")
  const [me, setMe] = useState<Me>("none")
  const [start, setStart] = useState<"standard" | "custom">("standard")
  const [physicalBoard, setPhysicalBoard] = useState(false)
  const [custom, setCustom] = useState<CustomPosition>(standardPosition)
  /** Set by a Create that was stopped: empty name fields are marked from then on. */
  const [marking, setMarking] = useState(false)

  const variant = VARIANTS[count]
  const seats = variant.seats
  const check = useMemo(() => (start === "custom" ? checkCustomPosition(custom, count) : { errors: [], warnings: [] }), [start, custom, count])

  function setCountAndResize(n: number) {
    setCount(n)
    setNames((old) => Array.from({ length: n }, (_, i) => old[i] ?? ""))
    setGmSeat(0)
    setMe("none")
  }

  /** Shuffle who plays which power. The game master and "you" stay with the person, not the seat. */
  function shuffle() {
    const order = names.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    setNames(order.map((from) => names[from]))
    setGmSeat(order.indexOf(gmSeat))
    if (typeof me === "number" && me < seats.length) setMe(order.indexOf(me))
  }

  function chooseGmMode(m: "player" | "other") {
    setGmMode(m)
    if (m === "player" && me === seats.length) setMe("none")
  }

  function input() {
    const participants: NewParticipant[] = names.map((n, seat) => ({ name: n.trim(), seat, isGameMaster: gmMode === "player" && seat === gmSeat }))
    if (gmMode === "other") participants.push({ name: gmName.trim(), seat: null, isGameMaster: true })
    return {
      name: common.name.trim() || "Diplomacy",
      private: common.isPrivate,
      mode: "names" as const,
      playerCount: count,
      participants,
      custom: start === "custom" ? custom : undefined,
      physicalBoard,
      timeLimitMinutes: common.timeLimitMinutes,
      creator: me === "none" ? undefined : { participant: me },
    }
  }

  function problem() {
    if (common.timeLimitProblem) return common.timeLimitProblem
    if (names.some((n) => !n.trim())) return "Enter a name for every seat."
    if (gmMode === "other" && !gmName.trim()) return "Enter the game master's name."
    if (start === "custom" && check.errors.length) return "Fix the starting position first."
    return null
  }

  const filled = names.filter((n) => n.trim()).length
  const summary = [
    { label: "Game", value: common.name.trim() || <Unset>Diplomacy</Unset> },
    { label: "Players", value: count },
    { label: "Names entered", value: `${filled} of ${count}` },
    { label: "Game master", value: gmMode === "player" ? names[gmSeat]?.trim() || seatLabel(seats[gmSeat]) : gmName.trim() || <Unset>Someone else</Unset> },
    {
      label: "You",
      value: me === "none" ? <Unset>Not playing on this phone</Unset> : me < seats.length ? `${names[me]?.trim() || "Player"} · ${seatLabel(seats[me])}` : `${gmName.trim() || "Game master"} · not playing`,
    },
    { label: "Board", value: physicalBoard ? "Playing on a board" : "App only" },
    { label: "Games list", value: common.isPrivate ? "Private" : "Listed" },
    { label: "Time limit", value: timeLimitSummary(common) },
    { label: "Start", value: start === "standard" ? "Standard" : `In progress · ${custom.season === "spring" ? "Spring" : "Fall"} ${custom.year}` },
  ]

  return (
    <FormWithSummary
      summary={summary}
      action={
        <CreateButton
          input={input}
          check={problem}
          next={(code) => `/g/${code}/admin`}
          onProblem={() => {
            setMarking(true)
            common.onProblem()
            focusFirstInvalid()
          }}
        />
      }
    >
      {head}
      <Card className="space-y-3 p-4">
        <div>
          <span className="text-sm text-text-2">Players</span>
          <div className="mt-1">
            <CountPicker count={count} onChange={setCountAndResize} />
          </div>
          <p className="mt-2 text-xs text-text-3">{countHint(count)}</p>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Who plays which power</span>
          <Button variant="ghost" className="-my-2 px-2 text-sm" onClick={shuffle}>
            Shuffle
          </Button>
        </div>
        <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-x-3 lg:space-y-0 lg:gap-y-3">
        {seats.map((powers, i) => (
          <label key={i} className="block">
            <span className="text-sm text-text-2">{seatLabel(powers)}</span>
            <input
              className={inputCls}
              value={names[i] ?? ""}
              onChange={(e) => setNames((ns) => ns.map((n, j) => (j === i ? e.target.value : n)))}
              placeholder="Player name"
              maxLength={40}
              aria-invalid={marking && !names[i]?.trim() ? true : undefined}
            />
            {marking && !names[i]?.trim() ? <FieldError>Enter a name.</FieldError> : null}
          </label>
        ))}
        </div>
        {variant.unplayed.length ? <p className="text-xs text-text-3">Unplayed: {variant.unplayed.map(powerName).join(", ")}</p> : null}
      </Card>

      <Card className="space-y-3 p-4">
        <span className="text-sm font-medium">Game master</span>
        <p className="text-xs text-text-3">The game master runs the optional turn timer. They never see anyone&apos;s orders early.</p>
        <Segmented
          label="Game master"
          options={[
            { value: "player" as const, label: "One of the players" },
            { value: "other" as const, label: "Someone else" },
          ]}
          value={gmMode}
          onChange={chooseGmMode}
        />
        {gmMode === "player" ? (
          <select className={inputCls} value={gmSeat} onChange={(e) => setGmSeat(Number(e.target.value))} aria-label="Game master">
            {seats.map((powers, i) => (
              <option key={i} value={i}>
                {(names[i] || "Player") + " · " + seatLabel(powers)}
              </option>
            ))}
          </select>
        ) : (
          <>
            <input
              className={inputCls}
              value={gmName}
              onChange={(e) => setGmName(e.target.value)}
              placeholder="Game master's name"
              aria-label="Game master's name"
              maxLength={40}
              aria-invalid={marking && !gmName.trim() ? true : undefined}
            />
            {marking && !gmName.trim() ? <FieldError>Enter the game master&apos;s name.</FieldError> : null}
          </>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <span className="text-sm font-medium">Which one is you?</span>
        <select className={inputCls} value={String(me)} onChange={(e) => setMe(e.target.value === "none" ? "none" : Number(e.target.value))} aria-label="Which one is you?">
          <option value="none">Not playing on this phone</option>
          {seats.map((powers, i) => (
            <option key={i} value={i}>
              {(names[i] || "Player") + " · " + seatLabel(powers)}
            </option>
          ))}
          {gmMode === "other" ? <option value={seats.length}>{(gmName || "Game master") + " · game master, not playing"}</option> : null}
        </select>
        <p className="text-xs text-text-3">
          {me === "none"
            ? "This phone sets the game up and hands out the links. To play on it later, open your own link here."
            : "This phone joins as you straight away, so you won't need your own link."}
        </p>
      </Card>

      <BoardChoice value={physicalBoard} onChange={setPhysicalBoard} />

      <Card className="space-y-3 p-4">
        <span className="text-sm font-medium">Starting position</span>
        <Segmented
          label="Starting position"
          options={[
            { value: "standard" as const, label: "Standard start" },
            { value: "custom" as const, label: "Game in progress" },
          ]}
          value={start}
          onChange={setStart}
        />
        {start === "custom" ? <CustomEditor value={custom} onChange={setCustom} errors={check.errors} warnings={check.warnings} /> : null}
      </Card>
    </FormWithSummary>
  )
}

export function CustomEditor({ value, onChange, errors, warnings }: { value: CustomPosition; onChange: (v: CustomPosition) => void; errors: string[]; warnings: string[] }) {
  const [power, setPower] = useState<Power>("ENG")
  const [type, setType] = useState<UnitType>("A")
  const [prov, setProv] = useState<string>("")
  const [coast, setCoast] = useState<Coast | "">("")

  const occupied = new Set(value.units.map((u) => u.location.province))
  const choices = Object.values(PROVINCES)
    .filter((p) => !occupied.has(p.id) && (type === "A" ? p.kind !== "sea" : p.kind !== "inland"))
    .sort((a, b) => a.name.localeCompare(b.name))
  const coasts = type === "F" && prov ? (PROVINCES[prov]?.coasts ?? []) : []

  function add() {
    if (!prov) return
    const loc = coast ? { province: prov, coast } : { province: prov }
    if (!isValidUnitLocation(type, loc)) return
    onChange({ ...value, units: [...value.units, { power, type, location: loc }] })
    setProv("")
    setCoast("")
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-2">Enter the position as it stands right now. Start from the standard setup and change what&apos;s different.</p>
      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="text-sm text-text-2">Year</span>
          <input className={inputCls} inputMode="numeric" value={value.year} onChange={(e) => onChange({ ...value, year: Number(e.target.value) || 0 })} />
        </label>
        <label>
          <span className="text-sm text-text-2">Next orders</span>
          <select className={inputCls} value={value.season} onChange={(e) => onChange({ ...value, season: e.target.value as "spring" | "fall" })}>
            <option value="spring">Spring</option>
            <option value="fall">Fall</option>
          </select>
        </label>
      </div>

      <div>
        <p className="mb-1 text-sm font-medium">Units</p>
        {POWERS.map((p) => {
          const list = value.units.filter((u) => u.power === p)
          if (!list.length) return null
          return (
            <div key={p} className="mb-2">
              <p className="text-xs text-text-3">{powerName(p)}</p>
              <div className="flex flex-wrap gap-x-1.5">
                {list.map((u: Unit) => (
                  // The chip is small; the button around it is 44px high.
                  <button
                    key={u.location.province}
                    onClick={() => onChange({ ...value, units: value.units.filter((x) => x !== u) })}
                    className="group inline-flex min-h-11 items-center"
                    aria-label={`Remove ${unitLabel(u)}`}
                  >
                    <span className="rounded-sm border border-line bg-surface-2 px-2.5 py-1 font-mono text-xs group-hover:border-line-strong">{unitLabel(u)} ×</span>
                  </button>
                ))}
              </div>
            </div>
          )
        })}
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <select className={inputCls} value={power} onChange={(e) => setPower(e.target.value as Power)} aria-label="Power">
            {POWERS.map((p) => (
              <option key={p} value={p}>
                {powerName(p)}
              </option>
            ))}
          </select>
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as UnitType)} aria-label="Unit type">
            <option value="A">Army</option>
            <option value="F">Fleet</option>
          </select>
          <select className={inputCls} value={prov} onChange={(e) => setProv(e.target.value)} aria-label="Province">
            <option value="">Province…</option>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {coasts.length ? (
            <select className={inputCls} value={coast} onChange={(e) => setCoast(e.target.value as Coast)} aria-label="Coast">
              <option value="">Coast…</option>
              {coasts.map((c) => (
                <option key={c} value={c}>
                  {placeName({ province: prov, coast: c })}
                </option>
              ))}
            </select>
          ) : (
            <span />
          )}
        </div>
        <Button className="mt-2 w-full" onClick={add} disabled={!prov || (coasts.length > 0 && !coast)}>
          Add unit
        </Button>
      </div>

      <div>
        <p className="mb-1 text-sm font-medium">Supply center owners</p>
        <CenterOwners owners={value.owners} onChange={(owners) => onChange({ ...value, owners })} />
      </div>

      {errors.map((e) => (
        <ErrorText key={e}>{e}</ErrorText>
      ))}
      {warnings.length ? (
        <div className="space-y-1">
          {warnings.map((w) => (
            <div key={w}>
              <Pill tone="warning">{w}</Pill>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
