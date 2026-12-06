"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useState } from "react"
import { ChecklistBanner } from "@/ui/ChecklistBanner"
import { GmPanel } from "@/ui/GmPanel"
import { HistoryView } from "@/ui/HistoryView"
import { LastTurnCard } from "@/ui/LastTurnCard"
import { Lobby } from "@/ui/Lobby"
import { useGame } from "@/ui/hooks"
import { Card, HomeLink, MessageScreen, linkCls, tabClass } from "@/ui/kit"
import { OrdersPanel, draftsOnDevice } from "@/ui/OrdersPanel"
import { GameSandbox } from "@/ui/GameSandbox"
import { outcome } from "@/ui/result"
import { PhaseHeader } from "@/ui/StatusBar"
import { TableView } from "@/ui/TableView"

type Tab = "orders" | "board" | "history" | "sandbox" | "gm"

function GamePage() {
  const { code } = useParams<{ code: string }>()
  const { view: anyView, error, refresh, serverNow } = useGame(code)
  const view = anyView?.kind === "game" ? anyView : null
  const [tab, setTab] = useState<Tab | null>(null)
  // The sandbox mounts on first visit, then stays mounted (hidden) so switching tabs keeps its state.
  const [sandboxOpened, setSandboxOpened] = useState(false)
  const onExpire = useCallback(() => {
    setTimeout(refresh, 600)
  }, [refresh])

  const isPlayer = !!view?.me.powers.length
  const isGm = !!view?.me.isGameMaster
  const tabs: { id: Tab; label: string }[] = [
    ...(isPlayer ? [{ id: "orders" as const, label: "Orders" }] : []),
    // Players see the map on their Orders tab; the Board tab is for spectators and a non-playing game master.
    ...(!isPlayer ? [{ id: "board" as const, label: "Board" }] : []),
    { id: "history", label: "History" },
    { id: "sandbox", label: "Sandbox" },
    ...(isGm ? [{ id: "gm" as const, label: "GM" }] : []),
  ]
  const current: Tab = tab && tabs.some((t) => t.id === tab) ? tab : isPlayer ? "orders" : isGm ? "gm" : "board"

  useEffect(() => {
    // Once the game is over, the phase it stopped at is not what the page is about (and may never have been played).
    if (view) document.title = `${view.game.status === "finished" ? "Game over" : view.phase.label} · ${view.game.name}`
    else if (anyView) document.title = `Lobby · ${anyView.game.name}`
  }, [view, anyView])

  if (anyView?.kind === "lobby") {
    return (
      <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 px-4 py-8 lg:max-w-5xl lg:px-6 lg:py-12">
        <Lobby view={anyView} code={code} refresh={refresh} />
      </main>
    )
  }

  if (!view) return <MessageScreen home={!!error}>{error?.message}</MessageScreen>

  const ended = view.game.result ? outcome(view.game.result, view.participants) : null
  // The player's drafts as they stand on this phone: the polled view can be a few seconds behind an order just written.
  const drafted = draftsOnDevice(code, view)
  // A game with a time limit has one more line in its header, until it ends.
  const clock = view.game.status === "active" && !!view.game.endsAt
  // What to do on the physical board after the last turn, and what happened in it.
  const turnNotes = (
    <>
      <ChecklistBanner view={view} code={code} onChanged={refresh} />
      <LastTurnCard view={view} onShowHistory={() => setTab("history")} />
    </>
  )

  return (
    // --sticky-top: the header's height, so a map kept in view on a laptop sits just below it.
    <main className={`safe-bottom mx-auto w-full max-w-md flex-1 px-3 lg:max-w-6xl lg:px-6 ${clock ? "lg:[--sticky-top:9.5rem]" : "lg:[--sticky-top:8.25rem]"}`}>
      <div className="safe-top sticky top-0 z-30 -mx-3 border-b border-line-strong bg-bg/95 px-3 pt-3 backdrop-blur lg:-mx-6 lg:px-6">
        <PhaseHeader view={view} serverNow={serverNow} onExpire={onExpire} />
        <nav className="mt-2 flex gap-[22px] px-1" aria-label="Sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id)
                if (t.id === "sandbox") setSandboxOpened(true)
              }}
              aria-current={current === t.id ? "page" : undefined}
              className={tabClass(current === t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="space-y-3 py-3">
        {error ? <p className="text-sm text-warning">{error.message}</p> : null}
        {ended ? (
          <Card className="p-5">
            <p className="font-display text-lg font-semibold">{ended.title}</p>
            {ended.detail ? <p className="text-sm text-text-2">{ended.detail}</p> : null}
          </Card>
        ) : null}
        {!view.me.participantId && !view.me.creator ? (
          <Card className="p-4 text-sm italic text-text-2">You&apos;re watching. To play, scan the QR code the game creator shows you.</Card>
        ) : null}
        {view.me.manager ? (
          <Link href={`/g/${view.game.code}/admin`} className={`${linkCls} -my-1`}>
            Game setup and QR codes ›
          </Link>
        ) : null}

        {current === "orders" ? <OrdersPanel key={view.phase.id} view={view} code={code} onChanged={refresh} top={turnNotes} /> : null}
        {current === "board" ? <TableView code={code} view={view} serverNow={serverNow} refresh={refresh} embedded /> : null}
        {current === "history" ? <HistoryView view={view} code={code} /> : null}
        {sandboxOpened ? (
          <div hidden={current !== "sandbox"} data-testid="sandbox">
            <GameSandbox
              key={view.phase.id}
              game={view.state}
              myOrders={drafted}
              intro={`Starts from the board as it stands${drafted.some((s) => s.orders.length) ? ", with your drafted orders" : ""}. Give orders for every power and play on through retreats and Winter. Nothing here is submitted or seen by anyone else.`}
            />
          </div>
        ) : null}
        {current === "gm" ? <GmPanel view={view} code={code} serverNow={serverNow} onChanged={refresh} notes={turnNotes} /> : null}
        <HomeLink />
      </div>
    </main>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<MessageScreen />}>
      <GamePage />
    </Suspense>
  )
}
