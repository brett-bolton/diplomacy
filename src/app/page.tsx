"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { Button, Card } from "@/ui/kit"

export default function Home() {
  const router = useRouter()
  const [code, setCode] = useState("")
  return (
    <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 space-y-5 px-4 py-10 lg:max-w-5xl lg:px-6 lg:py-16">
      <div className="lg:max-w-2xl">
        <h1 className="font-display text-[34px] font-semibold leading-tight">Diplomacy companion</h1>
        <p className="mt-2 text-text-2">
          Submit orders from your phone, get every move adjudicated by the rules with an explanation, and step back through the game turn by turn. Keep moving
          the pieces on your own board.
        </p>
      </div>
      <div className="space-y-5 lg:grid lg:grid-cols-3 lg:gap-5 lg:space-y-0">
      <Card className="flex flex-col p-5">
        <h2 className="font-display text-lg font-semibold">Start a game</h2>
        <p className="mb-4 mt-1 text-sm text-text-2">Name the players yourself and give each one a link, or share one invite link and let people join.</p>
        <Link href="/new" className="mt-auto block">
          <Button variant="primary" className="w-full">
            Create a game
          </Button>
        </Link>
      </Card>
      <Card className="flex flex-col p-5">
        <h2 className="font-display text-lg font-semibold">Adjudicate a position</h2>
        <p className="mb-4 mt-1 text-sm text-text-2">No game needed. Place units for any powers, give their orders, and see what happens and why.</p>
        <Link href="/adjudicate" className="mt-auto block">
          <Button className="w-full">Open the adjudicator</Button>
        </Link>
      </Card>
      <Card className="flex flex-col p-5">
        <h2 className="font-display text-lg font-semibold">Watch a game</h2>
        <p className="mb-3 mt-1 text-sm text-text-2">Enter a game code to see the board. To play, scan the QR code the game creator shows you.</p>
        <form
          className="mt-auto flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (code.trim()) router.push(`/g/${code.trim().toUpperCase()}`)
          }}
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="K7QF2M"
            autoCapitalize="characters"
            autoComplete="off"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 font-mono uppercase tracking-widest"
            aria-label="Game code"
          />
          <Button type="submit">Open</Button>
        </form>
      </Card>
      </div>
      <p className="text-center text-xs text-text-3">Not affiliated with Hasbro or Avalon Hill. Diplomacy is a trademark of Hasbro, Inc.</p>
    </main>
  )
}
