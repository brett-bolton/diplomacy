"use client"

// Join first: the game starts empty. Everyone joins with one invite link, then
// powers are picked, dealt or assigned, and the creator starts the game.

import { useState, type ReactNode } from "react"
import type { LobbySettings } from "@/server/schema"
import { Card, FieldError, Segmented, focusFirstInvalid, inputCls } from "./kit"
import { FormWithSummary, Unset } from "./layout"
import { BoardChoice, CountPicker, CreateButton, countHint, timeLimitSummary, type CommonFields } from "./NewGameParts"

export const ASSIGNMENT_HINTS: Record<LobbySettings["assignment"], string> = {
  pick: "Each player claims an open power on their phone. You can still move people around before you start.",
  random: "You deal the powers at random, and can deal again before you start.",
  creator: "You put each person on a power.",
}

export function NewGameLobby({ common, head }: { common: CommonFields; head: ReactNode }) {
  const [countMode, setCountMode] = useState<LobbySettings["countMode"]>("joined")
  const [count, setCount] = useState(7)
  const [assignment, setAssignment] = useState<LobbySettings["assignment"]>("pick")
  const [role, setRole] = useState<"player" | "gm" | "observer">("player")
  const [yourName, setYourName] = useState("")
  const [physicalBoard, setPhysicalBoard] = useState(false)
  /** Set by a Create that was stopped: the empty name field is marked from then on. */
  const [marking, setMarking] = useState(false)
  const nameMissing = role !== "observer" && !yourName.trim()

  function input() {
    return {
      name: common.name.trim() || "Diplomacy",
      private: common.isPrivate,
      mode: "lobby" as const,
      playerCount: countMode === "fixed" ? count : null,
      assignment,
      physicalBoard,
      timeLimitMinutes: common.timeLimitMinutes,
      creator: role === "observer" ? undefined : { name: yourName.trim(), role },
    }
  }

  const summary = [
    { label: "Game", value: common.name.trim() || <Unset>Diplomacy</Unset> },
    { label: "Players", value: countMode === "fixed" ? count : "Set by who joins" },
    { label: "Powers", value: assignment === "pick" ? "Players pick" : assignment === "random" ? "Random draw" : "You assign" },
    {
      label: "You",
      value: role === "observer" ? <Unset>Not joining</Unset> : `${yourName.trim() || "You"} · ${role === "player" ? "playing, game master" : "game master only"}`,
    },
    { label: "Board", value: physicalBoard ? "Playing on a board" : "App only" },
    { label: "Games list", value: common.isPrivate ? "Private" : "Listed" },
    { label: "Time limit", value: timeLimitSummary(common) },
    { label: "Invites", value: "One shared link" },
  ]

  return (
    <FormWithSummary
      summary={summary}
      action={
        <CreateButton
          input={input}
          check={() => common.timeLimitProblem ?? (nameMissing ? "Enter your name." : null)}
          next={(code) => `/g/${code}`}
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
        <span className="text-sm font-medium">You</span>
        <Segmented
          label="Your role"
          options={[
            { value: "player" as const, label: "Playing" },
            { value: "gm" as const, label: "Game master only" },
            { value: "observer" as const, label: "Not joining" },
          ]}
          value={role}
          onChange={setRole}
        />
        {role !== "observer" ? (
          <>
            <input
              className={inputCls}
              value={yourName}
              onChange={(e) => setYourName(e.target.value)}
              placeholder="Your name"
              maxLength={40}
              aria-label="Your name"
              aria-invalid={marking && nameMissing ? true : undefined}
            />
            {marking && nameMissing ? <FieldError>Enter your name.</FieldError> : null}
          </>
        ) : null}
        <p className="text-xs text-text-3">
          {role === "player"
            ? "You join as the first player and the game master. You can hand the game master role to someone else in the lobby."
            : role === "gm"
              ? "You run the turn timer but don't play. You never see anyone's orders early."
              : "You set the game up and share the invite. Choose a game master from the players in the lobby."}
        </p>
      </Card>

      <Card className="space-y-3 p-4">
        <span className="text-sm font-medium">Number of players</span>
        <Segmented
          label="How many players"
          options={[
            { value: "joined" as const, label: "Decide when we start" },
            { value: "fixed" as const, label: "Choose now" },
          ]}
          value={countMode}
          onChange={setCountMode}
        />
        {countMode === "fixed" ? (
          <>
            <CountPicker count={count} onChange={setCount} />
            <p className="text-xs text-text-3">{countHint(count)}</p>
          </>
        ) : (
          <p className="text-xs text-text-3">Up to 7 can join. When everyone&apos;s in, close joining and the game uses the setup for that many players.</p>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <span className="text-sm font-medium">Handing out powers</span>
        <Segmented
          label="How powers are handed out"
          options={[
            { value: "pick" as const, label: "Players pick" },
            { value: "random" as const, label: "Random draw" },
            { value: "creator" as const, label: "I'll assign" },
          ]}
          value={assignment}
          onChange={setAssignment}
        />
        <p className="text-xs text-text-3">{ASSIGNMENT_HINTS[assignment]}</p>
      </Card>

      <BoardChoice value={physicalBoard} onChange={setPhysicalBoard} />
    </FormWithSummary>
  )
}
