"use client"

import { useState } from "react"
import { LISTED_HINT, PRIVATE_HINT } from "@/ui/BoardSetting"
import { Card, HomeLink, Segmented, inputCls } from "@/ui/kit"
import { NewGameLobby } from "@/ui/NewGameLobby"
import { NewGameNames } from "@/ui/NewGameNames"
import { TimeLimitChoice, useTimeLimit } from "@/ui/NewGameParts"

export default function NewGame() {
  const [name, setName] = useState("")
  const [isPrivate, setIsPrivate] = useState(false)
  const [mode, setMode] = useState<"names" | "lobby">("names")
  const limit = useTimeLimit()
  /** Set by a Create that was stopped: an empty time-limit field is marked from then on. */
  const [marking, setMarking] = useState(false)
  const common = { name, isPrivate, timeLimitMinutes: limit.minutes, timeLimitProblem: limit.problem, onProblem: () => setMarking(true) }

  // The cards both ways of setting up share; each form puts them first.
  const head = (
    <>
      <Card className="p-4">
        <label className="block">
          <span className="text-sm text-text-2">Game name</span>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Friday night" maxLength={60} />
        </label>
      </Card>

      <Card className="space-y-3 p-4">
        <span className="text-sm font-medium">Games list</span>
        <Segmented
          label="Games list"
          options={[
            { value: false, label: "Listed" },
            { value: true, label: "Private" },
          ]}
          value={isPrivate}
          onChange={setIsPrivate}
        />
        <p className="text-xs text-text-3">
          {isPrivate ? PRIVATE_HINT : LISTED_HINT} You can change this later in the game&apos;s setup.
        </p>
      </Card>

      <Card className="space-y-3 p-4">
        <span className="text-sm font-medium">How do players get in?</span>
        <Segmented
          label="How players get in"
          options={[
            { value: "names" as const, label: "I'll enter the names" },
            { value: "lobby" as const, label: "Players join with a link" },
          ]}
          value={mode}
          onChange={setMode}
        />
        <p className="text-xs text-text-3">
          {mode === "names"
            ? "You name the player for each power now. Each person gets their own link, as a QR code or sent by text or email."
            : "You share one link or QR code with the group. People join and enter their names, then the powers are handed out."}
        </p>
      </Card>

      <TimeLimitChoice limit={limit} starts={mode === "names" ? "create" : "start"} marking={marking} />
    </>
  )

  return (
    <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 space-y-4 px-4 py-8 lg:max-w-5xl lg:px-6 lg:py-12">
      <div>
        <HomeLink className="-mt-4" />
        <h1 className="font-display text-3xl font-semibold leading-tight">New game</h1>
      </div>
      {mode === "names" ? <NewGameNames common={common} head={head} /> : <NewGameLobby common={common} head={head} />}
    </main>
  )
}
