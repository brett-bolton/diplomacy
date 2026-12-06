// Backend tests (test plan A5 + A6) against an in-process Postgres (PGlite).

import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Db } from "./db"
import {
  GameError,
  createGame,
  cancelTimer,
  extendTimer,
  getHistory,
  getView,
  issueJoinToken,
  issueManageToken,
  joinGame,
  joinWithLink,
  listGames,
  recordDraw,
  redeemManageToken,
  setPhysicalBoard,
  setPrivate,
  saveDraft,
  setTimer,
  submitOrders,
  tickChecklist,
  updateLobby,
  viewGame,
  type Credentials,
  type LobbyAction,
  type LobbyView,
} from "./games"
import * as schema from "./schema"
import { setNowForTests } from "./tokens"
import { explainMovement } from "@/engine/adjudicate/explain"
import { newGame } from "@/engine/phase"
import type { Power } from "@/engine/types"

let db: Db

beforeEach(async () => {
  const client = new PGlite()
  const d = drizzle(client, { schema })
  await migrate(d, { migrationsFolder: "./drizzle" })
  db = d as unknown as Db
  setNowForTests(new Date("2026-11-07T20:00:00Z"))
})

afterEach(() => setNowForTests(undefined))

let clock = new Date("2026-11-07T20:00:00Z").getTime()
function tick(ms: number) {
  clock += ms
  setNowForTests(new Date(clock))
}
beforeEach(() => {
  clock = new Date("2026-11-07T20:00:00Z").getTime()
})

const SEVEN = ["Austria", "England", "France", "Germany", "Italy", "Russia", "Turkey"]

/** 7-player game; seat i = POWERS[i] (AUS, ENG, FRA, GER, ITA, RUS, TUR). Optional standalone GM. */
async function sevenPlayerGame(opts: { standaloneGm?: boolean; timeLimitMinutes?: number } = {}) {
  const parts = SEVEN.map((name, seat) => ({ name, seat, isGameMaster: !opts.standaloneGm && seat === 0 }))
  if (opts.standaloneGm) parts.push({ name: "GM", seat: null as unknown as number, isGameMaster: true })
  const { code, creatorToken } = await createGame(db, { name: "Test", playerCount: 7, participants: parts, timeLimitMinutes: opts.timeLimitMinutes })
  const creator: Credentials = { creatorToken }
  const view = await getView(db, code, creator)
  const phones: Record<string, Credentials> = {}
  for (const p of view.participants) {
    const token = await issueJoinToken(db, code, creator, p.id, false)
    const { deviceToken } = await joinGame(db, code, token)
    phones[p.name] = { deviceToken }
  }
  return { code, creator, phones }
}

async function expectError(p: Promise<unknown>, status: number, match?: RegExp) {
  const err = await p.then(
    () => null,
    (e) => e,
  )
  expect(err, "expected an error").toBeInstanceOf(GameError)
  expect((err as GameError).status).toBe(status)
  if (match) expect((err as GameError).message).toMatch(match)
}

describe("creating and joining", () => {
  it("requires every seat filled exactly once and exactly one game master", async () => {
    await expectError(createGame(db, { name: "x", playerCount: 2, participants: [{ name: "A", seat: 0, isGameMaster: true }] }), 400, /seat/)
    await expectError(
      createGame(db, { name: "x", playerCount: 2, participants: [{ name: "A", seat: 0, isGameMaster: false }, { name: "B", seat: 1, isGameMaster: false }] }),
      400,
      /game master/,
    )
  })

  it("join tokens work once; reset signs the old phone out", async () => {
    const { code, creator } = await sevenPlayerGame()
    const view = await getView(db, code, creator)
    const france = view.participants.find((p) => p.name === "France")!
    const t1 = await issueJoinToken(db, code, creator, france.id, false)
    const { deviceToken: oldPhone } = await joinGame(db, code, t1)
    await expectError(joinGame(db, code, t1), 404)
    expect((await getView(db, code, { deviceToken: oldPhone })).me.powers).toEqual(["FRA"])

    const t2 = await issueJoinToken(db, code, creator, france.id, true)
    expect((await getView(db, code, { deviceToken: oldPhone })).me.participantId).toBeNull()
    const { deviceToken: newPhone } = await joinGame(db, code, t2)
    expect((await getView(db, code, { deviceToken: newPhone })).me.powers).toEqual(["FRA"])
  })

  it("only the creator and the game master can issue join links or record a draw", async () => {
    const { code, phones } = await sevenPlayerGame()
    const view = await getView(db, code, phones.France)
    await expectError(issueJoinToken(db, code, phones.France, view.participants[0].id, false), 403)
    await expectError(recordDraw(db, code, phones.France), 403)
    expect(view.me.manager).toBe(false)

    // Austria is the game master: their phone runs the setup too, with no creator cookie.
    expect((await getView(db, code, phones.Austria)).me).toMatchObject({ creator: false, manager: true })
    const england = view.participants.find((p) => p.name === "England")!
    const token = await issueJoinToken(db, code, phones.Austria, england.id, true)
    expect((await getView(db, code, phones.England)).me.participantId).toBeNull()
    await joinGame(db, code, token)
    await recordDraw(db, code, phones.Austria)
    expect((await getView(db, code, {})).game.result).toEqual({ kind: "draw" })
  })

  it("stores tokens hashed, never in plain text", async () => {
    const { code, phones } = await sevenPlayerGame()
    const rows = await db.select().from(schema.participants)
    const all = JSON.stringify(rows)
    expect(all).not.toContain(phones.France.deviceToken!)
    const [game] = await db.select().from(schema.games).where(eq(schema.games.code, code))
    expect(game.creatorTokenHash).toHaveLength(64)
  })
})

describe("names first: the creator's own seat", () => {
  const parts = SEVEN.map((name, seat) => ({ name, seat, isGameMaster: seat === 0 }))

  it("links the creator's phone to the player they chose", async () => {
    const { code, creatorToken, deviceToken } = await createGame(db, { name: "x", playerCount: 7, participants: parts, creator: { participant: 2 } })
    expect(deviceToken).toBeTruthy()
    const v = await getView(db, code, { creatorToken, deviceToken })
    expect(v.me.creator).toBe(true)
    expect(v.me.powers).toEqual(["FRA"])
    expect(v.participants.find((p) => p.name === "France")!.joined).toBe(true)
    expect(v.participants.filter((p) => p.joined)).toHaveLength(1)
  })

  it("can link the creator as a game master who doesn't play", async () => {
    const withGm = [...SEVEN.map((name, seat) => ({ name, seat, isGameMaster: false })), { name: "Gamemaster", seat: null, isGameMaster: true }]
    const { code, deviceToken } = await createGame(db, { name: "x", playerCount: 7, participants: withGm, creator: { participant: 7 } })
    const v = await getView(db, code, { deviceToken })
    expect(v.me.isGameMaster).toBe(true)
    expect(v.me.powers).toEqual([])
  })

  it("leaves the creator as an observer by default, and rejects a seat that doesn't exist", async () => {
    const { deviceToken } = await createGame(db, { name: "x", playerCount: 7, participants: parts })
    expect(deviceToken).toBeUndefined()
    await expectError(createGame(db, { name: "x", playerCount: 7, participants: parts, creator: { participant: 9 } }), 400)
  })

  it("marks players whose one-time link is out but unused", async () => {
    const { code, creatorToken } = await createGame(db, { name: "x", playerCount: 7, participants: parts })
    const creator = { creatorToken }
    const france = (await getView(db, code, creator)).participants.find((p) => p.name === "France")!
    await issueJoinToken(db, code, creator, france.id, false)
    expect((await getView(db, code, creator)).participants.find((p) => p.name === "France")!.invited).toBe(true)
  })
})

