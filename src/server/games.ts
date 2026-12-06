// Game service: every rule about who can do what, when. Route handlers stay thin.
//
// Concurrency: every write (and every read that may trigger a lazy timer expiry)
// runs in one transaction that locks the current phase row (SELECT … FOR UPDATE),
// so the last submit or the timer expiry adjudicates exactly once.

import { and, asc, desc, eq, lte } from "drizzle-orm"
import { adjustmentDelta, supplyCenterCounts } from "@/engine/adjudicate/adjust"
import { checklist, type ChecklistStep } from "@/engine/checklist"
import { checkCustomPosition, type CustomPosition } from "@/engine/custom"
import { turnSummary, type TurnSummary } from "@/engine/summary"
import type { AdjustmentOrder, MovementOrder, RetreatOrder } from "@/engine/orders"
import { validateAdjustmentOrders, validateMovementOrder, validateRetreatOrder } from "@/engine/orders/legal"
import {
  TIME_LIMIT_MINUTES,
  closedProvinces,
  customGame,
  isEliminated,
  newGame,
  phaseLabel,
  powersToOrder,
  resolveLastPhase,
  resolvePhase,
  seatPowers,
  unplayedPowers,
  type GameResult,
  type GameState,
  type PhaseRecord,
} from "@/engine/phase"
import { POWERS, type Coast, type Location, type Power, type ProvinceId, type Unit, type UnitType } from "@/engine/types"
import { variant, type Variant } from "@/engine/variants"
import type { Db, Tx } from "./db"
import { games, orderSets, participants, phases, type LobbySettings } from "./schema"
import { hashToken, newGameCode, newId, newToken, now, secureRandom } from "./tokens"

export class GameError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const TIMES_UP = "Time's up: orders are closed."
const GAME_TIMES_UP = "The game's time limit ran out: the game is over."
const GAME_OVER = "The game is over."

const fail = (status: number, message: string): never => {
  throw new GameError(status, message)
}

export type AnyOrder = MovementOrder | RetreatOrder | AdjustmentOrder

export interface Credentials {
  creatorToken?: string
  deviceToken?: string
}

type GameRow = typeof games.$inferSelect
type ParticipantRow = typeof participants.$inferSelect
type PhaseRow = typeof phases.$inferSelect

interface Identity {
  /** This device holds creator control: it created the game, or opened a manage link. */
  creator: boolean
  participant?: ParticipantRow
}

/** May run the game's setup: the creator's devices, and the game master's phone. */
const manages = (me: Identity) => me.creator || !!me.participant?.isGameMaster

const MANAGERS_ONLY = "Only the game creator or game master can do that."
/** How many extra devices can hold creator control (the oldest drops off). */
const MAX_CREATOR_DEVICES = 5

// ---------------------------------------------------------------------------
// Create and join

export interface NewParticipant {
  name: string
  /** Seat index in the variant, or null for a standalone game master. */
  seat: number | null
  isGameMaster: boolean
}

/**
 * Who the creator is, so their phone is linked straight away. Names first: an
 * index into `participants`. Join first: their name, as a player or as a game
 * master who doesn't play. Leave it out to only set the game up (observer).
 */
export type CreatorSeat = { participant: number } | { name: string; role: "player" | "gm" }

export interface CreateGameInput {
  name: string
  /** names (default): every seat named now, each with a one-time link. lobby: people join with one invite link first. */
  mode?: "names" | "lobby"
  /** Names first: 2–7. Lobby: 2–7 fixed up front, or null to decide by how many join. */
  playerCount?: number | null
  /** Names first only. */
  participants?: NewParticipant[]
  /** Names first only: a game already in progress. */
  custom?: CustomPosition
  /** Board features (the "Update the board" checklist). Default: on. */
  physicalBoard?: boolean
  /** Leave the game out of the home page's games list. Default: listed. */
  private?: boolean
  /** Lobby only: how powers are handed out. Default: players pick. */
  assignment?: LobbySettings["assignment"]
  /**
   * A limit on the whole game, in minutes from when it starts (now, or when a
   * lobby's creator starts it). When it runs out the open phase is adjudicated
   * and whoever holds the most supply centers wins. Default: no limit.
   */
  timeLimitMinutes?: number | null
  creator?: CreatorSeat
}

const ASSIGNMENTS: LobbySettings["assignment"][] = ["pick", "random", "creator"]
const NOT_STARTED = "The game hasn't started yet."

function checkName(raw: unknown): string {
  const n = typeof raw === "string" ? raw.trim() : ""
  if (!n || n.length > 40) fail(400, "Each name must be 1–40 characters.")
  return n
}

function checkCount(n: unknown): number {
  if (!Number.isInteger(n) || (n as number) < 2 || (n as number) > 7) fail(400, "Choose 2 to 7 players.")
  return n as number
}

/** Every seat filled exactly once, exactly one game master, and nobody else without a seat. */
function checkSeats(v: Variant, people: { seat: number | null; isGameMaster: boolean }[]) {
  const seats = people.filter((p) => p.seat !== null).map((p) => p.seat!)
  for (let i = 0; i < v.seats.length; i++) {
    if (seats.filter((s) => s === i).length !== 1) fail(400, "Every seat needs exactly one player.")
  }
  if (seats.length !== v.seats.length || seats.some((s) => s < 0 || s >= v.seats.length)) fail(400, "Every seat needs exactly one player.")
  if (people.filter((p) => p.isGameMaster).length !== 1) fail(400, "Choose exactly one game master.")
  if (people.some((p) => p.seat === null && !p.isGameMaster)) fail(400, "Everyone without a seat must be the game master.")
}

async function openFirstPhase(tx: Tx, gameId: string, state: GameState) {
  const [phase] = await tx
    .insert(phases)
    .values({ gameId, seq: 0, year: state.year, season: state.season, phase: state.phase, state })
    .returning({ id: phases.id })
  await tx.update(games).set({ currentPhaseId: phase.id }).where(eq(games.id, gameId))
}

async function freeGameCode(tx: Tx): Promise<string> {
  let code = newGameCode()
  for (let attempt = 0; attempt < 5; attempt++) {
    const clash = await tx.select({ id: games.id }).from(games).where(eq(games.code, code))
    if (!clash.length) break
    code = newGameCode()
  }
  return code
}

/** An optional on/off setting: left out, or a real boolean. */
function checkFlag(raw: unknown, fallback: boolean): boolean {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== "boolean") fail(400, "Choose on or off.")
  return raw as boolean
}

/** The optional time limit for the whole game: left out, or whole minutes within the allowed range. */
function checkTimeLimit(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null
  if (!Number.isInteger(raw) || (raw as number) < TIME_LIMIT_MINUTES.min || (raw as number) > TIME_LIMIT_MINUTES.max) {
    fail(400, `Enter the time limit in whole minutes, from ${TIME_LIMIT_MINUTES.min} to ${TIME_LIMIT_MINUTES.max}.`)
  }
  return raw as number
}

/** When a game that starts now runs out of time (null with no limit). The clock never pauses. */
const endsAtFor = (timeLimitMinutes: number | null) => (timeLimitMinutes === null ? null : new Date(now().getTime() + timeLimitMinutes * 60_000))

const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)

/** The people of a names-first game, in the shape the game stores: nothing else a client sent is kept. */
function parseParticipants(raw: unknown): NewParticipant[] {
  if (raw !== undefined && !Array.isArray(raw)) fail(400, "Players must be a list.")
  const list = (raw ?? []) as unknown[]
  if (list.length > 8) fail(400, "Too many players.")
  return list.map((item): NewParticipant => {
    if (!isRecord(item)) fail(400, "Each player needs a name.")
    const p = item as Record<string, unknown>
    if (p.seat !== null && !Number.isInteger(p.seat)) fail(400, "Every seat needs exactly one player.")
    return { name: checkName(p.name), seat: p.seat as number | null, isGameMaster: p.isGameMaster === true }
  })
}

const BAD_POSITION = "That starting position isn't valid."

