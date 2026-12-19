// Database schema (Drizzle, Postgres). Neon in production, PGlite locally and in tests.

import { boolean, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

/** How a lobby hands out powers, and how its player count is set. */
export interface LobbySettings {
  /** pick: players claim seats, the creator finalizes. random: the creator deals. creator: the creator assigns. */
  assignment: "pick" | "random" | "creator"
  /** fixed: chosen up front. joined: set by how many have joined when the creator closes joining. */
  countMode: "fixed" | "joined"
}

// Row-level security is on for every table, with no policies. The app connects
// as the tables' owner, which RLS doesn't apply to, so nothing changes for it.
// Any other role (Neon's Data API signs requests in as `authenticated` or
// `anonymous`) sees no rows and can write none.

export const games = pgTable(
  "games",
  {
    id: text("id").primaryKey(),
    /** Short code used in URLs, e.g. "K7QF2M". */
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** Null only while a "decide when we start" lobby is still taking players. */
    playerCount: integer("player_count"),
    /** "lobby": created empty, people join with the invite link, then the creator starts it. */
    status: text("status", { enum: ["lobby", "active", "finished"] }).notNull().default("active"),
    startKind: text("start_kind", { enum: ["standard", "custom"] }).notNull().default("standard"),
    /** Board features on: the "Update the board" checklist after each turn. Off: app only. */
    physicalBoard: boolean("physical_board").notNull().default(true),
    /** Left out of the games list on the home page. Anyone with the game code can still open it to watch. */
    isPrivate: boolean("private").notNull().default(false),
    creatorTokenHash: text("creator_token_hash").notNull(),
    /** Hashes of the creator tokens of other devices that opened a manage link (newest last). */
    creatorTokenHashes: jsonb("creator_token_hashes").$type<string[]>().notNull().default([]),
    /** Hash of the one-time manage link that is out, if any (null once opened). */
    creatorLinkHash: text("creator_link_hash"),
    currentPhaseId: integer("current_phase_id"),
    /** { kind: "victory", seat, powers } | { kind: "draw" } | { kind: "timeLimit", scope, centers, winners, year } */
    result: jsonb("result"),
    /** Optional limit on the whole game, in minutes. Chosen when the game is created and never changed. Null: no limit. */
    timeLimitMinutes: integer("time_limit_minutes"),
    /** When the time limit runs out: set when the game starts (null in a lobby, and with no limit). */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** Lobby settings while status is "lobby" (null once the game starts). */
    lobby: jsonb("lobby").$type<LobbySettings>(),
    /**
     * The shared invite secret for a lobby (null once the game starts). Unlike the
     * other tokens it is stored as is, not hashed: the creator has to be able to
     * show the same link again while the lobby is open. It can only add people to
     * a game that hasn't started, and Start wipes it.
     */
    inviteToken: text("invite_token"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("games_code_idx").on(t.code)],
).enableRLS()

export const participants = pgTable("participants", {
  id: text("id").primaryKey(),
  gameId: text("game_id")
    .notNull()
    .references(() => games.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  /** Index into the variant's seats; null for a standalone game master (or, in a lobby, not assigned yet). */
  seat: integer("seat"),
  isGameMaster: boolean("is_game_master").notNull().default(false),
  /** False for a game master who doesn't play. */
  plays: boolean("plays").notNull().default(true),
  /** Hash of the current one-time join token (null once used). */
  joinTokenHash: text("join_token_hash"),
  /** Hash of the device cookie bound to this participant. */
  deviceTokenHash: text("device_token_hash"),
  boundAt: timestamp("bound_at", { withTimezone: true }),
}).enableRLS()

export const phases = pgTable("phases", {
  id: serial("id").primaryKey(),
  gameId: text("game_id")
    .notNull()
    .references(() => games.id, { onDelete: "cascade" }),
  /** 0, 1, 2… in play order. */
  seq: integer("seq").notNull(),
  year: integer("year").notNull(),
  season: text("season", { enum: ["spring", "fall", "winter"] }).notNull(),
  phase: text("phase", { enum: ["movement", "retreat", "adjustment"] }).notNull(),
  /** GameState at the start of the phase. */
  state: jsonb("state").notNull(),
  status: text("status", { enum: ["open", "adjudicated"] }).notNull().default("open"),
  /** PhaseRecord (minus `before`) once adjudicated. */
  record: jsonb("record"),
  /** "time_limit": the game's time limit ran out while this phase was open, so it closed with the orders locked in by then. */
  trigger: text("trigger", { enum: ["all_submitted", "timer_expired", "time_limit", "auto", "imported"] }),
  adjudicatedAt: timestamp("adjudicated_at", { withTimezone: true }),
  deadlineAt: timestamp("deadline_at", { withTimezone: true }),
  timerSetAt: timestamp("timer_set_at", { withTimezone: true }),
  timerExtensions: integer("timer_extensions").notNull().default(0),
  /** Indexes of ticked checklist steps. */
  checklistTicks: jsonb("checklist_ticks").$type<number[]>().notNull().default([]),
  boardSyncedAt: timestamp("board_synced_at", { withTimezone: true }),
}).enableRLS()

/**
 * Request counters for rate limiting: one row per bucket, caller and time
 * window. `key` holds a hash of the caller's address, never the address itself.
 * Rows are deleted once their window is over.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}).enableRLS()

export const orderSets = pgTable(
  "order_sets",
  {
    phaseId: integer("phase_id")
      .notNull()
      .references(() => phases.id, { onDelete: "cascade" }),
    power: text("power").notNull(),
    status: text("status", { enum: ["draft", "submitted"] }).notNull().default("draft"),
    orders: jsonb("orders").notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    submitRequestId: text("submit_request_id"),
  },
  (t) => [primaryKey({ columns: [t.phaseId, t.power] })],
).enableRLS()