describe("join first (lobby)", () => {
  const ORIGIN = "https://dip.test"

  async function lobby(opts: { playerCount?: number | null; assignment?: "pick" | "random" | "creator"; creator?: { name: string; role: "player" | "gm" } } = {}) {
    const { code, creatorToken, deviceToken } = await createGame(db, {
      name: "Lobby",
      mode: "lobby",
      playerCount: opts.playerCount ?? null,
      assignment: opts.assignment ?? "pick",
      creator: opts.creator,
    })
    const creator: Credentials = { creatorToken, deviceToken }
    const v = (await viewGame(db, code, creator, ORIGIN)) as LobbyView
    const token = v.lobby.inviteUrl!.split("#")[1]
    return { code, creator, token }
  }

  async function join(code: string, token: string, name: string): Promise<Credentials> {
    const r = await joinWithLink(db, code, token, {}, name)
    if (!r.joined || !r.deviceToken) throw new Error("expected to join")
    return { deviceToken: r.deviceToken }
  }

  const view = async (code: string, creds: Credentials) => (await viewGame(db, code, creds, ORIGIN)) as LobbyView
  const act = (code: string, creds: Credentials, change: LobbyAction) => updateLobby(db, code, creds, change)

  it("creates an empty game with an invite link only the creator sees", async () => {
    const { code, creator, token } = await lobby()
    const v = await view(code, creator)
    expect(v.kind).toBe("lobby")
    expect(v.lobby.members).toEqual([])
    expect(v.lobby.inviteUrl).toBe(`${ORIGIN}/j/${code}#${token}`)
    expect(v.lobby.startBlocker).toMatch(/at least 2 players/)
    expect((await view(code, {})).lobby.inviteUrl).toBeNull()
    await expectError(getView(db, code, creator), 409, /hasn't started/)
  })

  it("asks for a name, then adds the phone; opening the link again returns the same player", async () => {
    const { code, token } = await lobby()
    expect(await joinWithLink(db, code, token)).toEqual({ joined: false, gameName: "Lobby" })
    const anna = await join(code, token, "Anna")
    expect(await joinWithLink(db, code, token, anna, "Someone else")).toEqual({ joined: true, deviceToken: null, name: "Anna" })
    const v = await view(code, anna)
    expect(v.me.name).toBe("Anna")
    expect(v.lobby.members.map((m) => m.name)).toEqual(["Anna"])
    await expectError(joinWithLink(db, code, token, {}, "anna"), 409, /already has that name/)
    await expectError(joinWithLink(db, code, token, {}, " "), 400)
    await expectError(joinWithLink(db, code, "not-the-token", {}, "Ben"), 404)
  })

  it("adds the creator as player and game master, as a game master who doesn't play, or not at all", async () => {
    const asPlayer = await lobby({ creator: { name: "Cara", role: "player" } })
    let v = await view(asPlayer.code, asPlayer.creator)
    expect(v.me).toMatchObject({ creator: true, name: "Cara", plays: true, isGameMaster: true })
    const asGm = await lobby({ creator: { name: "Cara", role: "gm" } })
    v = await view(asGm.code, asGm.creator)
    expect(v.me).toMatchObject({ plays: false, isGameMaster: true })
    const observer = await lobby()
    v = await view(observer.code, observer.creator)
    expect(v.me).toMatchObject({ creator: true, participantId: null })
  })

  it("fixed count: fills up, lets players pick open powers, then starts", async () => {
    const { code, creator, token } = await lobby({ playerCount: 3, creator: { name: "Cara", role: "player" } })
    const ben = await join(code, token, "Ben")
    const dee = await join(code, token, "Dee")
    await expectError(joinWithLink(db, code, token, {}, "Eve"), 409, /full/)
    expect((await view(code, ben)).lobby.open).toBe(false)

    // 3 players: seats are ENG+GER+AUS, RUS+ITA, FRA+TUR.
    await act(code, ben, { action: "claim", seat: 1 })
    await expectError(act(code, dee, { action: "claim", seat: 1 }), 409, /already has/)
    await act(code, dee, { action: "claim", seat: 2 })
    expect((await view(code, creator)).lobby.startBlocker).toBe("Give everyone a power.")
    await act(code, creator, { action: "claim", seat: 0 })
    expect((await view(code, creator)).lobby.startBlocker).toBeNull()

    await expectError(act(code, ben, { action: "start" }), 403)
    await act(code, creator, { action: "start" })
    expect((await getView(db, code, ben)).me.powers).toEqual(["RUS", "ITA"])
    const started = await getView(db, code, creator)
    expect(started.game.status).toBe("active")
    expect(started.game.playerCount).toBe(3)
    expect(started.me.powers).toEqual(["ENG", "GER", "AUS"])
    expect(started.me.isGameMaster).toBe(true)
    expect(started.phase.label).toBe("Spring 1901 · Orders")

    // The invite link stops working, and the lobby can't be changed.
    const [row] = await db.select().from(schema.games).where(eq(schema.games.code, code))
    expect(row.inviteToken).toBeNull()
    expect(row.lobby).toBeNull()
    await expectError(joinWithLink(db, code, token, {}, "Late"), 404)
    await expectError(act(code, creator, { action: "deal" }), 409, /already started/)
  })

  it("decide when we start: closing joining sets the count; reopening clears the powers", async () => {
    const { code, creator, token } = await lobby()
    const phones = [await join(code, token, "A"), await join(code, token, "B"), await join(code, token, "C"), await join(code, token, "D")]
    await expectError(act(code, phones[0], { action: "claim", seat: 0 }), 409, /closes joining/)
    await expectError(act(code, phones[0], { action: "closeJoining" }), 403)
    await act(code, creator, { action: "closeJoining" })
    let v = await view(code, creator)
    expect(v.lobby.playerCount).toBe(4)
    expect(v.lobby.seats).toHaveLength(4)
    expect(v.lobby.open).toBe(false)
    await expectError(joinWithLink(db, code, token, {}, "E"), 409, /closed joining/)

    await act(code, phones[0], { action: "claim", seat: 1 })
    expect((await view(code, phones[0])).lobby.members.find((m) => m.name === "A")!.powers).toEqual(["AUS", "FRA"])
    await act(code, creator, { action: "reopenJoining" })
    v = await view(code, creator)
    expect(v.lobby.playerCount).toBeNull()
    expect(v.lobby.members.every((m) => m.seat === null)).toBe(true)
    await join(code, token, "E")
    await act(code, creator, { action: "closeJoining" })
    expect((await view(code, creator)).lobby.playerCount).toBe(5)
  })

  it("random draw deals everyone; other methods only deal the open powers", async () => {
    const random = await lobby({ playerCount: 7, assignment: "random" })
    const phones = []
    for (const n of SEVEN) phones.push(await join(random.code, random.token, n))
    await expectError(act(random.code, phones[0], { action: "claim", seat: 0 }), 403, /hands out/)
    await act(random.code, random.creator, { action: "deal" })
    let seats = (await view(random.code, random.creator)).lobby.members.map((m) => m.seat)
    expect([...seats].sort()).toEqual([0, 1, 2, 3, 4, 5, 6])

    const pick = await lobby({ playerCount: 2 })
    const a = await join(pick.code, pick.token, "A")
    await join(pick.code, pick.token, "B")
    await act(pick.code, a, { action: "claim", seat: 1 })
    await act(pick.code, pick.creator, { action: "deal" })
    const members = (await view(pick.code, pick.creator)).lobby.members
    expect(members.find((m) => m.name === "A")!.seat).toBe(1)
    expect(members.find((m) => m.name === "B")!.seat).toBe(0)
    seats = members.map((m) => m.seat)
    expect(seats).toHaveLength(2)
  })

  it("lets the creator assign (swapping a taken power), choose the game master, and remove people", async () => {
    const { code, creator, token } = await lobby({ playerCount: 2, assignment: "creator" })
    const a = await join(code, token, "A")
    const b = await join(code, token, "B")
    const c = await join(code, token, "C").catch(() => null)
    expect(c).toBeNull() // full at 2
    const ids = Object.fromEntries((await view(code, creator)).lobby.members.map((m) => [m.name, m.id]))
    await expectError(act(code, a, { action: "assign", participantId: ids.A, seat: 0 }), 403)
    await act(code, creator, { action: "assign", participantId: ids.A, seat: 0 })
    await act(code, creator, { action: "assign", participantId: ids.B, seat: 0 })
    let members = (await view(code, creator)).lobby.members
    expect(members.find((m) => m.name === "B")!.seat).toBe(0)
    expect(members.find((m) => m.name === "A")!.seat).toBeNull()
    await act(code, creator, { action: "assign", participantId: ids.A, seat: 1 })
    expect((await view(code, creator)).lobby.startBlocker).toBe("Choose a game master.")

    await act(code, creator, { action: "gameMaster", participantId: ids.A, plays: true })
    expect((await view(code, creator)).lobby.startBlocker).toBeNull()
    await act(code, creator, { action: "remove", participantId: ids.B })
    members = (await view(code, b)).lobby.members
    expect(members.map((m) => m.name)).toEqual(["A"])
    expect((await view(code, b)).me.participantId).toBeNull()
    void a
  })

  it("a game master who doesn't play gives up their power and isn't counted", async () => {
    const { code, creator, token } = await lobby({ playerCount: 2, assignment: "creator", creator: { name: "Gm", role: "player" } })
    const a = await join(code, token, "A")
    const ids = Object.fromEntries((await view(code, creator)).lobby.members.map((m) => [m.name, m.id]))
    await act(code, creator, { action: "assign", participantId: ids.Gm, seat: 0 })
    await act(code, creator, { action: "gameMaster", participantId: ids.Gm, plays: false })
    const v = await view(code, creator)
    expect(v.lobby.members.find((m) => m.name === "Gm")!.seat).toBeNull()
    expect(v.lobby.open).toBe(true)
    await expectError(act(code, creator, { action: "assign", participantId: ids.Gm, seat: 0 }), 409, /doesn't play/)
    const b = await join(code, token, "B")
    await act(code, creator, { action: "assign", participantId: ids.A, seat: 0 })
    await act(code, creator, { action: "assign", participantId: (await view(code, b)).me.participantId!, seat: 1 })
    await act(code, creator, { action: "start" })
    const started = await getView(db, code, creator)
    expect(started.me.isGameMaster).toBe(true)
    expect(started.me.powers).toEqual([])
    void a
  })

  it("refuses orders, timers and draws before the game starts", async () => {
    const { code, creator } = await lobby({ playerCount: 2, creator: { name: "Gm", role: "player" } })
    await expectError(saveDraft(db, code, creator, "ENG", []), 409, /hasn't started/)
    await expectError(submitOrders(db, code, creator, "x"), 409, /hasn't started/)
    await expectError(setTimer(db, code, creator, 10), 409, /hasn't started/)
    await expectError(recordDraw(db, code, creator), 409, /hasn't started/)
  })

  it("changing the number of players clears the powers", async () => {
    const { code, creator, token } = await lobby({ playerCount: 3 })
    const a = await join(code, token, "A")
    await act(code, a, { action: "claim", seat: 0 })
    await act(code, creator, { action: "settings", playerCount: 4 })
    let v = await view(code, creator)
    expect(v.lobby.playerCount).toBe(4)
    expect(v.lobby.members[0].seat).toBeNull()
    await act(code, creator, { action: "settings", assignment: "random" })
    v = await view(code, creator)
    expect(v.lobby.assignment).toBe("random")
    await act(code, creator, { action: "settings", playerCount: null })
    expect((await view(code, creator)).lobby.countMode).toBe("joined")
  })
})

describe("orders and privacy", () => {
  it("never shows another power's orders before adjudication", async () => {
    const { code, phones, creator } = await sevenPlayerGame({ standaloneGm: true })
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "pic" } }])
    await submitOrders(db, code, phones.France, "r1")
    for (const who of [phones.England, phones.GM, creator, {}]) {
      const raw = JSON.stringify(await getView(db, code, who))
      expect(raw).not.toContain('"pic"')
    }
    const english = await getView(db, code, phones.England)
    expect(english.powers.find((p) => p.power === "FRA")?.submitted).toBe(true)
    expect(english.myOrders.every((o) => o.power === "ENG")).toBe(true)
    // History shows nothing for the open phase.
    const hist = await getHistory(db, code, phones.England)
    expect(hist.at(-1)?.orders).toEqual([])
    expect(JSON.stringify(hist)).not.toContain('"pic"')
  })

  it("rejects orders for other powers, from non-players, and invalid orders", async () => {
    const { code, phones, creator } = await sevenPlayerGame({ standaloneGm: true })
    await expectError(saveDraft(db, code, phones.England, "FRA", []), 403)
    await expectError(saveDraft(db, code, phones.GM, "FRA", []), 403)
    await expectError(saveDraft(db, code, creator, "FRA", []), 403)
    await expectError(saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "mar" } }]), 400)
    await expectError(saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "lon", to: { province: "nth" } }]), 400)
    await expectError(
      saveDraft(db, code, phones.France, "FRA", [
        { kind: "hold", unit: "par" },
        { kind: "move", unit: "par", to: { province: "bur" } },
      ]),
      400,
    )
  })

  it("locks orders on submit; retrying the submit is harmless", async () => {
    const { code, phones } = await sevenPlayerGame()
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }])
    await submitOrders(db, code, phones.France, "r1")
    await expectError(saveDraft(db, code, phones.France, "FRA", []), 409, /locked/)
    await expect(submitOrders(db, code, phones.France, "r1")).resolves.toEqual({ adjudicated: false })
  })

  it("adjudicates exactly once when the last power submits, then opens Fall", async () => {
    const { code, phones } = await sevenPlayerGame()
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }])
    const names = SEVEN
    const results = await Promise.all(names.map((n, i) => submitOrders(db, code, phones[n], `r${i}`)))
    expect(results.filter((r) => r.adjudicated)).toHaveLength(1)
    const view = await getView(db, code, phones.France)
    expect(view.phase.label).toBe("Fall 1901 · Orders")
    expect(view.state.units.some((u) => u.power === "FRA" && u.location.province === "bur")).toBe(true)
    const hist = await getHistory(db, code, phones.England)
    const spring = hist.find((h) => h.label === "Spring 1901 · Orders")!
    expect(spring.trigger).toBe("all_submitted")
    expect(spring.orders.find((o) => o.power === "FRA")?.orders).toEqual([{ kind: "move", unit: "par", to: { province: "bur" } }])
    expect(spring.record?.explanations?.par.verdict).toBe("Succeeds")
    // History writes each explanation again from the saved result, so the result has to come back from the database whole.
    expect(Object.fromEntries(explainMovement(spring.record!.movement!))).toEqual(spring.record!.explanations)
  })

  it("lets one confirmation lock all of a player's powers (3-player game)", async () => {
    const { code, creatorToken } = await createGame(db, {
      name: "3p",
      playerCount: 3,
      participants: [
        { name: "A", seat: 0, isGameMaster: true },
        { name: "B", seat: 1, isGameMaster: false },
        { name: "C", seat: 2, isGameMaster: false },
      ],
    })
    const creator = { creatorToken }
    const v = await getView(db, code, creator)
    const phone = async (name: string) => {
      const t = await issueJoinToken(db, code, creator, v.participants.find((p) => p.name === name)!.id, false)
      return { deviceToken: (await joinGame(db, code, t)).deviceToken }
    }
    const a = await phone("A")
    expect((await getView(db, code, a)).me.powers).toEqual(["ENG", "GER", "AUS"])
    await submitOrders(db, code, a, "x")
    const after = await getView(db, code, a)
    expect(after.powers.filter((p) => p.submitted).map((p) => p.power).sort()).toEqual(["AUS", "ENG", "GER"])
  })
})