/** A custom start in the engine's own types; whether it's a legal position is `checkCustomPosition`'s job. */
function parseCustomPosition(raw: unknown): CustomPosition {
  if (!isRecord(raw) || !Array.isArray(raw.units) || !isRecord(raw.owners)) fail(400, BAD_POSITION)
  const { year, season, units, owners } = raw as { year: unknown; season: unknown; units: unknown[]; owners: Record<string, unknown> }
  if (typeof year !== "number" || (season !== "spring" && season !== "fall")) fail(400, BAD_POSITION)
  if (units.length > 60 || Object.keys(owners).length > 60) fail(400, BAD_POSITION)
  const isText = (x: unknown): x is string => typeof x === "string" && x.length <= 8
  return {
    year: year as number,
    season: season as "spring" | "fall",
    units: units.map((item): Unit => {
      if (!isRecord(item) || !isRecord(item.location)) fail(400, BAD_POSITION)
      const u = item as { power: unknown; type: unknown; location: { province: unknown; coast: unknown } }
      if (!isText(u.power) || (u.type !== "A" && u.type !== "F") || !isText(u.location.province)) fail(400, BAD_POSITION)
      if (u.location.coast !== undefined && !COASTS.includes(u.location.coast as string)) fail(400, BAD_POSITION)
      const location: Location = u.location.coast === undefined ? { province: u.location.province as string } : { province: u.location.province as string, coast: u.location.coast as Coast }
      return { power: u.power as Power, type: u.type as UnitType, location }
    }),
    owners: Object.fromEntries(
      Object.entries(owners).map(([province, power]) => {
        if (!isText(province) || !isText(power)) fail(400, BAD_POSITION)
        return [province, power as Power]
      }),
    ),
  }
}

export async function createGame(db: Db, raw: CreateGameInput): Promise<{ code: string; creatorToken: string; deviceToken?: string }> {
  if (!isRecord(raw)) fail(400, "That request couldn't be read. Reload and try again.")
  const input = raw
  if (input.name !== undefined && input.name !== null && typeof input.name !== "string") fail(400, "The game name must be text.")
  const name = input.name?.trim() || "Diplomacy"
  if (name.length > 60) fail(400, "Keep the game name under 60 characters.")
  if (input.creator !== undefined && input.creator !== null && !isRecord(input.creator)) fail(400, "Choose whether you're playing.")
  const physicalBoard = checkFlag(input.physicalBoard, true)
  const isPrivate = checkFlag(input.private, false)
  const timeLimitMinutes = checkTimeLimit(input.timeLimitMinutes)
  if (input.mode === "lobby") return createLobby(db, input, name, physicalBoard, isPrivate, timeLimitMinutes)
  if (input.mode !== undefined && input.mode !== "names") fail(400, "Choose how players get in.")

  const playerCount = checkCount(input.playerCount)
  const v = variant(playerCount)
  const people = parseParticipants(input.participants)
  checkSeats(v, people)
  const creator = input.creator
  if (creator && !("participant" in creator && Number.isInteger(creator.participant) && creator.participant >= 0 && creator.participant < people.length)) {
    fail(400, "Choose which player you are, or that you're not playing.")
  }
  const creatorIndex = creator && "participant" in creator ? creator.participant : -1

  let state: GameState
  if (input.custom) {
    const custom = parseCustomPosition(input.custom)
    const check = checkCustomPosition(custom, playerCount)
    if (check.errors.length) fail(400, check.errors.join(" "))
    state = customGame(playerCount, custom)
  } else {
    state = newGame(playerCount)
  }

  const creatorToken = newToken()
  const deviceToken = creatorIndex >= 0 ? newToken() : undefined
  const gameId = newId()
  const code = await db.transaction(async (tx) => {
    const code = await freeGameCode(tx)
    await tx.insert(games).values({
      id: gameId,
      code,
      name,
      playerCount,
      startKind: input.custom ? "custom" : "standard",
      physicalBoard,
      isPrivate,
      // Names first: the game starts now, and so does its clock.
      timeLimitMinutes,
      endsAt: endsAtFor(timeLimitMinutes),
      creatorTokenHash: hashToken(creatorToken),
    })
    await tx.insert(participants).values(
      people.map((p, i) => ({
        id: newId(),
        gameId,
        displayName: p.name,
        seat: p.seat,
        isGameMaster: p.isGameMaster,
        plays: p.seat !== null,
        ...(i === creatorIndex ? { deviceTokenHash: hashToken(deviceToken!), boundAt: now() } : {}),
      })),
    )
    await openFirstPhase(tx, gameId, state)
    return code
  })
  return { code, creatorToken, deviceToken }
}

/** Join first: an empty game people join with the invite link. No phase until the creator starts it. */
async function createLobby(
  db: Db,
  input: CreateGameInput,
  name: string,
  physicalBoard: boolean,
  isPrivate: boolean,
  timeLimitMinutes: number | null,
): Promise<{ code: string; creatorToken: string; deviceToken?: string }> {
  if (input.custom) fail(400, "A game players join with a link starts from the standard position.")
  if (Array.isArray(input.participants) ? input.participants.length : input.participants) fail(400, "Players add themselves with the invite link.")
  const playerCount = input.playerCount === null || input.playerCount === undefined ? null : checkCount(input.playerCount)
  const assignment = input.assignment ?? "pick"
  if (!ASSIGNMENTS.includes(assignment)) fail(400, "Choose how powers are handed out.")
  const creator = input.creator
  if (creator && !("name" in creator && (creator.role === "player" || creator.role === "gm"))) fail(400, "Choose whether you're playing.")
  const creatorName = creator && "name" in creator ? checkName(creator.name) : null

  const creatorToken = newToken()
  const deviceToken = creatorName ? newToken() : undefined
  const gameId = newId()
  const code = await db.transaction(async (tx) => {
    const code = await freeGameCode(tx)
    await tx.insert(games).values({
      id: gameId,
      code,
      name,
      playerCount,
      status: "lobby",
      startKind: "standard",
      physicalBoard,
      isPrivate,
      // The clock starts when the creator starts the game (see the lobby's "start").
      timeLimitMinutes,
      creatorTokenHash: hashToken(creatorToken),
      lobby: { assignment, countMode: playerCount === null ? "joined" : "fixed" },
      inviteToken: newToken(),
    })
    if (creatorName && creator && "role" in creator) {
      // The creator starts as game master; they can hand that to someone else in the lobby.
      await tx.insert(participants).values({
        id: newId(),
        gameId,
        displayName: creatorName,
        seat: null,
        isGameMaster: true,
        plays: creator.role === "player",
        deviceTokenHash: hashToken(deviceToken!),
        boundAt: now(),
      })
    }
    return code
  })
  return { code, creatorToken, deviceToken }
}

/** Creator or game master: get a fresh one-time join link for a participant. `reset` also signs out their current phone. */
export async function issueJoinToken(db: Db, code: string, creds: Credentials, participantId: string, reset: boolean): Promise<string> {
  return db.transaction(async (tx) => {
    const game = await loadGame(tx, code)
    const me = await identify(tx, game, creds)
    if (!manages(me)) fail(403, MANAGERS_ONLY)
    const [p] = await tx.select().from(participants).where(and(eq(participants.id, participantId), eq(participants.gameId, game.id)))
    if (!p) fail(404, "No such participant.")
    const token = newToken()
    await tx
      .update(participants)
      .set({ joinTokenHash: hashToken(token), ...(reset ? { deviceTokenHash: null, boundAt: null } : {}) })
      .where(eq(participants.id, participantId))
    return token
  })
}

/**
 * joined: this phone is now (or already was) a participant; `deviceToken` is
 * null when it already was. Not joined: an invite link that needs a name first.
 */
export type JoinResult = { joined: true; deviceToken: string | null; name: string } | { joined: false; gameName: string }

const USED_LINK = "This join link has already been used or replaced. Ask the game creator for a new one."

/** A phone scanned its one-time QR code: swap the join token for a device token. */
export async function joinGame(db: Db, code: string, joinToken: string): Promise<{ deviceToken: string; name: string }> {
  const r = await joinWithLink(db, code, joinToken)
  if (!r.joined || !r.deviceToken) fail(404, USED_LINK)
  return { deviceToken: (r as { deviceToken: string }).deviceToken, name: (r as { name: string }).name }
}

