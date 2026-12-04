"use client"

// The home page's list of games: anyone can open one to watch it.

import Link from "next/link"
import { useEffect, useState } from "react"
import type { GameListing } from "@/server/games"
import { api } from "./api"
import { Card, ErrorText } from "./kit"
import { powerName } from "./text"

function detail(g: GameListing): string {
  if (g.status === "active") return [g.phase, `${g.playerCount} players`].filter(Boolean).join(" · ")
  const year = g.year ? ` · ${g.year}` : ""
  if (g.result?.kind === "victory") return `${g.result.powers.map(powerName).join(" + ")} won${year}`
  if (g.result?.kind === "draw") return `Draw${year}`
  return `Over${year}`
}

/** How many games a section shows before "Show all". */
const SHORT = 5

function Section({ title, games }: { title: string; games: GameListing[] }) {
  const [all, setAll] = useState(false)
  if (!games.length) return null
  const shown = all ? games : games.slice(0, SHORT)
  return (
    <div>
      <h3 className="mt-3 text-sm text-text-2">{title}</h3>
      <ul className="divide-y divide-line">
        {shown.map((g) => (
          <li key={g.code}>
            <Link href={`/g/${g.code}`} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate font-medium">{g.name}</span>
                <span className="block truncate text-sm text-text-2">{detail(g)}</span>
              </span>
              <span className="shrink-0 text-xl text-text-3" aria-hidden>
                ›
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {games.length > shown.length ? (
        <button type="button" className="py-1 text-sm text-accent underline underline-offset-[3px]" onClick={() => setAll(true)}>
          Show all {games.length}
        </button>
      ) : null}
    </div>
  )
}

export function GameList() {
  const [games, setGames] = useState<GameListing[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .games()
      .then((r) => setGames(r.games))
      .catch((e: Error) => setError(e.message))
  }, [])

  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold">Games</h2>
      <p className="mt-1 text-sm text-text-2">Open any game to watch it. To play, use the link the game creator gives you.</p>
      {games === null && !error ? <p className="mt-3 text-sm text-text-3">Loading…</p> : null}
      {games?.length === 0 ? <p className="mt-3 text-sm text-text-3">No games yet.</p> : null}
      {games ? (
        <>
          <Section title="In progress" games={games.filter((g) => g.status === "active")} />
          <Section title="Finished" games={games.filter((g) => g.status === "finished")} />
        </>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}