describe("turn timer", () => {
  it("only the game master sets and extends it", async () => {
    const { code, phones } = await sevenPlayerGame({ standaloneGm: true })
    await expectError(setTimer(db, code, phones.France, 10), 403)
    await setTimer(db, code, phones.GM, 10)
    await expectError(setTimer(db, code, phones.GM, 10), 409, /already running/)
    await expectError(extendTimer(db, code, phones.France), 403)
    await extendTimer(db, code, phones.GM)
    const v = await getView(db, code, phones.France)
    expect(new Date(v.phase.deadlineAt!).getTime() - new Date(v.serverNow).getTime()).toBe(15 * 60_000)
    expect(v.phase.timerExtensions).toBe(1)
  })

  it("a player-GM can run the timer too", async () => {
    const { code, phones } = await sevenPlayerGame()
    await setTimer(db, code, phones.Austria, 5)
    expect((await getView(db, code, phones.France)).phase.deadlineAt).not.toBeNull()
  })

  it("closes ordering at expiry, ignores drafts, and adjudicates once on the next read", async () => {
    const { code, phones } = await sevenPlayerGame({ standaloneGm: true })
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }]) // never submitted
    await saveDraft(db, code, phones.Germany, "GER", [{ kind: "move", unit: "mun", to: { province: "ruh" } }])
    await submitOrders(db, code, phones.Germany, "g")
    await setTimer(db, code, phones.GM, 5)
    tick(5 * 60_000)
    await expectError(extendTimer(db, code, phones.GM), 409)
    await expectError(saveDraft(db, code, phones.France, "FRA", []), 409)
    const views = await Promise.all([getView(db, code, phones.France), getView(db, code, phones.England), getView(db, code, phones.GM)])
    expect(views.every((v) => v.phase.label === "Fall 1901 · Orders")).toBe(true)
    const hist = await getHistory(db, code, phones.France)
    expect(hist.filter((h) => h.label === "Spring 1901 · Orders")).toHaveLength(1)
    const spring = hist[0]
    expect(spring.trigger).toBe("timer_expired")
    const units = views[0].state.units
    expect(units.some((u) => u.power === "FRA" && u.location.province === "par")).toBe(true) // draft ignored
    expect(units.some((u) => u.power === "GER" && u.location.province === "ruh")).toBe(true) // submitted counted
    // The new phase has no timer and France orders normally.
    expect(views[0].phase.deadlineAt).toBeNull()
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }])
    await expect(submitOrders(db, code, phones.France, "f2")).resolves.toEqual({ adjudicated: false })
  })

  it("a submit just before the deadline counts", async () => {
    const { code, phones } = await sevenPlayerGame({ standaloneGm: true })
    await setTimer(db, code, phones.GM, 1)
    tick(59_000)
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }])
    await submitOrders(db, code, phones.France, "f")
    tick(2_000)
    const v = await getView(db, code, phones.France)
    expect(v.state.units.some((u) => u.power === "FRA" && u.location.province === "bur")).toBe(true)
  })
})

describe("stopping the timer", () => {
  it("lets the game master stop it and start a shorter one", async () => {
    const { code, phones } = await sevenPlayerGame({ standaloneGm: true })
    await expectError(cancelTimer(db, code, phones.GM), 409, /no running timer/)
    await setTimer(db, code, phones.GM, 30)
    await extendTimer(db, code, phones.GM)
    await expectError(cancelTimer(db, code, phones.France), 403)
    await cancelTimer(db, code, phones.GM)
    let v = await getView(db, code, phones.France)
    expect(v.phase.deadlineAt).toBeNull()
    expect(v.phase.timerExtensions).toBe(0)

    // Nothing was adjudicated, and long after the old deadline the phase is still open.
    tick(60 * 60_000)
    expect((await getView(db, code, phones.France)).phase.label).toBe("Spring 1901 · Orders")
    await setTimer(db, code, phones.GM, 5)
    v = await getView(db, code, phones.France)
    expect(new Date(v.phase.deadlineAt!).getTime() - new Date(v.serverNow).getTime()).toBe(5 * 60_000)
  })

  it("can't stop a timer that has already run out", async () => {
    const { code, phones } = await sevenPlayerGame({ standaloneGm: true })
    await setTimer(db, code, phones.GM, 1)
    tick(61_000)
    await expectError(cancelTimer(db, code, phones.GM), 409, /already run out/)
    expect((await getView(db, code, phones.France)).phase.label).toBe("Fall 1901 · Orders")
  })
})

describe("managing from another device", () => {
  it("a manage link gives the device that opens it creator control, once", async () => {
    const { code, creator, phones } = await sevenPlayerGame()
    expect((await getView(db, code, creator)).game.manageLinkOut).toBe(false)
    const token = await issueManageToken(db, code, creator)
    expect((await getView(db, code, creator)).game.manageLinkOut).toBe(true)
    // Only people who run the setup are told a link is out.
    expect((await getView(db, code, phones.France)).game.manageLinkOut).toBe(false)

    const { creatorToken } = await redeemManageToken(db, code, token)
    const laptop: Credentials = { creatorToken }
    expect((await getView(db, code, laptop)).me).toMatchObject({ creator: true, manager: true })
    expect((await getView(db, code, creator)).game.manageLinkOut).toBe(false)
    await expectError(redeemManageToken(db, code, token), 404, /already been used/)

    // Both devices now run the game.
    const france = (await getView(db, code, laptop)).participants.find((p) => p.name === "France")!
    await issueJoinToken(db, code, laptop, france.id, false)
    await issueJoinToken(db, code, creator, france.id, false)
  })

  it("is the way back in when the creator's cookie is gone: the game master makes the link", async () => {
    const { code, phones } = await sevenPlayerGame()
    await expectError(issueManageToken(db, code, phones.France), 403)
    await expectError(issueManageToken(db, code, {}), 403)
    const token = await issueManageToken(db, code, phones.Austria)
    const { creatorToken } = await redeemManageToken(db, code, token)
    expect((await getView(db, code, { creatorToken })).me.creator).toBe(true)
  })

  it("a new link replaces one that hasn't been opened, and nothing is stored in plain text", async () => {
    const { code, creator } = await sevenPlayerGame()
    const first = await issueManageToken(db, code, creator)
    const second = await issueManageToken(db, code, creator)
    await expectError(redeemManageToken(db, code, first), 404)
    await expectError(redeemManageToken(db, code, ""), 404)
    const [before] = await db.select().from(schema.games).where(eq(schema.games.code, code))
    expect(JSON.stringify(before)).not.toContain(second)
    const { creatorToken } = await redeemManageToken(db, code, second)
    const [after] = await db.select().from(schema.games).where(eq(schema.games.code, code))
    expect(JSON.stringify(after)).not.toContain(creatorToken)
    expect(after.creatorLinkHash).toBeNull()
    expect(after.creatorTokenHashes).toHaveLength(1)
  })

  it("keeps the five newest extra devices; the device that created the game never drops off", async () => {
    const { code, creator } = await sevenPlayerGame()
    const devices: Credentials[] = []
    for (let i = 0; i < 6; i++) devices.push({ creatorToken: (await redeemManageToken(db, code, await issueManageToken(db, code, creator))).creatorToken })
    expect((await getView(db, code, devices[0])).me.creator).toBe(false)
    for (const d of devices.slice(1)) expect((await getView(db, code, d)).me.creator).toBe(true)
    expect((await getView(db, code, creator)).me.creator).toBe(true)
  })
})

