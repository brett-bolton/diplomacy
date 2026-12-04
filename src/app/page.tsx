"use client"

import Link from "next/link"
import { GameList } from "@/ui/GameList"
import { Button, Card } from "@/ui/kit"

export default function Home() {
  return (
    <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 space-y-5 px-4 py-10 lg:max-w-5xl lg:px-6 lg:py-16">
      <div className="lg:max-w-2xl">
        <h1 className="font-display text-[34px] font-semibold leading-tight">Diplomacy companion</h1>
        <p className="mt-2 text-text-2">
          Submit orders from your phone, get every move adjudicated by the rules with an explanation, and step back through the game turn by turn. Keep moving
          the pieces on your own board.
        </p>
      </div>
      <Link href="/new" className="block lg:inline-block">
        <Button variant="primary" className="w-full lg:w-auto lg:px-10">
          Start a Game
        </Button>
      </Link>
      <div className="space-y-5 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-5 lg:space-y-0">
      <Card className="flex flex-col p-5">
        <h2 className="font-display text-lg font-semibold">Adjudicate a position</h2>
        <p className="mb-4 mt-1 text-sm text-text-2">No game needed. Place units for any powers, give their orders, and see what happens and why.</p>
        <Link href="/adjudicate" className="mt-auto block">
          <Button className="w-full">Open the adjudicator</Button>
        </Link>
      </Card>
      <GameList />
      </div>
      <p className="text-center text-xs text-text-3">Not affiliated with Hasbro or Avalon Hill. Diplomacy is a trademark of Hasbro, Inc.</p>
    </main>
  )
}