/**
 * A phone opened a join link. A one-time link (names first) swaps its token for
 * a device token. The lobby's invite link adds a new player, once they've given
 * a name; opening it again on a phone that already joined just returns them.
 */
export async function joinWithLink(db: Db, code: string, joinToken: string, creds: Credentials = {}, name?: string): Promise<JoinResult> {
  return db.transaction(async (tx) => {
    const game = await lockGame(tx, code)
    const hash = hashToken(joinToken)
    const [p] = joinToken
      ? await tx
          .select()
          .from(participants)
          .where(and(eq(participants.gameId, game.id), eq(participants.joinTokenHash, hash)))
      : []
    if (p) {
      const deviceToken = newToken()
      await tx
        .update(participants)
        .set({ joinTokenHash: null, deviceTokenHash: hashToken(deviceToken), boundAt: now() })
        .where(eq(participants.id, p.id))
      return { joined: true, deviceToken, name: p.displayName }
    }

    const invite = !!joinToken && !!game.inviteToken && hashToken(game.inviteToken) === hash
    if (!invite || game.status !== "lobby") fail(404, USED_LINK)
    const me = await identify(tx, game, creds)
    if (me.participant) return { joined: true, deviceToken: null, name: me.participant.displayName }
    if (name === undefined) return { joined: false, gameName: game.name }

    const displayName = checkName(name)
    const members = await tx.select().from(participants).where(eq(participants.gameId, game.id))
    if (members.some((m) => m.displayName.toLowerCase() === displayName.toLowerCase())) {
      fail(409, "Someone in this game already has that name. Add an initial?")
    }
    const settings = game.lobby!
    if (settings.countMode === "joined" && game.playerCount !== null) fail(409, "The game creator has closed joining. Ask them to reopen it.")
    const players = members.filter((m) => m.plays).length
    if (players >= (settings.countMode === "fixed" ? game.playerCount! : 7)) fail(409, "This game is full.")
    const deviceToken = newToken()
    await tx.insert(participants).values({
      id: newId(),
      gameId: game.id,
      displayName,
      seat: null,
      isGameMaster: false,
      plays: true,
      deviceTokenHash: hashToken(deviceToken),
      boundAt: now(),
    })
    return { joined: true, deviceToken, name: displayName }
  })
}

// ---------------------------------------------------------------------------
// Lobby (join first): settle the players and their powers, then start

export type LobbyAction =
  | { action: "claim"; seat: number | null }
  | { action: "assign"; participantId: string; seat: number | null }
  | { action: "deal" }
  | { action: "gameMaster"; participantId: string; plays: boolean }
  | { action: "remove"; participantId: string }
  | { action: "settings"; assignment?: LobbySettings["assignment"]; playerCount?: number | null }
  | { action: "closeJoining" }
  | { action: "reopenJoining" }
  | { action: "start" }

export interface LobbyMember {
  id: string
  name: string
  seat: number | null
  powers: Power[]
  plays: boolean
  isGameMaster: boolean
}

export interface LobbyView {
  kind: "lobby"
  game: {
    code: string
    name: string
    status: "lobby"
    physicalBoard: boolean
    isPrivate: boolean
    manageLinkOut: boolean
    /** The game's time limit in minutes, or null. Its clock starts when the game does. */
    timeLimitMinutes: number | null
  }
  /** `manager`: runs the setup (the creator's devices, and the game master's phone). */
  me: { creator: boolean; manager: boolean; participantId: string | null; name: string | null; plays: boolean; isGameMaster: boolean }
  lobby: {
    assignment: LobbySettings["assignment"]
    countMode: LobbySettings["countMode"]
    /** Null until the creator closes joining (decide-when-we-start games). */
    playerCount: number | null
    /** New people can still join with the invite link. */
    open: boolean
    /** The seats to fill, once the player count is settled. */
    seats: Power[][] | null
    members: LobbyMember[]
    /** The invite link, for the creator and game master only. */
    inviteUrl: string | null
    /** Why the game can't start yet, or null when it can. */
    startBlocker: string | null
  }
  serverNow: string
}

type Settled = { count: number; v: Variant }

function settled(game: GameRow): Settled | null {
  return game.playerCount === null ? null : { count: game.playerCount, v: variant(game.playerCount) }
}

function lobbyOpen(game: GameRow, members: ParticipantRow[]): boolean {
  const s = game.lobby!
  if (s.countMode === "joined") return game.playerCount === null && members.filter((m) => m.plays).length < 7
  return members.filter((m) => m.plays).length < game.playerCount!
}