describe("physical moves checklist", () => {
  it("is shared between phones and can be marked done", async () => {
    const { code, phones } = await sevenPlayerGame()
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }])
    for (const [i, n] of SEVEN.entries()) await submitOrders(db, code, phones[n], `r${i}`)
    const v = await getView(db, code, phones.England)
    expect(v.checklist?.steps.map((s) => s.text)).toEqual(["Move A Par → Bur"])
    await tickChecklist(db, code, phones.England, v.checklist!.phaseId, { index: 0, done: true })
    expect((await getView(db, code, phones.Italy)).checklist?.ticks).toEqual([0])
    await tickChecklist(db, code, phones.Italy, v.checklist!.phaseId, { synced: true })
    expect((await getView(db, code, phones.France)).checklist).toBeNull()
  })

  it("keeps the moves when an automatic retreat phase follows them", async () => {
    // England takes Helgoland Bight; the German fleet there has nowhere to retreat,
    // so the retreat phase resolves itself and Fall opens straight away.
    const { code, phones } = await hemmedInFleet()
    await saveDraft(db, code, phones.England, "ENG", [
      { kind: "move", unit: "nth", to: { province: "hel" } },
      { kind: "support-move", unit: "den", from: "nth", to: "hel" },
    ])
    for (const n of ["England", "Germany", "France"]) await submitOrders(db, code, phones[n], n)
    const fall = await getView(db, code, phones.England)
    expect(fall.phase.label).toBe("Fall 1901 · Orders")
    expect(fall.checklist?.steps.map((s) => s.text)).toEqual([
      "Dislodged: set Germany's F Hel beside Hel until retreats",
      "Move F Nth → Hel",
      "Remove Germany's F Hel (disbanded)",
    ])
    await tickChecklist(db, code, phones.Germany, fall.checklist!.phaseId, { synced: true })
    expect((await getView(db, code, phones.France)).checklist).toBeNull()
  })
})

describe("board features on/off", () => {
  async function playHemmedIn(opts: { physicalBoard?: boolean } = {}) {
    const game = await hemmedInFleet(opts)
    const { code, phones } = game
    await saveDraft(db, code, phones.England, "ENG", [
      { kind: "move", unit: "nth", to: { province: "hel" } },
      { kind: "support-move", unit: "den", from: "nth", to: "hel" },
    ])
    for (const n of ["England", "Germany", "France"]) await submitOrders(db, code, phones[n], n)
    return game
  }

  it("are on by default, with no summary", async () => {
    const { code, phones } = await playHemmedIn()
    const v = await getView(db, code, phones.France)
    expect(v.game.physicalBoard).toBe(true)
    expect(v.checklist).not.toBeNull()
    expect(v.lastTurn).toBeNull()
  })

  it("off: shows what changed instead of the checklist, and refuses checklist ticks", async () => {
    const { code, phones } = await playHemmedIn({ physicalBoard: false })
    const v = await getView(db, code, phones.France)
    expect(v.game.physicalBoard).toBe(false)
    expect(v.checklist).toBeNull()
    expect(v.lastTurn?.label).toBe("Spring 1901 · Orders")
    expect(v.lastTurn?.summary.items.map((i) => i.text)).toEqual(["F Nth → Hel", "F Hel dislodged by F Nth", "F Hel disbanded (nowhere to retreat)"])
    const phaseId = (await getHistory(db, code, phones.France)).find((h) => h.record)!.id
    await expectError(tickChecklist(db, code, phones.France, phaseId, { index: 0, done: true }), 409, /Board features are off/)
  })

  it("has no summary before the first turn is played", async () => {
    const { code, phones } = await hemmedInFleet({ physicalBoard: false })
    expect((await getView(db, code, phones.France)).lastTurn).toBeNull()
  })

  it("can be switched by the creator or game master, not by other players", async () => {
    const { code, creator, phones } = await playHemmedIn()
    // Austria (seat 0) is the game master.
    await expectError(setPhysicalBoard(db, code, phones.France, false), 403)
    await expectError(setPhysicalBoard(db, code, {}, false), 403)
    await setPhysicalBoard(db, code, phones.Austria, false)
    let v = await getView(db, code, phones.France)
    expect(v.game.physicalBoard).toBe(false)
    expect(v.checklist).toBeNull()
    expect(v.lastTurn?.summary.items).toHaveLength(3)
    // Back on: the unfinished checklist for the latest turn returns.
    await setPhysicalBoard(db, code, creator, true)
    v = await getView(db, code, phones.France)
    expect(v.checklist?.steps).toHaveLength(3)
    expect(v.lastTurn).toBeNull()
  })
})

/**
 * 7-player game from a custom Spring 1901 position: a German fleet in Helgoland
 * Bight with every neighbour but the North Sea occupied, and an English fleet
 * in the North Sea ready to attack it with support from Denmark.
 */
async function hemmedInFleet(opts: { physicalBoard?: boolean } = {}) {
  const parts = SEVEN.map((name, seat) => ({ name, seat, isGameMaster: seat === 0 }))
  const { code, creatorToken } = await createGame(db, {
    name: "Hemmed in",
    playerCount: 7,
    participants: parts,
    ...opts,
    custom: {
      year: 1901,
      season: "spring",
      units: [
        { power: "ENG", type: "F", location: { province: "nth" } },
        { power: "ENG", type: "F", location: { province: "den" } },
        { power: "GER", type: "F", location: { province: "hel" } },
        { power: "GER", type: "A", location: { province: "kie" } },
        { power: "FRA", type: "A", location: { province: "hol" } },
      ],
      owners: { lon: "ENG", den: "ENG", kie: "GER", ber: "GER", hol: "FRA" },
    },
  })
  const creator: Credentials = { creatorToken }
  const view = await getView(db, code, creator)
  const phones: Record<string, Credentials> = {}
  for (const p of view.participants) {
    const token = await issueJoinToken(db, code, creator, p.id, false)
    phones[p.name] = { deviceToken: (await joinGame(db, code, token)).deviceToken }
  }
  return { code, creator, phones }
}

describe("draws", () => {
  it("lets the creator record a draw and ends the game", async () => {
    const { code, creator, phones } = await sevenPlayerGame()
    await recordDraw(db, code, creator)
    const v = await getView(db, code, phones.France)
    expect(v.game.status).toBe("finished")
    expect(v.game.result).toEqual({ kind: "draw" })
    await expectError(saveDraft(db, code, phones.France, "FRA", []), 409)
  })
})


