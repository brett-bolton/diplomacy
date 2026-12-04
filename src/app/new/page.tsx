"use client"

import { useState } from "react"
import { Card } from "@/ui/kit"
import { NewGameLobby } from "@/ui/NewGameLobby"
import { NewGameNames } from "@/ui/NewGameNames"
import { Segmented, inputCls } from "@/ui/NewGameParts"

export default function NewGame() {
  const [name, setName] = useState("")
  const [passphrase, setPassphrase] = useState("")
  const [isPrivate, setIsPrivate] = useState(false)
  const [mode, setMode] = useState<"names" | "lobby">("names")
  const common = { name, passphrase, isPrivate }

  // The cards both ways of setting up share; each form puts them first.
  const head = (
    <>
      <Card className="space-y-3 p-4">
        <label className="block">
          <span className="text-sm text-text-2">Game name</span>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Friday night" maxLength={60} />
        </label>
        <label className="block">
          <span className="text-sm text-text-2">Group passphrase (if your group set one)</span>
          <input className={inputCls} type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="off" />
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
          {isPrivate
            ? "Left out of the games list on the home page. Only people with the game code or a link can open it."
            : "Shown in the games list on the home page, where anyone can open it to watch."}{" "}
          <span className="font-medium text-text-2">You can&apos;t change this after the game is created.</span>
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
            ? "You name the player for each empire now. Each person gets their own link, as a QR code or sent by text or email."
            : "You share one link or QR code with the group. People join and enter their names, then the powers are handed out."}
        </p>
      </Card>
    </>
  )

  return (
    <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 space-y-4 px-4 py-8 lg:max-w-5xl lg:px-6 lg:py-12">
      <h1 className="font-display text-[30px] font-semibold leading-tight">New game</h1>
      {mode === "names" ? <NewGameNames common={common} head={head} /> : <NewGameLobby common={common} head={head} />}
    </main>
  )
}