function startBlocker(game: GameRow, members: ParticipantRow[]): string | null {
  const s = settled(game)
  const players = members.filter((m) => m.plays)
  if (!s) return players.length < 2 ? "Waiting for at least 2 players to join." : "Close joining when everyone's in."
  if (players.length < s.count) {
    const n = s.count - players.length
    return `Waiting for ${n} more player${n === 1 ? "" : "s"}.`
  }
  if (players.length > s.count) return `There are ${players.length} players for a ${s.count}-player game. Remove someone or change the number of players.`
  if (players.some((m) => m.seat === null)) return "Give everyone a power."
  if (members.filter((m) => m.isGameMaster).length !== 1) return "Choose a game master."
  return null
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(secureRandom() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export async function updateLobby(db: Db, code: string, creds: Credentials, change: LobbyAction): Promise<void> {
  await db.transaction(async (tx) => {
    const game = await lockGame(tx, code)
    if (game.status !== "lobby") fail(409, "The game has already started.")
    const me = await identify(tx, game, creds)
    const members = await tx.select().from(participants).where(eq(participants.gameId, game.id))
    const s = settled(game)
    const setSeat = (id: string, seat: number | null) => tx.update(participants).set({ seat }).where(eq(participants.id, id))
    const member = (id: unknown) => members.find((m) => m.id === id) ?? fail(404, "That person isn't in this game.")
    const seatIndex = (seat: unknown): number | null => {
      if (seat === null) return null
      if (!s) fail(409, "Powers are handed out once the creator closes joining.")
      if (!Number.isInteger(seat) || (seat as number) < 0 || (seat as number) >= s!.v.seats.length) fail(400, "No such power.")
      return seat as number
    }
    const mustBeCreator = () => {
      if (!manages(me)) fail(403, MANAGERS_ONLY)
    }

    switch (change?.action) {
      case "claim": {
        if (!me.participant?.plays) fail(403, "Only players can pick a power.")
        if (game.lobby!.assignment !== "pick") fail(403, "The game creator hands out the powers in this game.")
        const seat = seatIndex(change.seat)
        if (seat !== null && members.some((m) => m.seat === seat && m.id !== me.participant!.id)) fail(409, "Someone already has that power.")
        await setSeat(me.participant!.id, seat)
        return
      }
      case "assign": {
        mustBeCreator()
        const target = member(change.participantId)
        const seat = seatIndex(change.seat)
        if (seat !== null && !target.plays) fail(409, "A game master who doesn't play can't have a power.")
        // Giving someone a taken power swaps it with whatever they had.
        const holder = seat === null ? undefined : members.find((m) => m.seat === seat && m.id !== target.id)
        if (holder) await setSeat(holder.id, target.seat)
        await setSeat(target.id, seat)
        return
      }
      case "deal": {
        mustBeCreator()
        if (!s) fail(409, "Close joining first, so the app knows how many powers to deal.")
        const players = members.filter((m) => m.plays)
        // Random draw deals everyone again; otherwise only people without a power get one.
        const redeal = game.lobby!.assignment === "random"
        const keep = redeal ? [] : players.filter((m) => m.seat !== null)
        const taken = new Set(keep.map((m) => m.seat))
        const free = shuffled(s!.v.seats.map((_, i) => i).filter((i) => !taken.has(i)))
        for (const m of shuffled(players.filter((p) => !keep.includes(p)))) await setSeat(m.id, free.shift() ?? null)
        return
      }
      case "gameMaster": {
        mustBeCreator()
        const target = member(change.participantId)
        if (typeof change.plays !== "boolean") fail(400, "Say whether the game master plays.")
        for (const m of members) {
          // A game master who didn't play becomes a player when someone else takes over.
          if (m.isGameMaster && m.id !== target.id) await tx.update(participants).set({ isGameMaster: false, plays: true }).where(eq(participants.id, m.id))
        }
        await tx
          .update(participants)
          .set({ isGameMaster: true, plays: change.plays, ...(change.plays ? {} : { seat: null }) })
          .where(eq(participants.id, target.id))
        return
      }
      case "remove": {
        mustBeCreator()
        await tx.delete(participants).where(eq(participants.id, member(change.participantId).id))
        return
      }
      case "settings": {
        mustBeCreator()
        const next = { ...game.lobby! }
        let playerCount = game.playerCount
        if (change.assignment !== undefined) {
          if (!ASSIGNMENTS.includes(change.assignment)) fail(400, "Choose how powers are handed out.")
          next.assignment = change.assignment
        }
        if (change.playerCount !== undefined) {
          playerCount = change.playerCount === null ? null : checkCount(change.playerCount)
          next.countMode = playerCount === null ? "joined" : "fixed"
        }
        await tx.update(games).set({ lobby: next, playerCount }).where(eq(games.id, game.id))
        if (playerCount !== game.playerCount) await tx.update(participants).set({ seat: null }).where(eq(participants.gameId, game.id))
        return
      }
      case "closeJoining": {
        mustBeCreator()
        if (game.lobby!.countMode !== "joined" || s) fail(409, "Joining is already closed.")
        const players = members.filter((m) => m.plays).length
        if (players < 2) fail(409, "At least 2 players need to join first.")
        await tx.update(games).set({ playerCount: players }).where(eq(games.id, game.id))
        return
      }
      case "reopenJoining": {
        mustBeCreator()
        if (game.lobby!.countMode !== "joined" || !s) fail(409, "Joining is already open.")
        await tx.update(games).set({ playerCount: null }).where(eq(games.id, game.id))
        await tx.update(participants).set({ seat: null }).where(eq(participants.gameId, game.id))
        return
      }
      case "start": {
        mustBeCreator()
        const problem = startBlocker(game, members)
        if (problem) fail(409, problem)
        checkSeats(s!.v, members)
        await tx
          .update(games)
          .set({ status: "active", lobby: null, inviteToken: null, endsAt: endsAtFor(game.timeLimitMinutes) })
          .where(eq(games.id, game.id))
        await openFirstPhase(tx, game.id, newGame(s!.count))
        return
      }
      default:
        fail(400, "Unknown lobby action.")
    }
  })
}

function lobbyView(game: GameRow, me: Identity, members: ParticipantRow[], origin: string): LobbyView {
  const s = settled(game)
  return {
    kind: "lobby",
    game: {
      code: game.code,
      name: game.name,
      status: "lobby",
      physicalBoard: game.physicalBoard,
      isPrivate: game.isPrivate,
      manageLinkOut: manages(me) && !!game.creatorLinkHash,
      timeLimitMinutes: game.timeLimitMinutes,
    },
    me: {
      creator: me.creator,
      manager: manages(me),
      participantId: me.participant?.id ?? null,
      name: me.participant?.displayName ?? null,
      plays: !!me.participant?.plays,
      isGameMaster: !!me.participant?.isGameMaster,
    },
    lobby: {
      assignment: game.lobby!.assignment,
      countMode: game.lobby!.countMode,
      playerCount: game.playerCount,
      open: lobbyOpen(game, members),
      seats: s ? s.v.seats : null,
      members: [...members]
        .sort((a, b) => (a.boundAt?.getTime() ?? 0) - (b.boundAt?.getTime() ?? 0))
        .map((m) => ({
          id: m.id,
          name: m.displayName,
          seat: m.seat,
          powers: s && m.seat !== null ? (s.v.seats[m.seat] ?? []) : [],
          plays: m.plays,
          isGameMaster: m.isGameMaster,
        })),
      inviteUrl: manages(me) && game.inviteToken ? `${origin}/j/${game.code}#${game.inviteToken}` : null,
      startBlocker: startBlocker(game, members),
    },
    serverNow: now().toISOString(),
  }
}

/** The game as the caller sees it: the lobby before it starts, the full view after. */
export async function viewGame(db: Db, code: string, creds: Credentials, origin: string): Promise<GameView | LobbyView> {
  return db.transaction(async (tx) => {
    const game = await loadGame(tx, code)
    if (game.status !== "lobby") return gameView(tx, code, creds)
    const me = await identify(tx, game, creds)
    const members = await tx.select().from(participants).where(eq(participants.gameId, game.id))
    return lobbyView(game, me, members, origin)
  })
}

// ---------------------------------------------------------------------------
// Reading the game

export interface PowerStatus {
  power: Power
  seat: number | null
  playerName: string | null
  supplyCenters: number
  units: number
  /** Winter only: + builds / − disbands due. */
  adjustment: number | null
  unplayed: boolean
  eliminated: boolean
  /** Must submit this phase. */
  required: boolean
  submitted: boolean
}

export interface GameView {
  kind: "game"
  game: {
    code: string
    name: string
    playerCount: number
    status: string
    startKind: string
    /** Board features on: show the checklist. Off: show the last-turn summary instead. */
    physicalBoard: boolean
    /** Left out of the games list on the home page. */
    isPrivate: boolean
    /** A manage link is out and hasn't been opened yet (always false unless the caller runs the setup). */
    manageLinkOut: boolean
    /** The game's time limit in minutes, or null for none. */
    timeLimitMinutes: number | null
    /** When the time limit runs out (or ran out). Null with no limit. */
    endsAt: string | null
    result: GameResult | null
  }
  me: {
    creator: boolean
    /** Runs the setup: the creator's devices, and the game master's phone. */
    manager: boolean
    participantId: string | null
    name: string | null
    isGameMaster: boolean
    powers: Power[]
  }
  participants: {
    id: string
    name: string
    seat: number | null
    isGameMaster: boolean
    powers: Power[]
    joined: boolean
    /** A one-time join link is out and hasn't been used yet. */
    invited: boolean
  }[]
  phase: {
    id: number
    seq: number
    label: string
    year: number
    season: string
    type: string
    deadlineAt: string | null
    timerExtensions: number
  }
  serverNow: string
  state: GameState
  closed: ProvinceId[]
  powers: PowerStatus[]
  /** The caller's own order sets for the current phase (never anyone else's). */
  myOrders: { power: Power; status: "draft" | "submitted"; orders: AnyOrder[] }[]
  /** Board features on: checklist for the latest turn, until the board is marked updated. */
  checklist: { phaseId: number; label: string; steps: ChecklistStep[]; ticks: number[]; synced: boolean } | null
  /** Board features off: what changed in the latest turn. */
  lastTurn: { label: string; summary: TurnSummary } | null
}

/** A started game, as the home page lists it. */
export interface GameListing {
  code: string
  name: string
  status: "active" | "finished"
  playerCount: number
  /** The current phase, e.g. "Fall 1903 · Orders"; for a finished game, the one it ended in. */
  phase: string | null
  /** The year the game has reached; for a finished game, the year of the last phase played. */
  year: number | null
  result: GameResult | null
}

/**
 * Every started game that isn't private, for anyone to open and watch: games
 * in progress, then finished ones, each newest first and each up to `limit`.
 * Lobbies are left out.
 * Reads only the columns the list shows, since the home page fetches it on
 * every visit.
 */
export async function listGames(db: Db, limit = 50): Promise<GameListing[]> {
  // A game whose time limit has run out ended then. End it now, so it isn't listed as in progress until someone opens it.
  const outOfTime = await db
    .select({ code: games.code })
    .from(games)
    .where(and(eq(games.status, "active"), eq(games.isPrivate, false), lte(games.endsAt, now())))
  for (const { code } of outOfTime) {
    try {
      await db.transaction(async (tx) => {
        await expireIfDue(tx, await loadGame(tx, code))
      })
    } catch (e) {
      // One game that can't be ended must not take the list down for everyone. Opening that game shows the error.
      console.error(`Could not end game ${code} on its time limit`, e)
    }
  }
  const section = (status: "active" | "finished") =>
    db
      .select({
        code: games.code,
        name: games.name,
        playerCount: games.playerCount,
        result: games.result,
        year: phases.year,
        season: phases.season,
        phase: phases.phase,
      })
      .from(games)
      .leftJoin(phases, eq(phases.id, games.currentPhaseId))
      .where(and(eq(games.status, status), eq(games.isPrivate, false)))
      .orderBy(desc(games.createdAt))
      .limit(limit)
      .then((rows) =>
        rows.map((r): GameListing => {
          const result = (r.result as GameResult) ?? null
          return {
            code: r.code,
            name: r.name,
            status,
            playerCount: r.playerCount ?? 0,
            phase: r.year !== null && r.season && r.phase ? phaseLabel({ year: r.year, season: r.season, phase: r.phase }) : null,
            // Out of time: the current phase is one that was never played, and can be in the year after the last one that was.
            year: result?.kind === "timeLimit" ? result.year : r.year,
            result,
          }
        }),
      )
  const [active, finished] = await Promise.all([section("active"), section("finished")])
  return [...active, ...finished]
}

/** The game after it has started (a lobby has no view yet: use `viewGame`). */
export async function getView(db: Db, code: string, creds: Credentials): Promise<GameView> {
  return db.transaction(async (tx) => {
    await loadStartedGame(tx, code)
    return gameView(tx, code, creds)
  })
}

async function gameView(tx: Tx, code: string, creds: Credentials): Promise<GameView> {
  const game0 = await loadGame(tx, code)
  await expireIfDue(tx, game0)
  const game = await loadGame(tx, code)
  const me = await identify(tx, game, creds)
  const parts = await tx.select().from(participants).where(eq(participants.gameId, game.id)).orderBy(asc(participants.seat))
  const phase = await currentPhase(tx, game)
  const state = phase.state as GameState
  const sets = await tx.select().from(orderSets).where(eq(orderSets.phaseId, phase.id))
  const seats = seatPowers(state)
  const unplayed = new Set(unplayedPowers(state))
  const required = new Set(phase.status === "open" ? powersToOrder(state) : [])
  const counts = supplyCenterCounts(new Map(Object.entries(state.owners)))
  const owners = new Map(Object.entries(state.owners)) as Map<ProvinceId, Power>
  const myPowers = me.participant?.seat != null ? seats[me.participant.seat] ?? [] : []

  const powers: PowerStatus[] = POWERS.map((power) => {
    const seat = seats.findIndex((s) => s.includes(power))
    const player = seat >= 0 ? parts.find((p) => p.seat === seat) : undefined
    const set = sets.find((s) => s.power === power)
    return {
      power,
      seat: seat >= 0 ? seat : null,
      playerName: player?.displayName ?? null,
      supplyCenters: counts.get(power) ?? 0,
      units: state.units.filter((u) => u.power === power).length,
      adjustment: state.phase === "adjustment" ? adjustmentDelta(power, owners, state.units) : null,
      unplayed: unplayed.has(power),
      eliminated: isEliminated(state, power),
      required: required.has(power),
      submitted: required.has(power) ? set?.status === "submitted" : false,
    }
  })

  const myOrders = sets
    .filter((s) => myPowers.includes(s.power as Power))
    .map((s) => ({ power: s.power as Power, status: s.status, orders: s.orders as AnyOrder[] }))

  // The latest turn, as a checklist (board features on) or a summary (off).
  let list: GameView["checklist"] = null
  let lastTurn: GameView["lastTurn"] = null
  const turn = await latestTurn(tx, game)
  if (turn.length) {
    const last = turn[turn.length - 1]
    const label = phaseLabel(turn[0].state as GameState)
    const records = turn.map((r) => r.record as PhaseRecord)
    if (!game.physicalBoard) {
      lastTurn = { label, summary: turnSummary(records) }
    } else if (!last.boardSyncedAt) {
      const steps = records.flatMap((r) => checklist(r))
      if (steps.length) list = { phaseId: last.id, label, steps, ticks: last.checklistTicks, synced: false }
    }
  }

  return {
    kind: "game",
    game: {
      code: game.code,
      name: game.name,
      playerCount: game.playerCount!,
      status: game.status,
      startKind: game.startKind,
      physicalBoard: game.physicalBoard,
      isPrivate: game.isPrivate,
      manageLinkOut: manages(me) && !!game.creatorLinkHash,
      timeLimitMinutes: game.timeLimitMinutes,
      endsAt: game.endsAt?.toISOString() ?? null,
      result: (game.result as GameResult) ?? null,
    },
    me: {
      creator: me.creator,
      manager: manages(me),
      participantId: me.participant?.id ?? null,
      name: me.participant?.displayName ?? null,
      isGameMaster: !!me.participant?.isGameMaster,
      powers: myPowers,
    },
    participants: parts.map((p) => ({
      id: p.id,
      name: p.displayName,
      seat: p.seat,
      isGameMaster: p.isGameMaster,
      powers: p.seat != null ? seats[p.seat] ?? [] : [],
      joined: !!p.deviceTokenHash,
      invited: !!p.joinTokenHash,
    })),
    phase: {
      id: phase.id,
      seq: phase.seq,
      label: phaseLabel(state),
      year: state.year,
      season: state.season,
      type: state.phase,
      deadlineAt: phase.status === "open" ? (phase.deadlineAt?.toISOString() ?? null) : null,
      timerExtensions: phase.timerExtensions,
    },
    serverNow: now().toISOString(),
    state,
    closed: [...closedProvinces(state)],
    powers,
    myOrders,
    checklist: list,
    lastTurn,
  }
}

/**
 * The latest turn: the last phase that took orders plus any phases resolved
 * automatically right after it (e.g. a retreat with nowhere to go, or a Winter
 * with only civil-disorder removals). Empty before the first adjudication.
 */
async function latestTurn(tx: Tx, game: GameRow): Promise<PhaseRow[]> {
  const rows = await tx
    .select()
    .from(phases)
    .where(and(eq(phases.gameId, game.id), eq(phases.status, "adjudicated")))
    .orderBy(asc(phases.seq))
  const turn: PhaseRow[] = []
  for (let i = rows.length - 1; i >= 0; i--) {
    turn.unshift(rows[i])
    if (rows[i].trigger !== "auto") break
  }
  return turn
}

// ---------------------------------------------------------------------------
// Orders

const PHASE_MOVED_ON = "That turn has already been adjudicated. Nothing was changed: check the new position and give your orders again."

/**
 * Orders are written for one phase. A request that names another phase is
 * stale (the timer ran out, or it's a retry of the submit that adjudicated), so
 * it must never touch the phase that is open now.
 */
function assertPhase(phase: PhaseRow, phaseId: number | undefined) {
  if (phaseId !== undefined && phase.id !== phaseId) fail(409, PHASE_MOVED_ON)
}

/**
 * Save (replace) the draft orders for one of the caller's powers. `phaseId` is
 * the phase the orders were written for; the route always sends it.
 */
export async function saveDraft(db: Db, code: string, creds: Credentials, power: Power, rawOrders: unknown, phaseId?: number): Promise<void> {
  await db.transaction(async (tx) => {
    const game = await loadStartedGame(tx, code)
    const expired = await expireIfDue(tx, game)
    if (expired) fail(409, expired === "game" ? GAME_TIMES_UP : TIMES_UP)
    const me = await identify(tx, game, creds)
    // Before the phase check: a phone that hasn't caught up with the end of the game still names the last phase it saw.
    if (game.status !== "active") fail(409, GAME_OVER)
    const phase = await lockCurrentPhase(tx, game)
    assertPhase(phase, phaseId)
    const state = phase.state as GameState
    assertCanOrder(game, phase, state, me, power)
    const orders = parseOrders(rawOrders)
    validateOrders(state, power, orders)
    const [existing] = await tx.select().from(orderSets).where(and(eq(orderSets.phaseId, phase.id), eq(orderSets.power, power)))
    if (existing?.status === "submitted") fail(409, "These orders are locked in and can't be changed.")
    if (existing) {
      await tx.update(orderSets).set({ orders, updatedAt: now() }).where(and(eq(orderSets.phaseId, phase.id), eq(orderSets.power, power)))
    } else {
      await tx.insert(orderSets).values({ phaseId: phase.id, power, orders, updatedAt: now() })
    }
  })
}

/**
 * Lock in the caller's orders for all of their powers this phase (one
 * confirmation covers every power a player controls). Adjudicates if this was
 * the last power still to submit.
 *
 * `phaseId` is the phase the player reviewed; the route always sends it. A
 * submit for a phase that is no longer open changes nothing: it is either a
 * retry of the submit that adjudicated it (same `requestId`: answered as done)
 * or stale (refused).
 */
export async function submitOrders(db: Db, code: string, creds: Credentials, requestId: string, phaseId?: number): Promise<{ adjudicated: boolean }> {
  return db.transaction(async (tx) => {
    const game = await loadStartedGame(tx, code)
    const expired = await expireIfDue(tx, game)
    const me = await identify(tx, game, creds)
    if (phaseId !== undefined && phaseId !== game.currentPhaseId && (await submittedWith(tx, game, me, phaseId, requestId))) return { adjudicated: true }
    if (expired) fail(409, expired === "game" ? GAME_TIMES_UP : TIMES_UP)
    // Before the phase check: a phone that hasn't caught up with the end of the game still names the last phase it saw.
    if (game.status !== "active") fail(409, GAME_OVER)
    const phase = await lockCurrentPhase(tx, game)
    assertPhase(phase, phaseId)
    const state = phase.state as GameState
    if (phase.status !== "open") fail(409, "This phase has already been adjudicated.")
    if (!me.participant || me.participant.seat == null) fail(403, "Only players can submit orders.")
    const mine = seatPowers(state)[me.participant!.seat!] ?? []
    const required = powersToOrder(state).filter((p) => mine.includes(p))
    if (required.length === 0) return { adjudicated: false }

    const sets = await tx.select().from(orderSets).where(eq(orderSets.phaseId, phase.id))
    // Idempotent retry: already submitted with this request id.
    if (required.every((p) => sets.find((s) => s.power === p)?.status === "submitted")) {
      return { adjudicated: false }
    }
    for (const power of required) {
      const set = sets.find((s) => s.power === power)
      if (set?.status === "submitted") continue
      if (set) {
        await tx
          .update(orderSets)
          .set({ status: "submitted", submittedAt: now(), submitRequestId: requestId })
          .where(and(eq(orderSets.phaseId, phase.id), eq(orderSets.power, power)))
      } else {
        await tx.insert(orderSets).values({ phaseId: phase.id, power, orders: [], status: "submitted", submittedAt: now(), submitRequestId: requestId })
      }
    }
    const after = await tx.select().from(orderSets).where(eq(orderSets.phaseId, phase.id))
    const allIn = powersToOrder(state).every((p) => after.find((s) => s.power === p)?.status === "submitted")
    if (!allIn) return { adjudicated: false }
    await adjudicate(tx, game, phase, "all_submitted")
    return { adjudicated: true }
  })
}

/** True when the caller's orders for that earlier phase of this game were locked in by this very request. */
async function submittedWith(tx: Tx, game: GameRow, me: Identity, phaseId: number, requestId: string): Promise<boolean> {
  if (!requestId || !Number.isInteger(phaseId) || !me.participant || me.participant.seat == null) return false
  const [row] = await tx.select().from(phases).where(and(eq(phases.id, phaseId), eq(phases.gameId, game.id)))
  if (!row) return false
  const mine = seatPowers(row.state as GameState)[me.participant.seat] ?? []
  const sets = await tx.select().from(orderSets).where(and(eq(orderSets.phaseId, phaseId), eq(orderSets.submitRequestId, requestId)))
  return sets.some((s) => mine.includes(s.power as Power))
}

const BAD_ORDER = "That order isn't valid."
const COASTS: readonly string[] = ["nc", "sc", "ec"]

function parseProvince(raw: unknown): ProvinceId {
  if (typeof raw !== "string" || raw.length > 8) fail(400, BAD_ORDER)
  return raw as ProvinceId
}

function parseLocation(raw: unknown): Location {
  if (!raw || typeof raw !== "object") fail(400, BAD_ORDER)
  const { province, coast } = raw as { province?: unknown; coast?: unknown }
  if (coast !== undefined && !COASTS.includes(coast as string)) fail(400, BAD_ORDER)
  return coast === undefined ? { province: parseProvince(province) } : { province: parseProvince(province), coast: coast as Coast }
}

/**
 * Orders as the engine's own types: only the fields each kind has, each of the
 * right type. Anything else a client sent is dropped, so nothing unchecked is
 * stored or shown to the other players. Whether an order is legal is decided
 * after this, by `validateOrders`.
 */
function parseOrders(raw: unknown): AnyOrder[] {
  if (!Array.isArray(raw)) fail(400, "Orders must be a list.")
  const list = raw as unknown[]
  if (list.length > 40) fail(400, "Too many orders.")
  return list.map((item): AnyOrder => {
    if (!item || typeof item !== "object") fail(400, BAD_ORDER)
    const o = item as Record<string, unknown>
    switch (o.kind) {
      case "hold":
      case "disband":
      case "remove":
        return { kind: o.kind, unit: parseProvince(o.unit) }
      case "move":
        return { kind: "move", unit: parseProvince(o.unit), to: parseLocation(o.to), ...(o.viaConvoy === true ? { viaConvoy: true } : {}) }
      case "retreat":
        return { kind: "retreat", unit: parseProvince(o.unit), to: parseLocation(o.to) }
      case "support-hold":
        return { kind: "support-hold", unit: parseProvince(o.unit), target: parseProvince(o.target) }
      case "support-move": {
        if (o.toCoast !== undefined && !COASTS.includes(o.toCoast as string)) fail(400, BAD_ORDER)
        const order = { kind: "support-move" as const, unit: parseProvince(o.unit), from: parseProvince(o.from), to: parseProvince(o.to) }
        return o.toCoast === undefined ? order : { ...order, toCoast: o.toCoast as Coast }
      }
      case "convoy":
        return { kind: "convoy", unit: parseProvince(o.unit), from: parseProvince(o.from), to: parseProvince(o.to) }
      case "build":
        if (o.unitType !== "A" && o.unitType !== "F") fail(400, BAD_ORDER)
        return { kind: "build", unitType: o.unitType as UnitType, at: parseLocation(o.at) }
      case "waive":
        return { kind: "waive" }
      default:
        return fail(400, BAD_ORDER)
    }
  })
}

function assertCanOrder(game: GameRow, phase: PhaseRow, state: GameState, me: Identity, power: Power) {
  if (game.status !== "active") fail(409, GAME_OVER)
  if (phase.status !== "open") fail(409, "This phase has already been adjudicated.")
  if (!me.participant || me.participant.seat == null) fail(403, "Only players can give orders.")
  const mine = seatPowers(state)[me.participant!.seat!] ?? []
  if (!mine.includes(power)) fail(403, "That isn't your power.")
  if (phase.deadlineAt && now() >= phase.deadlineAt) fail(409, TIMES_UP)
}

function validateOrders(state: GameState, power: Power, orders: AnyOrder[]) {
  if (!Array.isArray(orders)) fail(400, "Orders must be a list.")
  if (orders.length > 40) fail(400, "Too many orders.")
  if (state.phase === "movement") {
    const seen = new Set<ProvinceId>()
    for (const o of orders) {
      if (!o || !("unit" in o) || !["hold", "move", "support-hold", "support-move", "convoy"].includes(o.kind)) fail(400, "That isn't a movement order.")
      const mo = o as MovementOrder
      if (seen.has(mo.unit)) fail(400, "Each unit gets one order.")
      seen.add(mo.unit)
      const r = validateMovementOrder(state.units, power, mo, { closed: closedProvinces(state) })
      if (!r.ok) fail(400, r.reason)
    }
  } else if (state.phase === "retreat") {
    const seen = new Set<ProvinceId>()
    for (const o of orders) {
      if (!o || (o.kind !== "retreat" && o.kind !== "disband")) fail(400, "That isn't a retreat order.")
      const ro = o as RetreatOrder
      if (seen.has(ro.unit)) fail(400, "Each unit gets one order.")
      seen.add(ro.unit)
      const r = validateRetreatOrder(state.dislodged, power, ro)
      if (!r.ok) fail(400, r.reason)
    }
  } else {
    if (orders.some((o) => !o || !["build", "remove", "waive"].includes(o.kind))) fail(400, "That isn't a build or disband order.")
    const r = validateAdjustmentOrders(state.units, new Map(Object.entries(state.owners)) as Map<ProvinceId, Power>, power, orders as AdjustmentOrder[])
    if (!r.ok) fail(400, r.reason)
  }
}

// ---------------------------------------------------------------------------
// Timer (game master only)

export async function setTimer(db: Db, code: string, creds: Credentials, minutes: number): Promise<void> {
  await db.transaction(async (tx) => {
    const game = await loadStartedGame(tx, code)
    const expired = await expireIfDue(tx, game)
    if (expired) fail(409, expired === "game" ? GAME_TIMES_UP : "The timer ran out and the phase has been adjudicated. Set a new timer for the next phase if you want one.")
    const me = await identify(tx, game, creds)
    if (!me.participant?.isGameMaster) fail(403, "Only the game master can set the timer.")
    const phase = await lockCurrentPhase(tx, game)
    if (game.status !== "active" || phase.status !== "open") fail(409, "There's no open phase to time.")
    if (phase.deadlineAt && now() < phase.deadlineAt) fail(409, "A timer is already running. Extend it, or stop it to set a new one.")
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) fail(400, "Choose 1 to 240 minutes.")
    await tx
      .update(phases)
      .set({ deadlineAt: new Date(now().getTime() + minutes * 60_000), timerSetAt: now(), timerExtensions: 0 })
      .where(eq(phases.id, phase.id))
  })
}

export async function extendTimer(db: Db, code: string, creds: Credentials): Promise<void> {
  await db.transaction(async (tx) => {
    const game = await loadStartedGame(tx, code)
    const expired = await expireIfDue(tx, game)
    if (expired) fail(409, expired === "game" ? GAME_TIMES_UP : "The timer has already run out.")
    const me = await identify(tx, game, creds)
    if (!me.participant?.isGameMaster) fail(403, "Only the game master can extend the timer.")
    const phase = await lockCurrentPhase(tx, game)
    if (phase.status !== "open" || !phase.deadlineAt) fail(409, "There's no running timer to extend.")
    if (now() >= phase.deadlineAt!) fail(409, "The timer has already run out.")
    await tx
      .update(phases)
      .set({ deadlineAt: new Date(phase.deadlineAt!.getTime() + 5 * 60_000), timerExtensions: phase.timerExtensions + 1 })
      .where(eq(phases.id, phase.id))
  })
}

/** Stop a running timer: the phase goes back to waiting for everyone. A new one can be set straight away. */
export async function cancelTimer(db: Db, code: string, creds: Credentials): Promise<void> {
  await db.transaction(async (tx) => {
    const game = await loadStartedGame(tx, code)
    const expired = await expireIfDue(tx, game)
    if (expired) fail(409, expired === "game" ? GAME_TIMES_UP : "The timer has already run out.")
    const me = await identify(tx, game, creds)
    if (!me.participant?.isGameMaster) fail(403, "Only the game master can stop the timer.")
    const phase = await lockCurrentPhase(tx, game)
    if (phase.status !== "open" || !phase.deadlineAt) fail(409, "There's no running timer to stop.")
    await tx.update(phases).set({ deadlineAt: null, timerSetAt: null, timerExtensions: 0 }).where(eq(phases.id, phase.id))
  })
}

/** What ran out, if anything: the open phase's timer, or the whole game's time limit. */
type Expired = false | "phase" | "game"

/**
 * If the current phase's timer has run out, adjudicate it with whatever was
 * submitted. If the game's time limit has run out, close the open phase the
 * same way and end the game. Says which happened (the game ending wins).
 */
async function expireIfDue(tx: Tx, game: GameRow): Promise<Expired> {
  if (game.status !== "active" || !game.currentPhaseId) return false
  const at = now()
  const limitDue = !!game.endsAt && at >= game.endsAt
  let phase = await lockCurrentPhase(tx, game)
  let expired: Expired = false
  // The phase timer, unless the game ran out of time first (then the phase closes with the game, below).
  if (phase.status === "open" && phase.deadlineAt && at >= phase.deadlineAt && !(limitDue && game.endsAt! <= phase.deadlineAt)) {
    await adjudicate(tx, game, phase, "timer_expired")
    expired = "phase"
    if (!limitDue) return expired
    // Both ran out since anyone last looked: the timer first, then the game, during the phase that followed.
    const [after] = await tx.select().from(games).where(eq(games.id, game.id))
    if (after.status !== "active") return expired
    game = after
    phase = await lockCurrentPhase(tx, game)
  }
  if (limitDue && phase.status === "open") {
    await adjudicate(tx, game, phase, "time_limit")
    return "game"
  }
  return expired
}

// ---------------------------------------------------------------------------
// Adjudication

/**
 * Resolve the open phase with the orders locked in. `time_limit`: the game's
 * time limit ran out, so this is its last phase: unless it ends in a win
 * anyway, whoever holds the most supply centers afterwards wins.
 */
async function adjudicate(tx: Tx, game: GameRow, phase: PhaseRow, trigger: "all_submitted" | "timer_expired" | "time_limit") {
  const state = phase.state as GameState
  const sets = await tx.select().from(orderSets).where(eq(orderSets.phaseId, phase.id))
  // Only locked-in orders count; drafts are ignored (missed timer = default orders).
  const orders = new Map<Power, AnyOrder[]>()
  for (const s of sets) if (s.status === "submitted") orders.set(s.power as Power, s.orders as AnyOrder[])

  // Out of time: this is the game's last phase, and a Fall is finished so its captures count.
  const last = trigger === "time_limit" ? resolveLastPhase(state, orders, { random: secureRandom }) : null
  const { records, state: next } = last ?? resolvePhase(state, orders, { random: secureRandom })
  const at = now()
  const strip = (r: PhaseRecord) => {
    const rest: Partial<PhaseRecord> = { ...r }
    delete rest.before
    return rest
  }
  await tx
    .update(phases)
    .set({ status: "adjudicated", record: strip(records[0]), trigger, adjudicatedAt: at })
    .where(eq(phases.id, phase.id))
  let seq = phase.seq
  for (const r of records.slice(1)) {
    seq++
    await tx.insert(phases).values({
      gameId: game.id,
      seq,
      year: r.year,
      season: r.season,
      phase: r.phase,
      state: r.before,
      status: "adjudicated",
      record: strip(r),
      trigger: "auto",
      adjudicatedAt: at,
    })
  }
  if (next.result) {
    await tx.update(games).set({ status: "finished", result: next.result }).where(eq(games.id, game.id))
    return
  }
  const [open] = await tx
    .insert(phases)
    .values({ gameId: game.id, seq: seq + 1, year: next.year, season: next.season, phase: next.phase, state: next })
    .returning({ id: phases.id })
  // Out of time: the phase just opened is never played. It holds the final position, which decides the winner.
  const over = last ? { status: "finished" as const, result: last.result } : {}
  await tx
    .update(games)
    .set({ currentPhaseId: open.id, ...over })
    .where(eq(games.id, game.id))
}

// ---------------------------------------------------------------------------
// History, checklist, draw

export interface HistoryEntry {
  id: number
  seq: number
  label: string
  trigger: string | null
  imported: boolean
  state: GameState
  record: Omit<PhaseRecord, "before"> | null
  /** Locked-in orders per power (only for adjudicated phases). */
  orders: { power: Power; orders: AnyOrder[] }[]
}

export async function getHistory(db: Db, code: string, creds: Credentials): Promise<HistoryEntry[]> {
  return db.transaction(async (tx) => {
    const game = await loadGame(tx, code)
    await identify(tx, game, creds)
    const rows = await tx.select().from(phases).where(eq(phases.gameId, game.id)).orderBy(asc(phases.seq))
    const out: HistoryEntry[] = []
    for (const row of rows) {
      const adjudicated = row.status === "adjudicated"
      const sets = adjudicated ? await tx.select().from(orderSets).where(eq(orderSets.phaseId, row.id)) : []
      out.push({
        id: row.id,
        seq: row.seq,
        label: phaseLabel(row.state as GameState),
        trigger: row.trigger,
        imported: row.seq === 0 && game.startKind === "custom",
        state: row.state as GameState,
        record: adjudicated ? (row.record as Omit<PhaseRecord, "before">) : null,
        orders: sets.filter((s) => s.status === "submitted").map((s) => ({ power: s.power as Power, orders: s.orders as AnyOrder[] })),
      })
    }
    return out
  })
}

export async function tickChecklist(db: Db, code: string, creds: Credentials, phaseId: number, change: { index: number; done: boolean } | { synced: true }) {
  await db.transaction(async (tx) => {
    const game = await loadStartedGame(tx, code)
    const me = await identify(tx, game, creds)
    if (!me.participant && !me.creator) fail(403, "Join the game first.")
    if (!game.physicalBoard) fail(409, "Board features are off for this game.")
    if (!Number.isInteger(phaseId)) fail(404, "No checklist for that phase.")
    const [row] = await tx.select().from(phases).where(and(eq(phases.id, phaseId), eq(phases.gameId, game.id))).for("update")
    if (!row || row.status !== "adjudicated") fail(404, "No checklist for that phase.")
    if (!("synced" in change)) {
      // The latest turn's checklist covers every phase in it and hangs off the last one (see `gameView`).
      const turn = await latestTurn(tx, game)
      const rows = turn.length && turn[turn.length - 1].id === row.id ? turn : [row]
      const steps = rows.flatMap((r) => checklist(r.record as PhaseRecord)).length
      if (!Number.isInteger(change.index) || change.index < 0 || change.index >= steps) fail(400, "No such step on that checklist.")
    }
    if ("synced" in change) {
      // The board now matches this phase, so it matches every phase before it too.
      const rows = await tx.select().from(phases).where(and(eq(phases.gameId, game.id), eq(phases.status, "adjudicated")))
      for (const r of rows) if (r.seq <= row.seq && !r.boardSyncedAt) await tx.update(phases).set({ boardSyncedAt: now() }).where(eq(phases.id, r.id))
      return
    }
    const ticks = new Set(row.checklistTicks)
    if (change.done) ticks.add(change.index)
    else ticks.delete(change.index)
    await tx.update(phases).set({ checklistTicks: [...ticks].sort((a, b) => a - b) }).where(eq(phases.id, phaseId))
  })
}

/** Creator or game master: turn board features (the checklist) on or off. */
export async function setPhysicalBoard(db: Db, code: string, creds: Credentials, on: boolean) {
  await db.transaction(async (tx) => {
    const game = await loadGame(tx, code)
    const me = await identify(tx, game, creds)
    if (!manages(me)) fail(403, "Only the game creator or game master can change this.")
    if (typeof on !== "boolean") fail(400, "Choose on or off.")
    await tx.update(games).set({ physicalBoard: on }).where(eq(games.id, game.id))
  })
}

/** Creator or game master: take the game off the home page's games list, or put it back. */
export async function setPrivate(db: Db, code: string, creds: Credentials, isPrivate: boolean) {
  await db.transaction(async (tx) => {
    const game = await loadGame(tx, code)
    const me = await identify(tx, game, creds)
    if (!manages(me)) fail(403, "Only the game creator or game master can change this.")
    if (typeof isPrivate !== "boolean") fail(400, "Choose listed or private.")
    await tx.update(games).set({ isPrivate }).where(eq(games.id, game.id))
  })
}

// ---------------------------------------------------------------------------
// Managing from another device

/**
 * Creator or game master: a one-time link that gives the device that opens it
 * creator control. It is the way back in for a creator who loses this phone or
 * clears its cookies (kept somewhere safe beforehand), and the way to bring in a
 * co-host. Asking again replaces a link that hasn't been opened.
 */
export async function issueManageToken(db: Db, code: string, creds: Credentials): Promise<string> {
  return db.transaction(async (tx) => {
    const game = await lockGame(tx, code)
    const me = await identify(tx, game, creds)
    if (!manages(me)) fail(403, MANAGERS_ONLY)
    const token = newToken()
    await tx.update(games).set({ creatorLinkHash: hashToken(token) }).where(eq(games.id, game.id))
    return token
  })
}

const USED_MANAGE_LINK = "This link has already been used or replaced. Ask whoever runs the game for a new one."

/** A device opened a manage link: swap its token for a creator token of its own. */
export async function redeemManageToken(db: Db, code: string, token: string): Promise<{ creatorToken: string }> {
  return db.transaction(async (tx) => {
    const game = await lockGame(tx, code)
    if (!token || !game.creatorLinkHash || hashToken(token) !== game.creatorLinkHash) fail(404, USED_MANAGE_LINK)
    const creatorToken = newToken()
    const devices = [...game.creatorTokenHashes, hashToken(creatorToken)].slice(-MAX_CREATOR_DEVICES)
    await tx.update(games).set({ creatorLinkHash: null, creatorTokenHashes: devices }).where(eq(games.id, game.id))
    return { creatorToken }
  })
}

const DRAW_TOO_LATE = "The game is already over."

export async function recordDraw(db: Db, code: string, creds: Credentials) {
  await db.transaction(async (tx) => {
    let game = await loadStartedGame(tx, code)
    const me = await identify(tx, game, creds)
    if (!manages(me)) fail(403, "Only the game creator or game master can record a draw.")
    // A game that has run out of time ended then, even if nobody has looked at it since. Another request may be
    // ending it right now: the check waits for that one, so read the game again afterwards either way.
    if (game.endsAt && now() >= game.endsAt) {
      await expireIfDue(tx, game)
      game = await loadGame(tx, code)
    }
    if (game.status !== "active") fail(409, DRAW_TOO_LATE)
    // Only a game still in progress: a result recorded since this request read the game is never overwritten.
    const drawn = await tx
      .update(games)
      .set({ status: "finished", result: { kind: "draw" } })
      .where(and(eq(games.id, game.id), eq(games.status, "active")))
      .returning({ id: games.id })
    if (!drawn.length) fail(409, DRAW_TOO_LATE)
  })
}

// ---------------------------------------------------------------------------
// Helpers

async function loadGame(tx: Tx, code: string): Promise<GameRow> {
  const [game] = await tx.select().from(games).where(eq(games.code, (code ?? "").toUpperCase()))
  if (!game) fail(404, "No game with that code.")
  return game!
}

/** Load a game that has started (not still a lobby). */
async function loadStartedGame(tx: Tx, code: string): Promise<GameRow> {
  const game = await loadGame(tx, code)
  if (game.status === "lobby") fail(409, NOT_STARTED)
  return game
}

/** Load and lock the game row, so concurrent lobby changes and joins apply one at a time. */
async function lockGame(tx: Tx, code: string): Promise<GameRow> {
  const [game] = await tx
    .select()
    .from(games)
    .where(eq(games.code, (code ?? "").toUpperCase()))
    .for("update")
  if (!game) fail(404, "No game with that code.")
  return game!
}

async function identify(tx: Tx, game: GameRow, creds: Credentials): Promise<Identity> {
  const hash = creds.creatorToken ? hashToken(creds.creatorToken) : null
  const creator = hash !== null && (hash === game.creatorTokenHash || game.creatorTokenHashes.includes(hash))
  let participant: ParticipantRow | undefined
  if (creds.deviceToken) {
    ;[participant] = await tx
      .select()
      .from(participants)
      .where(and(eq(participants.gameId, game.id), eq(participants.deviceTokenHash, hashToken(creds.deviceToken))))
  }
  return { creator, participant }
}

async function currentPhase(tx: Tx, game: GameRow): Promise<PhaseRow> {
  const [row] = await tx.select().from(phases).where(eq(phases.id, game.currentPhaseId!))
  if (!row) fail(500, "Game has no current phase.")
  return row!
}

async function lockCurrentPhase(tx: Tx, game: GameRow): Promise<PhaseRow> {
  const [row] = await tx.select().from(phases).where(eq(phases.id, game.currentPhaseId!)).for("update")
  if (!row) fail(500, "Game has no current phase.")
  return row!
}