describe("game time limit", () => {
  const MIN = 60_000
  const sevenSeats = SEVEN.map((name, seat) => ({ name, seat, isGameMaster: seat === 0 }))
  const move = (unit: string, to: string) => ({ kind: "move" as const, unit, to: { province: to } })

  it("is off unless asked for, and takes whole minutes from 1 to 1440", async () => {
    const { code, creator } = await sevenPlayerGame()
    expect((await getView(db, code, creator)).game).toMatchObject({ timeLimitMinutes: null, endsAt: null })
    for (const bad of [0, -5, 1441, 90.5, "120", true]) {
      await expectError(createGame(db, { name: "x", playerCount: 7, participants: sevenSeats, timeLimitMinutes: bad as number }), 400, /whole minutes, from 1 to 1440/)
      await expectError(createGame(db, { name: "x", mode: "lobby", timeLimitMinutes: bad as number }), 400, /whole minutes/)
    }
    for (const ok of [1, 1440]) await createGame(db, { name: "x", playerCount: 7, participants: sevenSeats, timeLimitMinutes: ok })
  })

  it("names first: the clock starts when the game is created", async () => {
    const { code, phones } = await sevenPlayerGame({ timeLimitMinutes: 180 })
    tick(20 * MIN)
    const v = await getView(db, code, phones.France)
    expect(v.game.timeLimitMinutes).toBe(180)
    expect(new Date(v.game.endsAt!).getTime() - new Date(v.serverNow).getTime()).toBe(160 * MIN)
  })

  it("join first: the clock starts when the creator starts the game", async () => {
    const { code, creatorToken, deviceToken } = await createGame(db, { name: "Lobby", mode: "lobby", playerCount: 2, timeLimitMinutes: 90, creator: { name: "Ann", role: "player" } })
    const ann: Credentials = { creatorToken, deviceToken }
    const waiting = (await viewGame(db, code, ann, "https://dip.test")) as LobbyView
    expect(waiting.game.timeLimitMinutes).toBe(90)
    const invite = waiting.lobby.inviteUrl!.split("#")[1]
    const joined = await joinWithLink(db, code, invite, {}, "Bob")
    if (!joined.joined) throw new Error("expected to join")

    // An hour in the lobby doesn't count.
    tick(60 * MIN)
    await updateLobby(db, code, ann, { action: "deal" })
    await updateLobby(db, code, ann, { action: "start" })
    const v = await getView(db, code, ann)
    expect(new Date(v.game.endsAt!).getTime() - new Date(v.serverNow).getTime()).toBe(90 * MIN)
    tick(89 * MIN)
    expect((await getView(db, code, ann)).game.status).toBe("active")
    tick(MIN)
    const over = await getView(db, code, ann)
    expect(over.game.status).toBe("finished")
    // England + France + Russia hold 10 centers to 9: the 2-player game counts per player.
    expect(over.game.result).toEqual({ kind: "timeLimit", scope: "player", centers: 10, year: 1914, winners: [{ seat: 0, powers: ["ENG", "FRA", "RUS"] }] })
  })

  it("doesn't touch the game or its phase timer before it runs out", async () => {
    const { code, phones } = await sevenPlayerGame({ standaloneGm: true, timeLimitMinutes: 60 })
    await setTimer(db, code, phones.GM, 5)
    await cancelTimer(db, code, phones.GM)
    await setTimer(db, code, phones.GM, 10)
    await extendTimer(db, code, phones.GM)
    tick(15 * MIN)
    // The phase timer ran out as usual; stopping and extending it never moved the game's clock.
    const v = await getView(db, code, phones.France)
    expect(v.phase.label).toBe("Fall 1901 · Orders")
    expect(v.game.status).toBe("active")
    expect(new Date(v.game.endsAt!).getTime() - new Date(v.serverNow).getTime()).toBe(45 * MIN)
    expect((await getHistory(db, code, phones.France))[0].trigger).toBe("timer_expired")
  })

  it("closes the open phase with the orders locked in, then ends the game on that position", async () => {
    const { code, phones, creator } = await sevenPlayerGame({ timeLimitMinutes: 120 })
    // Spring: France heads for Spain and Belgium; everyone locks in.
    await saveDraft(db, code, phones.France, "FRA", [move("mar", "spa"), move("par", "pic")])
    for (const name of SEVEN) await submitOrders(db, code, phones[name], `s-${name}`)
    expect((await getView(db, code, creator)).phase.label).toBe("Fall 1901 · Orders")
    // Fall: France locks in Picardy to Belgium. Germany only drafts a move, and time runs out.
    await saveDraft(db, code, phones.France, "FRA", [move("pic", "bel")])
    await submitOrders(db, code, phones.France, "f-fra")
    await saveDraft(db, code, phones.Germany, "GER", [move("mun", "bur")])
    tick(120 * MIN)

    const v = await getView(db, code, phones.England)
    expect(v.game.status).toBe("finished")
    // The Fall was adjudicated, so its captures count: France has 5 centers to Russia's 4.
    expect(v.game.result).toEqual({ kind: "timeLimit", scope: "power", centers: 5, year: 1901, winners: [{ seat: 2, powers: ["FRA"] }] })
    // Everyone is looking at the final position: the Winter that was never played.
    expect(v.phase.label).toBe("Winter 1901 · Builds")
    expect(v.powers.find((p) => p.power === "FRA")!.supplyCenters).toBe(5)
    expect(v.state.units.some((u) => u.power === "FRA" && u.location.province === "bel")).toBe(true)
    expect(v.state.units.some((u) => u.power === "GER" && u.location.province === "mun")).toBe(true) // draft ignored

    const hist = await getHistory(db, code, phones.England)
    expect(hist.map((h) => [h.label, h.trigger])).toEqual([
      ["Spring 1901 · Orders", "all_submitted"],
      ["Fall 1901 · Orders", "time_limit"],
      ["Winter 1901 · Builds", null],
    ])
    expect(hist[2].record).toBeNull()

    // Nothing more can be ordered, timed or drawn.
    await expectError(saveDraft(db, code, phones.France, "FRA", []), 409, /game is over/)
    await expectError(submitOrders(db, code, phones.Germany, "late"), 409, /game is over/)
    await expectError(setTimer(db, code, phones.Austria, 5), 409)
    await expectError(recordDraw(db, code, creator), 409, /already over/)
    expect((await listGames(db))[0]).toMatchObject({ code, status: "finished", result: { kind: "timeLimit", centers: 5 } })
  })

  it("is a shared win when the top count is tied", async () => {
    const { code, phones } = await sevenPlayerGame({ timeLimitMinutes: 30 })
    // France takes Spain in 1901 and ties Russia on 4.
    await saveDraft(db, code, phones.France, "FRA", [move("mar", "spa")])
    for (const name of SEVEN) await submitOrders(db, code, phones[name], `s-${name}`)
    tick(30 * MIN)
    expect((await getView(db, code, phones.France)).game.result).toEqual({
      kind: "timeLimit",
      scope: "power",
      centers: 4,
      year: 1901,
      winners: [
        { seat: 2, powers: ["FRA"] },
        { seat: 5, powers: ["RUS"] },
      ],
    })
  })

  it("a Spring that closes on the limit changes no supply centers", async () => {
    const { code, phones } = await sevenPlayerGame({ timeLimitMinutes: 30 })
    await saveDraft(db, code, phones.France, "FRA", [move("mar", "spa")])
    await submitOrders(db, code, phones.France, "f")
    tick(30 * MIN)
    const v = await getView(db, code, phones.France)
    // France is in Spain, but it changes hands only after Fall: Russia's 4 wins.
    expect(v.state.units.some((u) => u.power === "FRA" && u.location.province === "spa")).toBe(true)
    expect(v.phase.label).toBe("Fall 1901 · Orders")
    expect(v.game.result).toEqual({ kind: "timeLimit", scope: "power", centers: 4, year: 1901, winners: [{ seat: 5, powers: ["RUS"] }] })
  })

  it("tells the player whose order arrives too late that the game is over", async () => {
    const { code, phones } = await sevenPlayerGame({ standaloneGm: true, timeLimitMinutes: 10 })
    tick(9 * MIN + 59_000)
    await saveDraft(db, code, phones.France, "FRA", [move("par", "bur")])
    await submitOrders(db, code, phones.France, "f")
    tick(1_000)
    // Each of these is the first request after the limit, so it is the one that ends the game.
    await expectError(saveDraft(db, code, phones.England, "ENG", []), 409, /time limit ran out/)
    const v = await getView(db, code, phones.France)
    expect(v.game.status).toBe("finished")
    expect(v.state.units.some((u) => u.power === "FRA" && u.location.province === "bur")).toBe(true) // locked in just in time

    for (const late of [
      (code: string, phones: Record<string, Credentials>) => submitOrders(db, code, phones.England, "late"),
      (code: string, phones: Record<string, Credentials>) => setTimer(db, code, phones.GM, 5),
      (code: string, phones: Record<string, Credentials>) => extendTimer(db, code, phones.GM),
      (code: string, phones: Record<string, Credentials>) => cancelTimer(db, code, phones.GM),
    ]) {
      const g = await sevenPlayerGame({ standaloneGm: true, timeLimitMinutes: 10 })
      tick(10 * MIN)
      await expectError(late(g.code, g.phones), 409, /time limit ran out/)
      expect((await getView(db, g.code, {})).game.result).toMatchObject({ kind: "timeLimit" })
    }
  })

  it("says the game is over, not to order again, to a phone still on the phase the limit closed", async () => {
    const { code, phones } = await sevenPlayerGame({ timeLimitMinutes: 10 })
    const stale = (await getView(db, code, phones.France)).phase.id
    tick(10 * MIN)
    // Someone else's phone ends the game. France's phone has not refreshed, and still names Spring 1901.
    expect((await getView(db, code, phones.England)).game.status).toBe("finished")
    await expectError(saveDraft(db, code, phones.France, "FRA", [move("par", "bur")], stale), 409, /^The game is over\.$/)
    await expectError(submitOrders(db, code, phones.France, "late", stale), 409, /^The game is over\.$/)
  })

  it("a Fall that dislodges a unit is finished too: nobody retreats, and the centers it won count", async () => {
    // Fall 1901, everyone on their home centers. France can walk into Belgium; Germany can take Warsaw from Russia.
    const army = (power: Power, province: string) => ({ power, type: "A" as const, location: { province } })
    const { code, creatorToken } = await createGame(db, {
      name: "Dislodged",
      playerCount: 7,
      participants: sevenSeats,
      timeLimitMinutes: 60,
      custom: { year: 1901, season: "fall", units: [army("FRA", "pic"), army("GER", "pru"), army("GER", "sil"), army("RUS", "war")], owners: newGame(7).owners },
    })
    const creator = { creatorToken }
    const start = await getView(db, code, creator)
    const phone = async (name: string) => {
      const token = await issueJoinToken(db, code, creator, start.participants.find((p) => p.name === name)!.id, false)
      return { deviceToken: (await joinGame(db, code, token)).deviceToken }
    }
    const [france, germany, russia] = [await phone("France"), await phone("Germany"), await phone("Russia")]
    await saveDraft(db, code, france, "FRA", [move("pic", "bel")])
    await submitOrders(db, code, france, "f")
    await saveDraft(db, code, germany, "GER", [move("pru", "war"), { kind: "support-move", unit: "sil", from: "pru", to: "war" }])
    await submitOrders(db, code, germany, "g")
    tick(60 * MIN)

    const v = await getView(db, code, russia)
    expect(v.game.status).toBe("finished")
    // Belgium is France's and Warsaw is Germany's: 4 each, and Russia is down to 3.
    expect(v.game.result).toEqual({
      kind: "timeLimit",
      scope: "power",
      centers: 4,
      year: 1901,
      winners: [
        { seat: 2, powers: ["FRA"] },
        { seat: 3, powers: ["GER"] },
      ],
    })
    // The final position agrees with the count: nothing is left dislodged, and the centers have changed hands.
    expect(v.phase.label).toBe("Winter 1901 · Builds")
    expect(v.state.dislodged).toEqual([])
    expect(v.state.units.some((u) => u.power === "RUS")).toBe(false)
    expect(v.state.owners).toMatchObject({ bel: "FRA", war: "GER" })
    expect(Object.fromEntries(v.powers.map((p) => [p.power, p.supplyCenters]))).toMatchObject({ FRA: 4, GER: 4, RUS: 3 })

    // History says so too: the retreats nobody had time for are on record, as part of the last turn.
    const hist = await getHistory(db, code, russia)
    expect(hist.map((h) => [h.label, h.trigger])).toEqual([
      ["Fall 1901 · Orders", "time_limit"],
      ["Fall 1901 · Retreats", "auto"],
      ["Winter 1901 · Builds", null],
    ])
    expect(hist[1].record).toMatchObject({
      outOfTime: true,
      retreats: [{ unit: { power: "RUS", location: { province: "war" } }, result: { kind: "disbanded", reason: "no-order" } }],
    })
    expect(hist[1].record!.captured).toEqual(expect.arrayContaining([expect.objectContaining({ province: "bel", to: "FRA" }), expect.objectContaining({ province: "war", from: "RUS", to: "GER" })]))
    // So does the board checklist for the last turn.
    expect(v.checklist!.steps.map((x) => x.text)).toEqual(
      expect.arrayContaining(["Remove Russia's A War (disbanded)", "Place a German marker on War", "Place a French marker on Bel"]),
    )
    await expectError(submitOrders(db, code, russia, "late"), 409, /game is over/)
  })

  it("the games list ends a game that ran out of time, though nobody has opened it, and gives the last year played", async () => {
    const { code, phones } = await sevenPlayerGame({ timeLimitMinutes: 45 })
    const untimed = await sevenPlayerGame()
    for (const name of SEVEN) await submitOrders(db, code, phones[name], `s-${name}`)
    tick(44 * MIN)
    expect((await listGames(db)).find((g) => g.code === code)).toMatchObject({ status: "active", phase: "Fall 1901 · Orders", year: 1901 })
    tick(MIN)
    // Nobody ordered anything in Fall 1901, so the phase never played is Spring 1902. The game is still listed under 1901.
    const listed = await listGames(db)
    expect(listed.find((g) => g.code === code)).toMatchObject({ status: "finished", year: 1901, result: { kind: "timeLimit", year: 1901, centers: 4 } })
    expect((await getView(db, code, {})).phase.label).toBe("Spring 1902 · Orders")
    expect(listed.find((g) => g.code === untimed.code)).toMatchObject({ status: "active", year: 1901 })
    // A private game is not listed, so the list leaves it for whoever opens it.
    const hidden = await createGame(db, { name: "Hidden", playerCount: 7, participants: sevenSeats, private: true, timeLimitMinutes: 5 })
    tick(5 * MIN)
    expect((await listGames(db)).some((g) => g.code === hidden.code)).toBe(false)
    expect((await getView(db, hidden.code, {})).game.status).toBe("finished")
  })

  it("a draw can't be recorded once time has run out, even if nobody has looked since", async () => {
    const { code, creator } = await sevenPlayerGame({ timeLimitMinutes: 10 })
    tick(9 * MIN)
    const early = await sevenPlayerGame({ timeLimitMinutes: 10 })
    await recordDraw(db, early.code, early.creator)
    expect((await getView(db, early.code, {})).game.result).toEqual({ kind: "draw" })
    tick(60 * MIN)
    // The drawn game stays a draw: its limit means nothing once it is over.
    expect((await getView(db, early.code, {})).game.result).toEqual({ kind: "draw" })
    await expectError(recordDraw(db, code, creator), 409, /already over/)
    expect((await getView(db, code, {})).game.result).toMatchObject({ kind: "timeLimit" })
  })

  it("when the phase timer and the game both ran out, takes them in the order they happened", async () => {
    // The timer first (at 5 minutes), then the game (at 20) during the phase that followed.
    const a = await sevenPlayerGame({ standaloneGm: true, timeLimitMinutes: 20 })
    await setTimer(db, a.code, a.phones.GM, 5)
    tick(25 * MIN)
    expect((await getView(db, a.code, {})).game.status).toBe("finished")
    expect((await getHistory(db, a.code, {})).map((h) => [h.label, h.trigger])).toEqual([
      ["Spring 1901 · Orders", "timer_expired"],
      ["Fall 1901 · Orders", "time_limit"],
      ["Spring 1902 · Orders", null],
    ])

    // The game first (at 20 minutes): the phase closes once, with the game. Its timer (at 30) never fires.
    const b = await sevenPlayerGame({ standaloneGm: true, timeLimitMinutes: 20 })
    await setTimer(db, b.code, b.phones.GM, 30)
    tick(45 * MIN)
    expect((await getView(db, b.code, {})).game.status).toBe("finished")
    expect((await getHistory(db, b.code, {})).map((h) => [h.label, h.trigger])).toEqual([
      ["Spring 1901 · Orders", "time_limit"],
      ["Fall 1901 · Orders", null],
    ])
  })

  it("ends the game once, however many phones ask at the same moment", async () => {
    const { code, phones } = await sevenPlayerGame({ timeLimitMinutes: 10 })
    tick(10 * MIN)
    const views = await Promise.all(SEVEN.map((name) => getView(db, code, phones[name])))
    expect(new Set(views.map((v) => v.phase.id)).size).toBe(1)
    expect(views.every((v) => v.game.status === "finished")).toBe(true)
    expect(await getHistory(db, code, {})).toHaveLength(2)
  })

  it("a win in the last phase is still a win", async () => {
    // Fall, France on 17 centers with an army next to Belgium.
    const seventeen = ["par", "bre", "mar", "spa", "por", "lon", "edi", "lvp", "mun", "kie", "ber", "den", "hol", "tun", "rom", "nap", "ven"]
    const { code, creatorToken } = await createGame(db, {
      name: "Close",
      playerCount: 7,
      participants: sevenSeats,
      timeLimitMinutes: 60,
      custom: {
        year: 1905,
        season: "fall",
        units: [
          { power: "FRA", type: "A", location: { province: "pic" } },
          { power: "RUS", type: "A", location: { province: "mos" } },
        ],
        owners: { ...Object.fromEntries(seventeen.map((sc) => [sc, "FRA" as const])), mos: "RUS" },
      },
    })
    const creator = { creatorToken }
    const v = await getView(db, code, creator)
    const token = await issueJoinToken(db, code, creator, v.participants.find((p) => p.name === "France")!.id, false)
    const france = { deviceToken: (await joinGame(db, code, token)).deviceToken }
    await saveDraft(db, code, france, "FRA", [move("pic", "bel")])
    await submitOrders(db, code, france, "f")
    tick(60 * MIN)
    const over = await getView(db, code, creator)
    expect(over.game.status).toBe("finished")
    expect(over.game.result).toEqual({ kind: "victory", seat: 2, powers: ["FRA"] })
  })
})

