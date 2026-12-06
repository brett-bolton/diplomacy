"use client"

// The lobby (join first): who has joined, their powers, and, for the creator,
// the invite link and everything needed to start the game.

import Link from "next/link"
import { useState } from "react"
import type { Power } from "@/engine/types"
import type { LobbyAction, LobbyMember, LobbyView } from "@/server/games"
import type { LobbySettings } from "@/server/schema"
import { api } from "./api"
import { ListingSetting } from "./BoardSetting"
import { Button, Card, Choice, ChoiceList, ErrorText, HomeLink, Pill, Sheet, inputCls, linkCls } from "./kit"
import { Columns } from "./layout"
import { ManageLink } from "./ManageLink"
import { ASSIGNMENT_HINTS } from "./NewGameLobby"
import { limitLabel } from "./result"
import { ShareLink } from "./ShareLink"
import { powerName } from "./text"

const seatLabel = (powers: Power[]) => powers.map(powerName).join(" + ")

function roleLine(m: LobbyMember): string {
  const parts = [m.powers.length ? seatLabel(m.powers) : m.plays ? "No power yet" : ""]
  if (m.isGameMaster) parts.push(m.plays ? "game master" : "Game master, not playing")
  return parts.filter(Boolean).join(" · ")
}

export function Lobby({ view, code, refresh }: { view: LobbyView; code: string; refresh: () => void }) {
  const { lobby, me } = view
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

  async function run(change: LobbyAction) {
    setBusy(true)
    setError(null)
    try {
      await api.lobby(code, change)
      refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const players = lobby.members.filter((m) => m.plays)
  const settled = lobby.seats !== null
  const holder = (seat: number) => lobby.members.find((m) => m.seat === seat)
  const mine = lobby.members.find((m) => m.id === me.participantId)
  const editingMember = lobby.members.find((m) => m.id === editing) ?? null
  const joinedText = lobby.countMode === "fixed" ? `${players.length} of ${lobby.playerCount} joined` : `${players.length} joined`

  const playersCard = (
    <Card className="order-2 p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold">Players</h2>
        <span className="text-sm text-text-2">{joinedText}</span>
      </div>
      {lobby.members.length === 0 ? <p className="mt-2 text-sm text-text-2">Nobody has joined yet.</p> : null}
      <ul className="mt-2 divide-y divide-line">
        {lobby.members.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium">
                {m.name}
                {m.id === me.participantId ? <span className="font-normal text-text-3"> · you</span> : null}
              </p>
              <p className="text-sm text-text-2">{roleLine(m)}</p>
            </div>
            {me.manager ? (
              <Button variant="ghost" className="shrink-0 px-2 text-sm" onClick={() => setEditing(m.id)} aria-label={`Change ${m.name}`}>
                Change
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  )

  return (
    <div className="space-y-4">
      <div>
        <HomeLink className="-mt-4" />
        <p className="text-sm text-text-2">Game code {view.game.code}</p>
        <h1 className="font-display text-3xl font-semibold leading-tight">{view.game.name}</h1>
        <p className="mt-1 text-text-2">
          Waiting to start.{view.game.timeLimitMinutes ? ` This game has a time limit of ${limitLabel(view.game.timeLimitMinutes)}, counted from when it starts.` : ""}
        </p>
      </div>

      <Columns
        left={
          <>
            {playersCard}
            {me.manager ? <CreatorControls view={view} busy={busy} run={run} className="order-4" /> : null}
            <div className="order-5 space-y-4 empty:hidden">
              {!me.manager ? (
                <p className="text-sm italic text-text-2">
                  {me.participantId ? "The game creator starts the game when everyone has a power." : "You're watching. To play, ask the game creator for the invite link."}
                </p>
              ) : null}
              <ErrorText>{error}</ErrorText>
              {me.manager ? (
                <Link href={`/g/${view.game.code}/tv`} target="_blank" className={linkCls}>
                  Open the table view on a TV ›
                </Link>
              ) : null}
              {me.manager ? <ListingSetting isPrivate={view.game.isPrivate} code={code} onChanged={refresh} /> : null}
              {me.manager ? <ManageLink code={code} gameName={view.game.name} linkOut={view.game.manageLinkOut} onChanged={refresh} /> : null}
            </div>
          </>
        }
        right={
          <>
            {me.manager && lobby.inviteUrl ? (
              <Card className="order-1 space-y-3 p-4">
                <h2 className="font-display text-lg font-semibold">Invite players</h2>
                {lobby.open ? (
                  <>
                    <p className="text-sm text-text-2">Anyone with this link or QR code can join until you start the game. They&apos;ll be asked for their name.</p>
                    <ShareLink url={lobby.inviteUrl} subject={`Join ${view.game.name}`} message={`Join our Diplomacy game, ${view.game.name}:`} />
                  </>
                ) : (
                  <p className="text-sm text-text-2">
                    {lobby.countMode === "fixed" ? "The game is full." : "Joining is closed."} {lobby.countMode === "joined" ? "Reopen it to let more people in." : "Raise the number of players to let more people in."}
                  </p>
                )}
              </Card>
            ) : null}

            {mine?.plays && lobby.assignment === "pick" ? (
              <Card className="order-3 space-y-3 p-4">
                <h2 className="font-display text-lg font-semibold">Pick your power</h2>
                {settled ? (
                  <ChoiceList aria-label="Powers">
                    {lobby.seats!.map((powers, i) => {
                      const h = holder(i)
                      const taken = h && h.id !== mine.id
                      return (
                        <Choice key={i} selected={mine.seat === i} onClick={() => !taken && !busy && run({ action: "claim", seat: mine.seat === i ? null : i })} hint={taken ? h.name : mine.seat === i ? "Yours · tap to let go" : "Open"}>
                          {seatLabel(powers)}
                        </Choice>
                      )
                    })}
                  </ChoiceList>
                ) : (
                  <p className="text-sm text-text-2">You can pick once everyone&apos;s in and the game creator closes joining.</p>
                )}
              </Card>
            ) : mine?.plays ? (
              <Card className="order-3 p-4 text-sm text-text-2">
                {mine.seat !== null
                  ? `You're playing ${seatLabel(mine.powers)}.`
                  : lobby.assignment === "random"
                    ? "The game creator will deal the powers at random."
                    : "The game creator will give everyone a power."}
              </Card>
            ) : null}
          </>
        }
      />

      <Sheet open={!!editingMember} onClose={() => setEditing(null)} title={editingMember?.name ?? ""}>
        {editingMember ? <MemberSheet view={view} member={editingMember} busy={busy} run={run} done={() => setEditing(null)} /> : null}
      </Sheet>
    </div>
  )
}

function CreatorControls({ view, busy, run, className = "" }: { view: LobbyView; busy: boolean; run: (c: LobbyAction) => Promise<void>; className?: string }) {
  const { lobby } = view
  const players = lobby.members.filter((m) => m.plays)
  const settled = lobby.seats !== null
  const unseated = players.filter((m) => m.seat === null).length

  return (
    <Card className={`space-y-4 p-4 ${className}`}>
      <h2 className="font-display text-lg font-semibold">Setup</h2>

      <label className="block">
        <span className="text-sm text-text-2">Number of players</span>
        <select
          className={inputCls}
          value={lobby.countMode === "fixed" ? String(lobby.playerCount) : "joined"}
          disabled={busy}
          onChange={(e) => run({ action: "settings", playerCount: e.target.value === "joined" ? null : Number(e.target.value) })}
        >
          <option value="joined">Decide when we start</option>
          {[2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>
              {n} players
            </option>
          ))}
        </select>
      </label>

      {lobby.countMode === "joined" ? (
        settled ? (
          <div className="space-y-1">
            <p className="text-sm text-text-2">Joining is closed: a {lobby.playerCount}-player game.</p>
            <Button className="w-full" disabled={busy} onClick={() => run({ action: "reopenJoining" })}>
              Reopen joining
            </Button>
          </div>
        ) : (
          <Button className="w-full" disabled={busy || players.length < 2} onClick={() => run({ action: "closeJoining" })}>
            {players.length < 2 ? "Close joining (needs 2 players)" : `Close joining: ${players.length} players`}
          </Button>
        )
      ) : null}

      <label className="block">
        <span className="text-sm text-text-2">Handing out powers</span>
        <select className={inputCls} value={lobby.assignment} disabled={busy} onChange={(e) => run({ action: "settings", assignment: e.target.value as LobbySettings["assignment"] })}>
          <option value="pick">Players pick</option>
          <option value="random">Random draw</option>
          <option value="creator">I&apos;ll assign</option>
        </select>
        <span className="mt-1 block text-xs text-text-3">{ASSIGNMENT_HINTS[lobby.assignment]}</span>
      </label>

      {settled && players.length ? (
        lobby.assignment === "random" ? (
          <Button className="w-full" disabled={busy} onClick={() => run({ action: "deal" })}>
            {unseated === players.length ? "Deal the powers" : "Deal again"}
          </Button>
        ) : unseated ? (
          <Button className="w-full" disabled={busy} onClick={() => run({ action: "deal" })}>
            Deal the open powers at random
          </Button>
        ) : null
      ) : null}
      {settled && lobby.assignment === "creator" && unseated ? <p className="text-xs text-text-3">Or tap Change next to each player to give them a power.</p> : null}

      <div className="space-y-1 border-t border-line pt-4">
        <Button variant="primary" className="w-full" disabled={busy || !!lobby.startBlocker} onClick={() => run({ action: "start" })}>
          Start game
        </Button>
        {lobby.startBlocker ? <p className="text-center text-sm text-text-2">{lobby.startBlocker}</p> : null}
      </div>
    </Card>
  )
}

function MemberSheet({ view, member, busy, run, done }: { view: LobbyView; member: LobbyMember; busy: boolean; run: (c: LobbyAction) => Promise<void>; done: () => void }) {
  const { lobby } = view
  const act = async (c: LobbyAction) => {
    await run(c)
    done()
  }
  return (
    <div className="space-y-4">
      {member.plays ? (
        <div>
          <p className="mb-1 text-sm font-medium">Power</p>
          {lobby.seats ? (
            <ChoiceList aria-label="Power">
              {lobby.seats.map((powers, i) => {
                const h = lobby.members.find((m) => m.seat === i && m.id !== member.id)
                return (
                  <Choice key={i} selected={member.seat === i} onClick={() => !busy && act({ action: "assign", participantId: member.id, seat: i })} hint={h ? `${h.name} · swap` : undefined}>
                    {seatLabel(powers)}
                  </Choice>
                )
              })}
              {member.seat !== null ? (
                <Choice onClick={() => !busy && act({ action: "assign", participantId: member.id, seat: null })}>
                  <span className="text-text-2">No power</span>
                </Choice>
              ) : null}
            </ChoiceList>
          ) : (
            <p className="text-sm text-text-2">Powers can be given out once the number of players is settled.</p>
          )}
        </div>
      ) : null}

      <div className="space-y-2">
        <p className="text-sm font-medium">Game master</p>
        <div className="grid gap-2">
          {!(member.isGameMaster && member.plays) ? (
            <Button disabled={busy} onClick={() => act({ action: "gameMaster", participantId: member.id, plays: true })}>
              Game master, and playing
            </Button>
          ) : null}
          {!(member.isGameMaster && !member.plays) ? (
            <Button disabled={busy} onClick={() => act({ action: "gameMaster", participantId: member.id, plays: false })}>
              Game master, not playing
            </Button>
          ) : null}
        </div>
        {member.isGameMaster ? <Pill tone="accent">{member.plays ? "Game master" : "Game master, not playing"}</Pill> : null}
      </div>

      <Button variant="ghost" className="w-full text-danger" disabled={busy} onClick={() => act({ action: "remove", participantId: member.id })}>
        Remove {member.name} from the game
      </Button>
    </div>
  )
}