describe("listing games", () => {
  it("lists started games for anyone, in progress first and newest first, without lobbies", async () => {
    const first = await sevenPlayerGame()
    const over = await sevenPlayerGame()
    await recordDraw(db, over.code, over.creator)
    await createGame(db, { name: "Waiting", mode: "lobby", playerCount: null, assignment: "pick" })
    const latest = await sevenPlayerGame()

    const list = await listGames(db)
    expect(list.map((g) => g.code)).toEqual([latest.code, first.code, over.code])
    expect(list[0]).toEqual({ code: latest.code, name: "Test", status: "active", playerCount: 7, phase: "Spring 1901 · Orders", year: 1901, result: null })
    expect(list[2]).toMatchObject({ status: "finished", result: { kind: "draw" }, year: 1901 })
  })

  it("leaves private games out, though anyone with the code can still watch", async () => {
    const listed = await sevenPlayerGame()
    const { code } = await createGame(db, {
      name: "Secret",
      playerCount: 7,
      private: true,
      participants: SEVEN.map((name, seat) => ({ name, seat, isGameMaster: seat === 0 })),
    })
    expect((await listGames(db)).map((g) => g.code)).toEqual([listed.code])
    expect((await getView(db, code, {})).game.name).toBe("Secret")
  })

  it("lets the creator or game master unlist a game later, and list it again", async () => {
    const { code, creator, phones } = await sevenPlayerGame()
    expect((await getView(db, code, {})).game.isPrivate).toBe(false)
    await expectError(setPrivate(db, code, phones.France, true), 403)
    await expectError(setPrivate(db, code, creator, "yes" as unknown as boolean), 400)
    await setPrivate(db, code, creator, true)
    expect(await listGames(db)).toEqual([])
    expect((await getView(db, code, {})).game).toMatchObject({ name: "Test", isPrivate: true })
    await setPrivate(db, code, phones.Austria, false)
    expect((await listGames(db)).map((g) => g.code)).toEqual([code])
  })

  it("limits each section on its own, so finished games still show", async () => {
    await sevenPlayerGame()
    await sevenPlayerGame()
    const over = await sevenPlayerGame()
    await recordDraw(db, over.code, over.creator)
    expect((await listGames(db, 1)).map((g) => g.status)).toEqual(["active", "finished"])
  })
})

describe("Winter builds (reinforcement round)", () => {
  /**
   * 7-player game from a custom Fall 1901 position: only Russia has units.
   * Its St Petersburg fleet is out in the Gulf of Bothnia and its army takes
   * Rumania this Fall, so Russia gets one build with Moscow (inland) and
   * St Petersburg (two coasts) empty.
   */
  async function russiaWithOneBuild() {
    const parts = SEVEN.map((name, seat) => ({ name, seat, isGameMaster: seat === 0 }))
    const { code, creatorToken } = await createGame(db, {
      name: "Builds",
      playerCount: 7,
      participants: parts,
      custom: {
        year: 1901,
        season: "fall",
        units: [
          { power: "RUS", type: "A", location: { province: "war" } },
          { power: "RUS", type: "F", location: { province: "sev" } },
          { power: "RUS", type: "F", location: { province: "bot" } },
          { power: "RUS", type: "A", location: { province: "rum" } },
        ],
        owners: { mos: "RUS", stp: "RUS", war: "RUS", sev: "RUS" },
      },
    })
    const creator = { creatorToken }
    const v = await getView(db, code, creator)
    const t = await issueJoinToken(db, code, creator, v.participants.find((p) => p.name === "Russia")!.id, false)
    const russia = { deviceToken: (await joinGame(db, code, t)).deviceToken }
    await submitOrders(db, code, russia, "fall") // all hold; Russia keeps Rumania
    const winter = await getView(db, code, russia)
    return { code, russia, winter, creator }
  }

  it("gives Russia one build after taking Rumania", async () => {
    const { winter } = await russiaWithOneBuild()
    expect(winter.phase.label).toBe("Winter 1901 · Builds")
    const rus = winter.powers.find((p) => p.power === "RUS")!
    expect(rus.supplyCenters).toBe(5)
    expect(rus.adjustment).toBe(1)
    expect(rus.required).toBe(true)
  })

  it("rejects impossible builds", async () => {
    const { code, russia } = await russiaWithOneBuild()
    const bad = [
      { kind: "build", unitType: "F", at: { province: "mos" } }, // fleet inland
      { kind: "build", unitType: "F", at: { province: "stp" } }, // coast not chosen
      { kind: "build", unitType: "A", at: { province: "war" } }, // occupied
      { kind: "build", unitType: "A", at: { province: "rum" } }, // not a home center
    ] as const
    for (const o of bad) await expectError(saveDraft(db, code, russia, "RUS", [o]), 400)
    await expectError(
      saveDraft(db, code, russia, "RUS", [
        { kind: "build", unitType: "A", at: { province: "mos" } },
        { kind: "build", unitType: "F", at: { province: "stp", coast: "nc" } },
      ]),
      400,
      /at most 1/,
    )
  })

  it("builds a fleet on the chosen coast of St Petersburg", async () => {
    const { code, russia } = await russiaWithOneBuild()
    await saveDraft(db, code, russia, "RUS", [{ kind: "build", unitType: "F", at: { province: "stp", coast: "nc" } }])
    // Changing your mind before locking in: switch to the south coast.
    await saveDraft(db, code, russia, "RUS", [{ kind: "build", unitType: "F", at: { province: "stp", coast: "sc" } }])
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(spring.phase.label).toBe("Spring 1902 · Orders")
    expect(spring.state.units).toContainEqual({ power: "RUS", type: "F", location: { province: "stp", coast: "sc" } })
    expect(spring.state.units.filter((u) => u.power === "RUS")).toHaveLength(5)
    expect(spring.checklist?.steps.map((s) => s.text)).toEqual(["Place a new Russian fleet in StP/sc"])
    const hist = await getHistory(db, code, russia)
    const winter = hist.find((h) => h.label === "Winter 1901 · Builds")!
    expect(winter.record?.adjustments?.built).toEqual([{ power: "RUS", type: "F", location: { province: "stp", coast: "sc" } }])
  })

  it("builds an army in an inland home center", async () => {
    const { code, russia } = await russiaWithOneBuild()
    await saveDraft(db, code, russia, "RUS", [{ kind: "build", unitType: "A", at: { province: "mos" } }])
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(spring.state.units).toContainEqual({ power: "RUS", type: "A", location: { province: "mos" } })
  })

  it("waives the build when none is chosen", async () => {
    const { code, russia } = await russiaWithOneBuild()
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(spring.phase.label).toBe("Spring 1902 · Orders")
    expect(spring.state.units.filter((u) => u.power === "RUS")).toHaveLength(4)
  })

  it("ignores a build that wasn't locked in when the timer runs out", async () => {
    const { code, russia, creator } = await russiaWithOneBuild()
    // Austria's player is the game master in this game.
    const v = await getView(db, code, creator)
    const t = await issueJoinToken(db, code, creator, v.participants.find((p) => p.isGameMaster)!.id, false)
    const gm = { deviceToken: (await joinGame(db, code, t)).deviceToken }
    await saveDraft(db, code, russia, "RUS", [{ kind: "build", unitType: "F", at: { province: "stp", coast: "sc" } }])
    await setTimer(db, code, gm, 5)
    tick(5 * 60_000)
    await expectError(saveDraft(db, code, russia, "RUS", []), 409, /Time's up/)
    const spring = await getView(db, code, russia)
    expect(spring.phase.label).toBe("Spring 1902 · Orders")
    expect(spring.state.units.filter((u) => u.power === "RUS")).toHaveLength(4)
  })
})

describe("Winter disbands (reinforcement round)", () => {
  /**
   * 7-player game from a custom Fall 1901 position. Russia owns its four home
   * centers but has five units (six for two disbands), none on another supply
   * center, so after an all-hold Fall it must disband. Turkey has one army in
   * Constantinople and one center, so it has nothing to do in Winter.
   * Under the default civil-disorder rule (farthest from home first, fleets
   * before armies, then alphabetical) Russia's order is F Bot, A Lvn, A Pru, A Ukr.
   */
  async function russiaWithDisbands(count: 1 | 2) {
    const parts = SEVEN.map((name, seat) => ({ name, seat, isGameMaster: seat === 0 }))
    const { code, creatorToken } = await createGame(db, {
      name: "Disbands",
      playerCount: 7,
      participants: parts,
      custom: {
        year: 1901,
        season: "fall",
        units: [
          { power: "RUS", type: "A", location: { province: "war" } },
          { power: "RUS", type: "F", location: { province: "sev" } },
          { power: "RUS", type: "F", location: { province: "bot" } },
          { power: "RUS", type: "A", location: { province: "ukr" } },
          { power: "RUS", type: "A", location: { province: "lvn" } },
          ...(count === 2 ? [{ power: "RUS" as const, type: "A" as const, location: { province: "pru" } }] : []),
          { power: "TUR", type: "A", location: { province: "con" } },
        ],
        owners: { mos: "RUS", stp: "RUS", war: "RUS", sev: "RUS", con: "TUR" },
      },
    })
    const creator = { creatorToken }
    const v = await getView(db, code, creator)
    const join = async (name: string) => {
      const t = await issueJoinToken(db, code, creator, v.participants.find((p) => p.name === name)!.id, false)
      return { deviceToken: (await joinGame(db, code, t)).deviceToken }
    }
    const russia = await join("Russia")
    const turkey = await join("Turkey")
    await submitOrders(db, code, turkey, "fall") // all hold; nothing changes hands
    await submitOrders(db, code, russia, "fall")
    const winter = await getView(db, code, russia)
    return { code, russia, turkey, winter, creator }
  }

  const russianUnits = (view: Awaited<ReturnType<typeof getView>>) =>
    view.state.units
      .filter((u) => u.power === "RUS")
      .map((u) => `${u.type} ${u.location.province}`)
      .sort()

  it("makes Russia disband when it has more units than supply centers", async () => {
    const one = await russiaWithDisbands(1)
    expect(one.winter.phase.label).toBe("Winter 1901 · Builds")
    const rus = one.winter.powers.find((p) => p.power === "RUS")!
    expect(rus.supplyCenters).toBe(4)
    expect(rus.adjustment).toBe(-1)
    expect(rus.required).toBe(true)
    // Nobody else has anything to do this Winter.
    expect(one.winter.powers.filter((p) => p.required).map((p) => p.power)).toEqual(["RUS"])

    const two = await russiaWithDisbands(2)
    expect(two.winter.powers.find((p) => p.power === "RUS")!.adjustment).toBe(-2)
  })

  it("removes exactly the unit the player picks", async () => {
    const { code, russia } = await russiaWithDisbands(1)
    await saveDraft(db, code, russia, "RUS", [{ kind: "remove", unit: "lvn" }])
    // Changing your mind before locking in: disband Ukraine instead.
    await saveDraft(db, code, russia, "RUS", [{ kind: "remove", unit: "ukr" }])
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(spring.phase.label).toBe("Spring 1902 · Orders")
    expect(russianUnits(spring)).toEqual(["A lvn", "A war", "F bot", "F sev"])
    expect(spring.checklist?.steps.map((s) => s.text)).toEqual(["Remove Russia's A Ukr"])
    const hist = await getHistory(db, code, russia)
    const winter = hist.find((h) => h.label === "Winter 1901 · Builds")!
    expect(winter.record?.adjustments?.removed).toEqual([{ power: "RUS", type: "A", location: { province: "ukr" } }])
    expect(winter.record?.adjustments?.civilDisorder).toEqual([])
  })

  it("removes both units when two disbands are due", async () => {
    const { code, russia } = await russiaWithDisbands(2)
    await saveDraft(db, code, russia, "RUS", [
      { kind: "remove", unit: "war" },
      { kind: "remove", unit: "sev" },
    ])
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(russianUnits(spring)).toEqual(["A lvn", "A pru", "A ukr", "F bot"])
    expect(spring.checklist?.steps.map((s) => s.text)).toEqual(["Remove Russia's A War", "Remove Russia's F Sev"])
  })

  it("rejects disbanding a unit that isn't yours, twice, or too many", async () => {
    const { code, russia, turkey } = await russiaWithDisbands(1)
    await expectError(saveDraft(db, code, russia, "RUS", [{ kind: "remove", unit: "con" }]), 400, /isn't yours/) // Turkey's army
    await expectError(saveDraft(db, code, russia, "RUS", [{ kind: "remove", unit: "mos" }]), 400, /isn't yours/) // empty home center
    await expectError(saveDraft(db, code, russia, "RUS", [{ kind: "build", unitType: "A", at: { province: "mos" } }]), 400, /disbands, not builds/)
    // Russia can't give Turkey's orders, Turkey has nothing to disband, and Turkey can't disband for Russia.
    await expectError(saveDraft(db, code, russia, "TUR", [{ kind: "remove", unit: "con" }]), 403)
    await expectError(saveDraft(db, code, turkey, "TUR", [{ kind: "remove", unit: "con" }]), 400, /No builds or disbands/)
    await expectError(saveDraft(db, code, turkey, "RUS", [{ kind: "remove", unit: "ukr" }]), 403)
    await expectError(
      saveDraft(db, code, russia, "RUS", [
        { kind: "remove", unit: "ukr" },
        { kind: "remove", unit: "lvn" },
      ]),
      400,
      /exactly 1/,
    )

    const two = await russiaWithDisbands(2)
    await expectError(
      saveDraft(db, two.code, two.russia, "RUS", [
        { kind: "remove", unit: "ukr" },
        { kind: "remove", unit: "ukr" },
      ]),
      400,
      /already being disbanded/,
    )
    await expectError(
      saveDraft(db, two.code, two.russia, "RUS", [
        { kind: "remove", unit: "ukr" },
        { kind: "remove", unit: "lvn" },
        { kind: "remove", unit: "pru" },
      ]),
      400,
      /exactly 2/,
    )

    // None of the rejected drafts stuck: locking in leaves it to the civil-disorder rule.
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(russianUnits(spring)).toEqual(["A lvn", "A ukr", "A war", "F sev"])
    expect(spring.state.units).toContainEqual({ power: "TUR", type: "A", location: { province: "con" } })
  })

  it("removes the rest by the civil-disorder rule when too few are chosen", async () => {
    const { code, russia } = await russiaWithDisbands(2)
    await saveDraft(db, code, russia, "RUS", [{ kind: "remove", unit: "ukr" }])
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(russianUnits(spring)).toEqual(["A lvn", "A pru", "A war", "F sev"])
    expect(spring.checklist?.steps.map((s) => s.text)).toEqual([
      "Remove Russia's A Ukr",
      "Remove Russia's F Bot (removed by the civil-disorder rule)",
    ])
    const hist = await getHistory(db, code, russia)
    const winter = hist.find((h) => h.label === "Winter 1901 · Builds")!
    expect(winter.record?.adjustments?.civilDisorder).toEqual([{ power: "RUS", type: "F", location: { province: "bot" } }])
  })

  it("removes every unit by the civil-disorder rule when none are chosen", async () => {
    const { code, russia } = await russiaWithDisbands(1)
    await submitOrders(db, code, russia, "winter")
    const spring = await getView(db, code, russia)
    expect(russianUnits(spring)).toEqual(["A lvn", "A ukr", "A war", "F sev"])
    expect(spring.checklist?.steps.map((s) => s.text)).toEqual(["Remove Russia's F Bot (removed by the civil-disorder rule)"])
  })

  it("ignores disbands that weren't locked in when the timer runs out", async () => {
    const { code, russia, creator } = await russiaWithDisbands(1)
    const v = await getView(db, code, creator)
    const t = await issueJoinToken(db, code, creator, v.participants.find((p) => p.isGameMaster)!.id, false)
    const gm = { deviceToken: (await joinGame(db, code, t)).deviceToken }
    await saveDraft(db, code, russia, "RUS", [{ kind: "remove", unit: "war" }])
    await setTimer(db, code, gm, 5)
    tick(5 * 60_000)
    await expectError(saveDraft(db, code, russia, "RUS", []), 409, /Time's up/)
    const spring = await getView(db, code, russia)
    expect(spring.phase.label).toBe("Spring 1902 · Orders")
    // The civil-disorder rule chose instead: the Warsaw army survives.
    expect(russianUnits(spring)).toEqual(["A lvn", "A ukr", "A war", "F sev"])
  })
})

describe("orders belong to one phase", () => {
  /** Everyone submits (all holds), so Spring is adjudicated and Fall is open. */
  async function intoFall() {
    const game = await sevenPlayerGame()
    const spring = (await getView(db, game.code, game.phones.France)).phase.id
    for (const [i, n] of SEVEN.entries()) await submitOrders(db, game.code, game.phones[n], `spring-${i}`, spring)
    const fall = await getView(db, game.code, game.phones.France)
    expect(fall.phase.label).toBe("Fall 1901 · Orders")
    return { ...game, spring, fall: fall.phase.id }
  }

  const submitted = async (code: string, who: Credentials, power: string) => (await getView(db, code, who)).powers.find((p) => p.power === power)?.submitted

  it("refuses a submit written for a phase that is already over", async () => {
    const { code, phones, spring } = await intoFall()
    // France's phone still shows Spring (say the timer ran out while they were reviewing) and locks in.
    await expectError(submitOrders(db, code, phones.France, "late", spring), 409, /already been adjudicated/)
    expect(await submitted(code, phones.France, "FRA")).toBe(false)
  })

  it("answers a retry of the submit that adjudicated, without touching the next phase", async () => {
    const { code, phones, spring } = await intoFall()
    // Turkey was last in: its submit adjudicated Spring. The reply was lost, so the phone sends it again.
    expect(await submitOrders(db, code, phones.Turkey, "spring-6", spring)).toEqual({ adjudicated: true })
    expect(await submitted(code, phones.Turkey, "TUR")).toBe(false)
    expect((await getView(db, code, phones.Turkey)).myOrders).toEqual([])
  })

  it("refuses a draft written for a phase that is already over", async () => {
    const { code, phones, spring, fall } = await intoFall()
    const hold = [{ kind: "hold", unit: "par" }]
    await expectError(saveDraft(db, code, phones.France, "FRA", hold, spring), 409, /already been adjudicated/)
    expect((await getView(db, code, phones.France)).myOrders).toEqual([])
    await saveDraft(db, code, phones.France, "FRA", hold, fall)
    expect((await getView(db, code, phones.France)).myOrders).toEqual([{ power: "FRA", status: "draft", orders: hold }])
  })

  it("says time's up, not stale, to the player whose submit finds the timer run out", async () => {
    const { code, phones } = await sevenPlayerGame()
    const spring = (await getView(db, code, phones.France)).phase.id
    await setTimer(db, code, phones.Austria, 1)
    tick(61_000)
    await expectError(submitOrders(db, code, phones.France, "r", spring), 409, /Time's up/)
  })
})

describe("malformed requests", () => {
  const two = [
    { name: "A", seat: 0, isGameMaster: true },
    { name: "B", seat: 1, isGameMaster: false },
  ]
  const bad = (input: unknown) => createGame(db, input as Parameters<typeof createGame>[1])

  it("turns down a game that isn't the right shape, as a 400", async () => {
    await expectError(bad(null), 400)
    await expectError(bad({ name: 123, playerCount: 2, participants: two }), 400, /name/)
    await expectError(bad({ name: "x", playerCount: 2, participants: [null, null] }), 400)
    await expectError(bad({ name: "x", playerCount: 2, participants: "everyone" }), 400)
    await expectError(bad({ name: "x", playerCount: 2, participants: two, physicalBoard: "yes" }), 400, /on or off/)
    await expectError(bad({ name: "x", playerCount: 2, participants: two, private: 1 }), 400, /on or off/)
    await expectError(bad({ name: "x", playerCount: 2, participants: two, creator: "me" }), 400)
    await expectError(bad({ name: "x", playerCount: 2, participants: two, custom: {} }), 400, /starting position/)
    await expectError(bad({ name: "x", playerCount: 2, participants: two, custom: { year: 1914, season: "spring", units: [{}], owners: {} } }), 400, /starting position/)
    await expectError(bad({ name: "x", mode: "lobby", creator: "me" }), 400)
  })

  it("keeps only what a player and an order are made of", async () => {
    const { code, creatorToken } = await bad({
      name: "x",
      playerCount: 2,
      participants: two.map((p) => ({ ...p, deviceTokenHash: "mine", junk: "<b>" })),
    })
    const view = await getView(db, code, { creatorToken })
    expect(view.participants.map((p) => p.joined)).toEqual([false, false])

    const { code: game, phones } = await sevenPlayerGame()
    const order = { kind: "move", unit: "par", to: { province: "bur", junk: 1 }, viaConvoy: "yes", junk: "<img src=x>" }
    await saveDraft(db, game, phones.France, "FRA", [order])
    expect((await getView(db, game, phones.France)).myOrders[0].orders).toEqual([{ kind: "move", unit: "par", to: { province: "bur" } }])
  })

  it("turns down orders that aren't the right shape, as a 400", async () => {
    const { code, phones } = await sevenPlayerGame()
    const draft = (orders: unknown) => saveDraft(db, code, phones.France, "FRA", orders)
    await expectError(draft("x"), 400, /list/)
    await expectError(draft([null]), 400)
    await expectError(draft([{ kind: "move", unit: "par" }]), 400)
    await expectError(draft([{ kind: "move", unit: "par", to: "bur" }]), 400)
    await expectError(draft([{ kind: "move", unit: { province: "par" }, to: { province: "bur" } }]), 400)
    await expectError(draft([{ kind: "move", unit: "par", to: { province: "bur", coast: "west" } }]), 400)
    await expectError(draft([{ kind: "teleport", unit: "par" }]), 400)
    await expectError(draft(Array.from({ length: 41 }, () => ({ kind: "hold", unit: "par" }))), 400, /Too many/)
  })

  it("only ticks steps the checklist has", async () => {
    const { code, phones } = await sevenPlayerGame()
    await saveDraft(db, code, phones.France, "FRA", [{ kind: "move", unit: "par", to: { province: "bur" } }])
    for (const [i, n] of SEVEN.entries()) await submitOrders(db, code, phones[n], `r${i}`)
    const { phaseId } = (await getView(db, code, phones.England)).checklist!
    for (const index of [1, -1, 0.5, NaN, 1e9]) await expectError(tickChecklist(db, code, phones.England, phaseId, { index, done: true }), 400, /No such step/)
    await expectError(tickChecklist(db, code, phones.England, NaN, { index: 0, done: true }), 404)
    expect((await getView(db, code, phones.England)).checklist?.ticks).toEqual([])
  })
})
